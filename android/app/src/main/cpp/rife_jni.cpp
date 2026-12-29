#include <jni.h>
#include <android/asset_manager.h>
#include <android/asset_manager_jni.h>
#include <android/log.h>
#include <algorithm>
#include <cmath>
#include <mutex>
#include <string>
#include <vector>

#include "net.h"
#include "mat.h"
#include "gpu.h"
#include "layer.h"

#define LOG_TAG "ExecutorRife"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static std::mutex g_mutex;
static ncnn::Net* g_rife = nullptr;
static bool g_using_vulkan = false;
static std::string g_last_error = "";

// Custom layer required by nihui / TalasCloud RIFE-v4.6-ncnn-Vulkan flownet.param
class RifeWarpLayer : public ncnn::Layer {
public:
    RifeWarpLayer() {
        one_blob_only = false;
        support_inplace = false;
    }

    int forward(const std::vector<ncnn::Mat>& bottom_blobs,
                std::vector<ncnn::Mat>& top_blobs,
                const ncnn::Option& opt) const override {
        if (bottom_blobs.size() < 2) return -1;
        const ncnn::Mat& image = bottom_blobs[0];
        const ncnn::Mat& flow  = bottom_blobs[1];

        const int w = image.w;
        const int h = image.h;
        const int c = image.c;
        if (w <= 0 || h <= 0 || c <= 0 || flow.c < 2) return -1;

        ncnn::Mat& top_blob = top_blobs[0];
        top_blob.create(w, h, c, sizeof(float), opt.blob_allocator);
        if (top_blob.empty()) return -100;

        const float* fx = flow.channel(0);
        const float* fy = flow.channel(1);

        #pragma omp parallel for num_threads(opt.num_threads)
        for (int q = 0; q < c; ++q) {
            const float* src = image.channel(q);
            float* dst = top_blob.channel(q);
            for (int y = 0; y < h; ++y) {
                const int rowOff = y * w;
                for (int x = 0; x < w; ++x) {
                    const int idx = rowOff + x;
                    float sx = (float)x + fx[idx];
                    float sy = (float)y + fy[idx];

                    if (sx < 0.0f) sx = 0.0f;
                    else if (sx > (float)(w - 1)) sx = (float)(w - 1);
                    if (sy < 0.0f) sy = 0.0f;
                    else if (sy > (float)(h - 1)) sy = (float)(h - 1);

                    int x0 = (int)std::floor(sx);
                    int y0 = (int)std::floor(sy);
                    int x1 = (x0 + 1 < w) ? (x0 + 1) : x0;
                    int y1 = (y0 + 1 < h) ? (y0 + 1) : y0;

                    float dx = sx - (float)x0;
                    float dy = sy - (float)y0;

                    const float v00 = src[y0 * w + x0];
                    const float v01 = src[y0 * w + x1];
                    const float v10 = src[y1 * w + x0];
                    const float v11 = src[y1 * w + x1];

                    const float top = v00 + (v01 - v00) * dx;
                    const float bot = v10 + (v11 - v10) * dx;
                    dst[idx] = top + (bot - top) * dy;
                }
            }
        }
        return 0;
    }
};

DEFINE_LAYER_CREATOR(RifeWarpLayer)

static void rgbaToNcnnRgbNorm(const unsigned char* src, int w, int h, int padW, int padH, ncnn::Mat& dst) {
    dst.create(padW, padH, 3);
    float* pR = dst.channel(0);
    float* pG = dst.channel(1);
    float* pB = dst.channel(2);
    const float inv255 = 1.0f / 255.0f;

    for (int y = 0; y < padH; ++y) {
        const int sy = (y < h) ? y : (h - 1);
        const unsigned char* row = src + sy * w * 4;
        const int rowOff = y * padW;
        for (int x = 0; x < padW; ++x) {
            const int sx = (x < w) ? x : (w - 1);
            const int si = sx * 4;
            pR[rowOff + x] = row[si] * inv255;
            pG[rowOff + x] = row[si + 1] * inv255;
            pB[rowOff + x] = row[si + 2] * inv255;
        }
    }
}

static void ncnnRgbNormToRgba(const ncnn::Mat& src, unsigned char* dst, int w, int h) {
    const float* pR = src.channel(0);
    const float* pG = src.channel(1);
    const float* pB = src.channel(2);
    const int sw = src.w;

    for (int y = 0; y < h; ++y) {
        const int rowOff = y * sw;
        unsigned char* outRow = dst + y * w * 4;
        for (int x = 0; x < w; ++x) {
            float r = pR[rowOff + x];
            float g = pG[rowOff + x];
            float b = pB[rowOff + x];
            if (r < 0.0f) r = 0.0f; else if (r > 1.0f) r = 1.0f;
            if (g < 0.0f) g = 0.0f; else if (g > 1.0f) g = 1.0f;
            if (b < 0.0f) b = 0.0f; else if (b > 1.0f) b = 1.0f;
            const int di = x * 4;
            outRow[di]     = (unsigned char)(r * 255.0f + 0.5f);
            outRow[di + 1] = (unsigned char)(g * 255.0f + 0.5f);
            outRow[di + 2] = (unsigned char)(b * 255.0f + 0.5f);
            outRow[di + 3] = 255;
        }
    }
}

static bool loadNet(AAssetManager* mgr, const std::string& paramPath, const std::string& binPath, bool useVk, ncnn::Net** outNet) {
    ncnn::Net* net = new ncnn::Net();
    net->opt.use_fp16_packed = true;
    net->opt.use_fp16_storage = true;
    net->opt.use_fp16_arithmetic = true;
    net->opt.lightmode = true;
    net->opt.num_threads = 4;
    net->opt.use_vulkan_compute = useVk;

    // MUST register custom rife.Warp layer BEFORE load_param
    net->register_custom_layer("rife.Warp", RifeWarpLayer_layer_creator);

    int lp = net->load_param(mgr, paramPath.c_str());
    if (lp != 0) {
        g_last_error = std::string(useVk ? "vk_lp=" : "cpu_lp=") + std::to_string(lp);
        LOGE("Failed to load RIFE param (%s): %s", g_last_error.c_str(), paramPath.c_str());
        delete net;
        return false;
    }
    int lm = net->load_model(mgr, binPath.c_str());
    if (lm != 0) {
        g_last_error = std::string(useVk ? "vk_lm=" : "cpu_lm=") + std::to_string(lm);
        LOGE("Failed to load RIFE bin (%s): %s", g_last_error.c_str(), binPath.c_str());
        delete net;
        return false;
    }
    *outNet = net;
    return true;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_executor_videostudio_RifeEngine_nativeInit(
        JNIEnv* env, jclass /*clazz*/,
        jobject assetManager, jstring modelDirJ, jboolean wantVulkan) {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (g_rife != nullptr) {
        return JNI_TRUE;
    }
    g_last_error = "";

    AAssetManager* mgr = AAssetManager_fromJava(env, assetManager);
    if (!mgr) {
        g_last_error = "nullAssetMgr";
        LOGE("AAssetManager is null");
        return JNI_FALSE;
    }
    const char* dirChars = env->GetStringUTFChars(modelDirJ, nullptr);
    std::string modelDir = dirChars ? dirChars : "rife-v4.6";
    if (dirChars) env->ReleaseStringUTFChars(modelDirJ, dirChars);

    std::string paramPath = modelDir + "/flownet.param";
    std::string binPath   = modelDir + "/flownet.bin";

    bool useVk = (wantVulkan == JNI_TRUE) && (ncnn::get_gpu_count() > 0);
    ncnn::Net* net = nullptr;
    if (!loadNet(mgr, paramPath, binPath, useVk, &net)) {
        if (useVk) {
            LOGI("Retrying RIFE init on CPU fallback (vkErr=%s)", g_last_error.c_str());
            useVk = false;
            if (!loadNet(mgr, paramPath, binPath, false, &net)) {
                return JNI_FALSE;
            }
        } else {
            return JNI_FALSE;
        }
    }

    g_rife = net;
    g_using_vulkan = useVk;
    g_last_error = "";
    LOGI("RIFE v4.6 initialized (vulkan=%d)", useVk ? 1 : 0);
    return JNI_TRUE;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_executor_videostudio_RifeEngine_nativeInterpolateRgba(
        JNIEnv* env, jclass /*clazz*/,
        jobject buf0, jobject buf1, jobject outBuf,
        jint w, jint h, jfloat timestep) {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (!g_rife || w <= 0 || h <= 0) {
        g_last_error = "notInit";
        return JNI_FALSE;
    }

    const unsigned char* src0 = static_cast<const unsigned char*>(env->GetDirectBufferAddress(buf0));
    const unsigned char* src1 = static_cast<const unsigned char*>(env->GetDirectBufferAddress(buf1));
    unsigned char* dst = static_cast<unsigned char*>(env->GetDirectBufferAddress(outBuf));
    if (!src0 || !src1 || !dst) {
        g_last_error = "nullDirectBuf";
        return JNI_FALSE;
    }

    const int padW = ((w + 31) / 32) * 32;
    const int padH = ((h + 31) / 32) * 32;

    ncnn::Mat in0, in1, in2;
    rgbaToNcnnRgbNorm(src0, w, h, padW, padH, in0);
    rgbaToNcnnRgbNorm(src1, w, h, padW, padH, in1);

    in2.create(padW, padH, 1);
    const float tClamped = std::max(0.0f, std::min(1.0f, (float)timestep));
    in2.fill(tClamped);

    ncnn::Extractor ex = g_rife->create_extractor();
    ex.set_light_mode(true);
    ex.input("in0", in0);
    ex.input("in1", in1);
    ex.input("in2", in2);

    ncnn::Mat out;
    int rc = ex.extract("out0", out);
    if (rc != 0 || out.empty() || out.c < 3) {
        g_last_error = "ex_rc=" + std::to_string(rc);
        LOGE("RIFE extract failed (rc=%d, w=%d, h=%d, c=%d)", rc, out.w, out.h, out.c);
        return JNI_FALSE;
    }

    ncnnRgbNormToRgba(out, dst, w, h);
    return JNI_TRUE;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_executor_videostudio_RifeEngine_nativeIsVulkan(JNIEnv* /*env*/, jclass /*clazz*/) {
    std::lock_guard<std::mutex> lock(g_mutex);
    return g_using_vulkan ? JNI_TRUE : JNI_FALSE;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_executor_videostudio_RifeEngine_nativeGetLastError(JNIEnv* env, jclass /*clazz*/) {
    std::lock_guard<std::mutex> lock(g_mutex);
    return env->NewStringUTF(g_last_error.c_str());
}

extern "C" JNIEXPORT void JNICALL
Java_com_executor_videostudio_RifeEngine_nativeRelease(JNIEnv* /*env*/, jclass /*clazz*/) {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (g_rife) {
        delete g_rife;
        g_rife = nullptr;
        g_using_vulkan = false;
        g_last_error = "";
        LOGI("RIFE v4.6 released");
    }
}
