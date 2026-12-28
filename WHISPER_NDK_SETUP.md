# Executor PRO — On-Device Whisper (`libwhisper_jni.so`) Setup

## 1. Exact Folder Layout (inside `android/app/`)
```text
android/app/
├── build.gradle
└── src/main/
    ├── java/com/executor/pro/
    │   ├── GpuExportPlugin.java       (rename from GpuExportPlugin_v2.java)
    │   └── WhisperLocalPlugin.java
    ├── assets/public/
    │   └── index.html                 (rename from index_dynamic_v2.html)
    └── cpp/
        ├── CMakeLists.txt
        ├── whisper_jni.cpp
        └── whisper.cpp/               (cloned repo)
```

## 2. Clone `whisper.cpp` (once)
```bash
cd android/app/src/main/cpp
git clone --depth 1 https://github.com/ggml-org/whisper.cpp.git
```

## 3. Add to `android/app/build.gradle` (inside `android { ... }`)
```gradle
android {
    defaultConfig {
        ndk {
            abiFilters "arm64-v8a"
        }
        externalNativeBuild {
            cmake {
                cppFlags "-std=c++17 -O3"
                arguments "-DANDROID_STL=c++_shared"
            }
        }
    }
    externalNativeBuild {
        cmake {
            path "src/main/cpp/CMakeLists.txt"
            version "3.22.1"
        }
    }
    packagingOptions {
        jniLibs {
            pickFirsts += ["lib/arm64-v8a/libc++_shared.so"]
        }
    }
}
```
*(Android Studio SDK Manager → SDK Tools → check **NDK (Side by side)** and **CMake 3.22.1**.)*

## 4. Register Plugin in `MainActivity.java`
```java
registerPlugin(WhisperLocalPlugin.class);
```

## 5. Model File (`ggml-base-q5_1.bin`, ~57 MB, 100% Free & Offline)
Download `ggml-base-q5_1.bin` from Hugging Face (`ggerganov/whisper.cpp`) and place it in either:
- `/Android/data/<your.app.package>/files/ggml-base-q5_1.bin`, OR
- App internal `getFilesDir()/ggml-base-q5_1.bin`

## 6. Important Audio Input Note (`.mp4` vs `.wav`)
`WhisperLocalPlugin.java` calls `nativeTranscribeWav(modelPath, wavPath, language, threads)`, which expects a **16 kHz mono 16-bit PCM `.wav` file** — NOT a raw `.mp4`. Before testing transcription on device, decode the A-Roll audio track to a temp 16 kHz mono `.wav` (using `MediaExtractor` + `MediaCodec` PCM output) and pass that `.wav` path to `transcribeWav(...)`.
