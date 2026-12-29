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

#define LOG_TAG "ExecutorRife"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static std::mutex g_mutex;
static ncnn::Net* g_rife = nullptr;
static bool g_using_vulkan = false;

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

    if (net->load_param(mgr, paramPath.c_str()) != 0) {
        LOGE("Failed to load RIFE param (vulkan=%d): %s", useVk ? 1 : 0, paramPath.c_str());
        delete net;
        return false;
    }
    if (net->load_model(mgr, binPath.c_str()) != 0) {
        LOGE("Failed to load RIFE bin (vulkan=%d): %s", useVk ? 1 : 0, binPath.c_str());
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

    AAssetManager* mgr = AAssetManager_fromJava(env, assetManager);
    if (!mgr) {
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
            LOGI("Retrying RIFE init on CPU fallback");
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
    LOGI("RIFE v4.6 initialized (vulkan=%d)", useVk ? 1 : 0);
    return JNI_TRUE;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_executor_videostudio_RifeEngine_nativeInterpolateRgba(
        JNIEnv* env, jclass /*clazz*/,
        jobject buf0, jobject buf1, jobject outBuf,
        jint w, jint h, jfloat timestep) {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (!g_rife || w <= 0 || h <= 0) return JNI_FALSE;

    const unsigned char* src0 = static_cast<const unsigned char*>(env->GetDirectBufferAddress(buf0));
    const unsigned char* src1 = static_cast<const unsigned char*>(env->GetDirectBufferAddress(buf1));
    unsigned char* dst = static_cast<unsigned char*>(env->GetDirectBufferAddress(outBuf));
    if (!src0 || !src1 || !dst) return JNI_FALSE;

    // RIFE v4.6 requires spatial dims divisible by 32 (1/8 interp + stride-2 conv)
    const int padW = ((w + 31) / 32) * 32;
    const int padH = ((h + 31) / 32) * 32;

    ncnn::Mat in0, in1, in2;
    rgbaToNcnnRgbNorm(src0, w, h, padW, padH, in0);
    rgbaToNcnnRgbNorm(src1, w, h, padW, padH, in1);

    // Verified from flownet.param: Concat cat_0 joins in0(3ch) + in1(3ch) + in2(1ch) = 7ch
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

extern "C" JNIEXPORT void JNICALL
Java_com_executor_videostudio_RifeEngine_nativeRelease(JNIEnv* /*env*/, jclass /*clazz*/) {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (g_rife) {
        delete g_rife;
        g_rife = nullptr;
        g_using_vulkan = false;
        LOGI("RIFE v4.6 released");
    }
}
