#include <jni.h>
#include <android/log.h>
#include <string>
#include <vector>
#include <fstream>
#include <sstream>
#include <cstdint>
#include <algorithm>
#include "whisper.h"

#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "WhisperJNI", __VA_ARGS__)

static std::string json_escape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (static_cast<unsigned char>(c) < 0x20) out += ' ';
                else out += c;
        }
    }
    return out;
}

// Reads a 16kHz mono 16-bit PCM WAV file into float samples [-1, 1]
static bool read_wav_16k_mono(const std::string& path, std::vector<float>& pcmf32) {
    std::ifstream ifs(path, std::ios::binary);
    if (!ifs.is_open()) return false;
    char hdr[44];
    ifs.read(hdr, 44);
    if (ifs.gcount() < 44) return false;
    std::vector<int16_t> buf;
    ifs.seekg(0, std::ios::end);
    std::streamsize dataBytes = static_cast<std::streamsize>(ifs.tellg()) - 44;
    if (dataBytes <= 0) return false;
    ifs.seekg(44, std::ios::beg);
    size_t nSamples = static_cast<size_t>(dataBytes) / sizeof(int16_t);
    buf.resize(nSamples);
    ifs.read(reinterpret_cast<char*>(buf.data()), static_cast<std::streamsize>(nSamples * sizeof(int16_t)));
    pcmf32.resize(nSamples);
    for (size_t i = 0; i < nSamples; ++i) {
        pcmf32[i] = static_cast<float>(buf[i]) / 32768.0f;
    }
    return true;
}

struct WhisperProgressCtx {
    JNIEnv* env;
    jobject thiz;
    jmethodID methodId;
    int lastPct;
};

static void whisper_progress_cb(struct whisper_context* /*ctx*/, struct whisper_state* /*state*/, int progress, void* user_data) {
    WhisperProgressCtx* pc = static_cast<WhisperProgressCtx*>(user_data);
    if (!pc || !pc->env || !pc->thiz || !pc->methodId) return;
    int p = std::max(0, std::min(100, progress));
    if (p == pc->lastPct) return;
    pc->lastPct = p;
    pc->env->CallVoidMethod(pc->thiz, pc->methodId, static_cast<jint>(p));
    if (pc->env->ExceptionCheck()) {
        pc->env->ExceptionClear();
    }
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_executor_pro_WhisperLocalPlugin_nativeTranscribeWav(
    JNIEnv* env, jobject thiz,
    jstring jModelPath, jstring jWavPath, jstring jLang, jint jThreads) {

    const char* cModel = env->GetStringUTFChars(jModelPath, nullptr);
    const char* cWav = env->GetStringUTFChars(jWavPath, nullptr);
    const char* cLang = env->GetStringUTFChars(jLang, nullptr);
    std::string modelPath(cModel ? cModel : "");
    std::string wavPath(cWav ? cWav : "");
    std::string lang(cLang ? cLang : "hi");
    env->ReleaseStringUTFChars(jModelPath, cModel);
    env->ReleaseStringUTFChars(jWavPath, cWav);
    env->ReleaseStringUTFChars(jLang, cLang);

    std::vector<float> pcmf32;
    if (!read_wav_16k_mono(wavPath, pcmf32)) {
        LOGE("Failed to read WAV: %s", wavPath.c_str());
        return env->NewStringUTF("{\"words\":[],\"text\":\"\"}");
    }

    struct whisper_context_params cparams = whisper_context_default_params();
    struct whisper_context* ctx = whisper_init_from_file_with_params(modelPath.c_str(), cparams);
    if (!ctx) {
        LOGE("Failed to init whisper context from: %s", modelPath.c_str());
        return env->NewStringUTF("{\"words\":[],\"text\":\"\"}");
    }

    struct whisper_full_params params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.n_threads = std::max(1, static_cast<int>(jThreads));
    params.language = lang.c_str();
    params.translate = false;
    params.token_timestamps = true;
    params.max_len = 0; // Keep full natural segments so BPE sub-words merge cleanly into whole words
    params.no_context = true;
    params.single_segment = false;
    // Guide Hindi/Hinglish mixed speech decoding without translating to English
    static const char* kHinglishPrompt =
        "Ye ek Hinglish video hai jisme Hindi aur English mix karke boli jati hai. "
        "Clear words likho jaise: pregnancy, baby, doctor, healthy, diet, hormone, ovary, symptom, normal, problem, video, tips.";
    if (lang == "hi" || lang.empty()) {
        params.initial_prompt = kHinglishPrompt;
    }

    WhisperProgressCtx pctx = { env, thiz, nullptr, -1 };
    jclass cls = env->GetObjectClass(thiz);
    if (cls) {
        pctx.methodId = env->GetMethodID(cls, "onNativeProgress", "(I)V");
        env->DeleteLocalRef(cls);
    }
    if (pctx.methodId) {
        params.progress_callback = whisper_progress_cb;
        params.progress_callback_user_data = &pctx;
    }

    if (whisper_full(ctx, params, pcmf32.data(), static_cast<int>(pcmf32.size())) != 0) {
        LOGE("whisper_full failed");
        whisper_free(ctx);
        return env->NewStringUTF("{\"words\":[],\"text\":\"\"}");
    }

    // Merge Whisper BPE sub-word tokens into clean whole words (keep first t0 & last t1)
    auto trim_ws = [](const std::string& s) -> std::string {
        size_t a = 0;
        while (a < s.size() && (s[a] == ' ' || s[a] == '\t' || s[a] == '\r' || s[a] == '\n')) ++a;
        size_t b = s.size();
        while (b > a && (s[b - 1] == ' ' || s[b - 1] == '\t' || s[b - 1] == '\r' || s[b - 1] == '\n')) --b;
        return s.substr(a, b - a);
    };
    auto is_pure_punct = [](const std::string& s) -> bool {
        if (s.empty()) return true;
        for (unsigned char c : s) {
            if (!(c == '.' || c == ',' || c == '!' || c == '?' || c == ';' || c == ':' ||
                  c == '-' || c == '\'' || c == '"' || c == '(' || c == ')' || c == '/')) {
                return false;
            }
        }
        return true;
    };

    struct WordItem {
        std::string word;
        double start;
        double end;
    };
    std::vector<WordItem> words;
    std::string curWord;
    double curStart = 0.0;
    double curEnd = 0.0;
    bool hasWord = false;

    auto flush_word = [&]() {
        if (!hasWord) return;
        std::string w = trim_ws(curWord);
        if (!w.empty()) {
            double finalEnd = std::max(curStart + 0.05, curEnd);
            words.push_back({w, curStart, finalEnd});
        }
        curWord.clear();
        hasWord = false;
    };

    int nSeg = whisper_full_n_segments(ctx);
    for (int i = 0; i < nSeg; ++i) {
        int nTok = whisper_full_n_tokens(ctx, i);
        for (int j = 0; j < nTok; ++j) {
            const char* txt = whisper_full_get_token_text(ctx, i, j);
            if (!txt || txt[0] == '[' || txt[0] == '\0') continue;
            whisper_token_data td = whisper_full_get_token_data(ctx, i, j);
            std::string raw(txt);
            bool startsWithSpace = (!raw.empty() && (raw[0] == ' ' || raw[0] == '\t' || raw[0] == '\n'));
            std::string piece = trim_ws(raw);
            if (piece.empty()) continue;

            double sSec = std::max(0.0, td.t0 / 100.0);
            double eSec = std::max(sSec + 0.05, td.t1 / 100.0);

            if (!hasWord) {
                curWord = piece;
                curStart = sSec;
                curEnd = eSec;
                hasWord = true;
            } else if (!startsWithSpace || is_pure_punct(piece)) {
                // Continuation sub-word token (e.g. "ov" + "aries") or trailing punctuation
                curWord += piece;
                curEnd = std::max(curEnd, eSec);
            } else {
                flush_word();
                curWord = piece;
                curStart = sSec;
                curEnd = eSec;
                hasWord = true;
            }
        }
    }
    flush_word();

    std::ostringstream oss;
    oss << "{\"words\":[";
    std::string fullText;
    for (size_t k = 0; k < words.size(); ++k) {
        if (k > 0) {
            oss << ",";
            fullText += " ";
        }
        oss << "{\"word\":\"" << json_escape(words[k].word) << "\","
            << "\"start\":" << words[k].start << ","
            << "\"end\":" << words[k].end << "}";
        fullText += words[k].word;
    }
    oss << "],\"text\":\"" << json_escape(fullText) << "\"}";
    whisper_free(ctx);
    return env->NewStringUTF(oss.str().c_str());
}
