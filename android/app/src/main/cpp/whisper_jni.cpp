#include <jni.h>
#include <android/log.h>
#include <string>
#include <vector>
#include <fstream>
#include <sstream>
#include <cstdint>
#include <cstring>
#include <cmath>
#include <algorithm>
#include <cctype>
#include "whisper.h"

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "WhisperJNI", __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "WhisperJNI", __VA_ARGS__)

static constexpr int SAMPLE_RATE = 16000;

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

static std::string trim_copy(const std::string& s) {
    size_t a = 0;
    while (a < s.size() && std::isspace(static_cast<unsigned char>(s[a]))) ++a;
    size_t b = s.size();
    while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) --b;
    return s.substr(a, b - a);
}

static std::string to_lower_ascii(const std::string& s) {
    std::string out = s;
    for (char& c : out) {
        unsigned char u = static_cast<unsigned char>(c);
        if (u < 128) c = static_cast<char>(std::tolower(u));
    }
    return out;
}

static uint16_t read_u16_le(const uint8_t* p) {
    return static_cast<uint16_t>(p[0] | (static_cast<uint16_t>(p[1]) << 8));
}

static uint32_t read_u32_le(const uint8_t* p) {
    return static_cast<uint32_t>(p[0])
         | (static_cast<uint32_t>(p[1]) << 8)
         | (static_cast<uint32_t>(p[2]) << 16)
         | (static_cast<uint32_t>(p[3]) << 24);
}

// Reads a 16kHz mono 16-bit PCM WAV file into float samples [-1, 1],
// properly scanning RIFF sub-chunks so extra metadata (LIST/INFO/JUNK/bext)
// never gets decoded as garbage audio spikes.
static bool read_wav_16k_mono(const std::string& path, std::vector<float>& pcmf32) {
    std::ifstream ifs(path, std::ios::binary);
    if (!ifs.is_open()) return false;

    uint8_t riffHdr[12];
    ifs.read(reinterpret_cast<char*>(riffHdr), 12);
    if (ifs.gcount() != 12) return false;
    if (std::memcmp(riffHdr, "RIFF", 4) != 0 || std::memcmp(riffHdr + 8, "WAVE", 4) != 0) {
        return false;
    }

    uint16_t audioFormat = 0;
    uint16_t numChannels = 0;
    uint16_t bitsPerSample = 0;
    uint32_t dataOffset = 0;
    uint32_t dataSize = 0;
    bool foundFmt = false;
    bool foundData = false;

    ifs.seekg(0, std::ios::end);
    const std::streamoff fileSize = ifs.tellg();
    ifs.seekg(12, std::ios::beg);

    while (ifs.good() && static_cast<std::streamoff>(ifs.tellg()) + 8 <= fileSize) {
        uint8_t chunkHdr[8];
        ifs.read(reinterpret_cast<char*>(chunkHdr), 8);
        if (ifs.gcount() != 8) break;
        const uint32_t chunkSize = read_u32_le(chunkHdr + 4);
        const std::streamoff payloadPos = ifs.tellg();

        if (std::memcmp(chunkHdr, "fmt ", 4) == 0 && chunkSize >= 16) {
            uint8_t fmtBuf[16];
            ifs.read(reinterpret_cast<char*>(fmtBuf), 16);
            if (ifs.gcount() == 16) {
                audioFormat = read_u16_le(fmtBuf + 0);
                numChannels = read_u16_le(fmtBuf + 2);
                bitsPerSample = read_u16_le(fmtBuf + 14);
                foundFmt = true;
            }
        } else if (std::memcmp(chunkHdr, "data", 4) == 0) {
            dataOffset = static_cast<uint32_t>(payloadPos);
            std::streamoff remaining = fileSize - payloadPos;
            if (remaining < 0) remaining = 0;
            dataSize = (chunkSize == 0 || static_cast<std::streamoff>(chunkSize) > remaining)
                ? static_cast<uint32_t>(remaining)
                : chunkSize;
            foundData = true;
            break;
        }

        // RIFF chunks are padded to an even byte boundary
        const std::streamoff nextPos = payloadPos + static_cast<std::streamoff>(chunkSize) + (chunkSize & 1u);
        if (nextPos > fileSize || nextPos < payloadPos) break;
        ifs.seekg(nextPos, std::ios::beg);
    }

    if (!foundData || dataSize < 2) return false;
    if (foundFmt && audioFormat != 1) {
        LOGE("Unsupported WAV format: %u (expected PCM=1)", audioFormat);
        return false;
    }

    const int channels = (foundFmt && numChannels > 0) ? static_cast<int>(numChannels) : 1;
    const int bps = (foundFmt && bitsPerSample > 0) ? static_cast<int>(bitsPerSample) : 16;
    if (bps != 16) {
        LOGE("Unsupported WAV bit depth: %d (expected 16)", bps);
        return false;
    }

    const size_t totalFrames = static_cast<size_t>(dataSize) / (sizeof(int16_t) * static_cast<size_t>(channels));
    if (totalFrames == 0) return false;

    std::vector<int16_t> raw(totalFrames * static_cast<size_t>(channels));
    ifs.seekg(static_cast<std::streamoff>(dataOffset), std::ios::beg);
    ifs.read(reinterpret_cast<char*>(raw.data()), static_cast<std::streamsize>(raw.size() * sizeof(int16_t)));

    pcmf32.resize(totalFrames);
    if (channels == 1) {
        for (size_t i = 0; i < totalFrames; ++i) {
            pcmf32[i] = static_cast<float>(raw[i]) / 32768.0f;
        }
    } else {
        for (size_t i = 0; i < totalFrames; ++i) {
            float sum = 0.0f;
            for (int c = 0; c < channels; ++c) {
                sum += static_cast<float>(raw[i * channels + c]) / 32768.0f;
            }
            pcmf32[i] = sum / static_cast<float>(channels);
        }
    }
    return true;
}

static float compute_rms(const float* samples, size_t count) {
    if (!samples || count == 0) return 0.0f;
    double sumSq = 0.0;
    for (size_t i = 0; i < count; ++i) {
        double v = static_cast<double>(samples[i]);
        sumSq += v * v;
    }
    return static_cast<float>(std::sqrt(sumSq / static_cast<double>(count)));
}

struct AudioChunk {
    size_t startSample;
    size_t lengthSamples;
};

// Splits long audio into 20–28s chunks at the quietest 100ms RMS window so
// Whisper's internal 30s seek drift can never cascade past a single chunk.
static std::vector<AudioChunk> split_audio_chunks(const std::vector<float>& pcm) {
    std::vector<AudioChunk> chunks;
    const size_t total = pcm.size();
    const size_t minChunk = static_cast<size_t>(20 * SAMPLE_RATE);
    const size_t maxChunk = static_cast<size_t>(28 * SAMPLE_RATE);
    const size_t hardMax  = static_cast<size_t>(30 * SAMPLE_RATE);
    const size_t frameLen = static_cast<size_t>(SAMPLE_RATE / 10); // 100ms
    const size_t minTail  = static_cast<size_t>(SAMPLE_RATE / 2);  // 0.5s

    if (total == 0) return chunks;
    if (total <= hardMax) {
        chunks.push_back({0, total});
        return chunks;
    }

    size_t pos = 0;
    while (pos < total) {
        const size_t rem = total - pos;
        if (rem <= hardMax) {
            chunks.push_back({pos, rem});
            break;
        }

        const size_t searchStart = pos + minChunk;
        const size_t searchEnd = std::min(total - minTail, pos + maxChunk);
        size_t bestCut = std::min(total, pos + maxChunk);
        float bestRms = 1e9f;

        if (searchEnd > searchStart + frameLen) {
            for (size_t idx = searchStart; idx + frameLen <= searchEnd; idx += frameLen / 2) {
                float rms = compute_rms(pcm.data() + idx, frameLen);
                if (rms < bestRms) {
                    bestRms = rms;
                    bestCut = idx + frameLen / 2;
                }
            }
        }

        if (bestCut <= pos) bestCut = std::min(total, pos + maxChunk);
        chunks.push_back({pos, bestCut - pos});
        pos = bestCut;
    }
    return chunks;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_executor_pro_WhisperLocalPlugin_nativeTranscribeWav(
    JNIEnv* env, jobject /*thiz*/,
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

    // Clean word-level segmentation (max_len=1 broke cross-attention timestamps on Hindi)
    params.token_timestamps = true;
    params.split_on_word = true;
    params.max_len = 0;
    params.single_segment = false;

    // Anti-hallucination & anti-drift guards
    params.no_context = true;
    params.suppress_blank = true;
    params.suppress_nst = true;
    params.no_speech_thold = 0.6f;
    params.entropy_thold = 2.4f;
    params.logprob_thold = -1.0f;
    params.temperature = 0.0f;
    params.temperature_inc = 0.2f;

    const std::vector<AudioChunk> chunks = split_audio_chunks(pcmf32);
    LOGI("Transcribing %zu samples (%.1fs) in %zu chunk(s), lang=%s",
         pcmf32.size(), static_cast<double>(pcmf32.size()) / SAMPLE_RATE,
         chunks.size(), lang.c_str());

    std::ostringstream oss;
    oss << "{\"words\":[";
    std::string fullText;
    bool firstWord = true;
    double lastEndSec = 0.0;

    for (size_t ci = 0; ci < chunks.size(); ++ci) {
        const AudioChunk& ch = chunks[ci];
        if (ch.lengthSamples < static_cast<size_t>(SAMPLE_RATE / 4)) continue; // <250ms

        const float* chunkPtr = pcmf32.data() + ch.startSample;
        const float chunkRms = compute_rms(chunkPtr, ch.lengthSamples);
        if (chunkRms < 0.002f) {
            // Pure silence / dead air — skip so Whisper cannot hallucinate on it
            LOGI("Skipping silent chunk %zu (rms=%.5f)", ci, chunkRms);
            continue;
        }

        const double chunkOffsetSec = static_cast<double>(ch.startSample) / static_cast<double>(SAMPLE_RATE);
        const double chunkDurSec = static_cast<double>(ch.lengthSamples) / static_cast<double>(SAMPLE_RATE);
        const double chunkEndSec = chunkOffsetSec + chunkDurSec;

        if (whisper_full(ctx, params, chunkPtr, static_cast<int>(ch.lengthSamples)) != 0) {
            LOGE("whisper_full failed on chunk %zu", ci);
            continue;
        }

        std::string prevNormWord;
        int repeatCount = 0;

        const int nSeg = whisper_full_n_segments(ctx);
        for (int i = 0; i < nSeg; ++i) {
            // Drop pure non-speech / hallucinated silence segments
            const float noSpeechProb = whisper_full_get_segment_no_speech_prob(ctx, i);
            if (noSpeechProb > 0.75f) continue;

            const int nTok = whisper_full_n_tokens(ctx, i);
            for (int j = 0; j < nTok; ++j) {
                const char* txt = whisper_full_get_token_text(ctx, i, j);
                if (!txt || txt[0] == '[' || txt[0] == '\0') continue;

                std::string tokStr(txt);
                std::string trimmed = trim_copy(tokStr);
                if (trimmed.empty()) continue;

                // Anti-looping filter: drop >= 4 identical consecutive tokens in a chunk
                std::string norm = to_lower_ascii(trimmed);
                if (norm == prevNormWord) {
                    ++repeatCount;
                    if (repeatCount >= 4) continue;
                } else {
                    prevNormWord = norm;
                    repeatCount = 1;
                }

                whisper_token_data td = whisper_full_get_token_data(ctx, i, j);
                double relS = std::max(0.0, static_cast<double>(td.t0) / 100.0);
                double relE = std::max(relS + 0.04, static_cast<double>(td.t1) / 100.0);

                double sSec = std::min(chunkEndSec, chunkOffsetSec + relS);
                double eSec = std::min(chunkEndSec + 0.05, chunkOffsetSec + relE);

                // Keep timestamps monotonic across chunks without crushing real offsets
                if (sSec < lastEndSec - 0.15) {
                    sSec = std::max(chunkOffsetSec, lastEndSec - 0.02);
                }
                if (eSec < sSec + 0.04) {
                    eSec = std::min(chunkEndSec + 0.05, sSec + 0.04);
                }
                lastEndSec = std::max(lastEndSec, eSec);

                if (!firstWord) oss << ",";
                firstWord = false;
                oss << "{\"word\":\"" << json_escape(tokStr) << "\","
                    << "\"start\":" << sSec << ","
                    << "\"end\":" << eSec << "}";
                fullText += tokStr;
            }
        }
    }

    oss << "],\"text\":\"" << json_escape(fullText) << "\"}";
    whisper_free(ctx);
    return env->NewStringUTF(oss.str().c_str());
}
