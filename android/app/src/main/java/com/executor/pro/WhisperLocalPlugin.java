package com.executor.pro;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.util.Log;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * On-device, 100% free & offline Whisper word-level timestamp plugin.
 * Supports direct 16kHz mono PCM WAV, MP4/MOV/M4A/MP3, file:// and content:// URIs
 * via Android MediaExtractor + MediaCodec (zero FFmpeg).
 */
@CapacitorPlugin(name = "WhisperLocal")
public class WhisperLocalPlugin extends Plugin {
    private static final String TAG = "WhisperLocal";
    private static volatile boolean libLoaded = false;
    private volatile long activeStartMs = 0L;
    private volatile long transcribeStartMs = 0L;

    // Called from whisper_jni.cpp progress_callback with exact 0..100% progress
    @SuppressWarnings("unused")
    private void onNativeProgress(int nativePct) {
        int clamped = Math.max(0, Math.min(100, nativePct));
        long now = System.currentTimeMillis();
        long elapsedSec = activeStartMs > 0L ? Math.max(0L, (now - activeStartMs) / 1000L) : 0L;
        long tElapsedMs = transcribeStartMs > 0L ? Math.max(0L, now - transcribeStartMs) : 0L;
        int etaSec = -1;
        if (clamped >= 3 && clamped < 100 && tElapsedMs > 500L) {
            double remMs = (double) tElapsedMs * (100.0 - clamped) / (double) clamped;
            etaSec = (int) Math.max(0, Math.round(remMs / 1000.0));
        }
        int overall = 15 + (int) Math.round(clamped * 0.84);
        emitProgress("transcribing", overall, elapsedSec, etaSec, "Transcribing " + clamped + "%");
    }

    private void emitProgress(String stage, int percent, long elapsedSec, int etaSec, String detail) {
        JSObject data = new JSObject();
        data.put("stage", stage);
        data.put("percent", Math.max(0, Math.min(100, percent)));
        data.put("elapsedSec", elapsedSec);
        data.put("etaSec", etaSec);
        data.put("detail", detail);
        notifyListeners("whisperProgress", data);
    }

    static {
        try {
            System.loadLibrary("whisper_jni");
            libLoaded = true;
        } catch (UnsatisfiedLinkError e) {
            Log.e(TAG, "whisper_jni native lib not found: " + e.getMessage());
            libLoaded = false;
        }
    }

    // Native entry point implemented in whisper_jni.cpp
    // Returns JSON string: { "words": [{ "word": "...", "start": 1.23, "end": 1.56 }], "text": "..." }
    private native String nativeTranscribeWav(String modelPath, String wavPath, String language, int threads);

    @PluginMethod
    public void isAvailable(PluginCall call) {
        String modelPath = resolveModelPath(call.getString("modelName", "ggml-small-q5_1.bin"));
        File mf = new File(modelPath);
        JSObject ret = new JSObject();
        ret.put("libLoaded", libLoaded);
        ret.put("modelExists", mf.exists() && mf.length() > 1_000_000L);
        ret.put("modelPath", modelPath);
        ret.put("modelSizeMb", mf.exists() ? (mf.length() / (1024.0 * 1024.0)) : 0.0);
        call.resolve(ret);
    }

    @PluginMethod
    public void transcribe(PluginCall call) {
        if (!libLoaded) {
            call.reject("Native libwhisper_jni.so not compiled in this APK yet.");
            return;
        }
        final String rawPath = call.getString("wavPath");
        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("wavPath (or video/audio URI) is required.");
            return;
        }
        final String modelName = call.getString("modelName", "ggml-small-q5_1.bin");
        final String modelPath = resolveModelPath(modelName);
        final File mf = new File(modelPath);
        if (!mf.exists() || mf.length() < 1_000_000L) {
            call.reject("Whisper model missing at: " + modelPath + " (place ggml-small-q5_1.bin in app files dir).");
            return;
        }
        final String language = call.getString("language", "hi");
        final int threads = Math.max(1, Math.min(6, Runtime.getRuntime().availableProcessors() - 1));

        activeStartMs = System.currentTimeMillis();
        transcribeStartMs = 0L;
        emitProgress("extracting", 1, 0L, -1, "Preparing audio...");

        new Thread(() -> {
            File tempWav = null;
            try {
                String cleanInput = rawPath.trim();
                boolean isContent = cleanInput.startsWith("content://");
                String fsPath = cleanInput.startsWith("file://") ? Uri.parse(cleanInput).getPath() : cleanInput;
                String targetWavPath;

                if (!isContent && fsPath != null && fsPath.toLowerCase().endsWith(".wav")) {
                    File wf = new File(fsPath);
                    if (!wf.exists() || wf.length() < 100L) {
                        call.reject("Audio WAV file not found: " + fsPath);
                        return;
                    }
                    targetWavPath = wf.getAbsolutePath();
                } else {
                    if (!isContent) {
                        File srcF = (fsPath != null) ? new File(fsPath) : null;
                        if (srcF == null || !srcF.exists() || srcF.length() < 100L) {
                            call.reject("Source media file not found: " + cleanInput);
                            return;
                        }
                    }
                    tempWav = new File(getContext().getCacheDir(), "whisper_input_16k.wav");
                    extractTo16kMonoWav(getContext(), cleanInput, tempWav, (pct) -> {
                        long el = activeStartMs > 0L ? Math.max(0L, (System.currentTimeMillis() - activeStartMs) / 1000L) : 0L;
                        emitProgress("extracting", (int) Math.round(pct * 0.14), el, -1, "Extracting audio " + pct + "%");
                    });
                    if (!tempWav.exists() || tempWav.length() < 100L) {
                        call.reject("Could not extract audio track to 16kHz WAV.");
                        return;
                    }
                    targetWavPath = tempWav.getAbsolutePath();
                }

                transcribeStartMs = System.currentTimeMillis();
                long elBefore = activeStartMs > 0L ? Math.max(0L, (transcribeStartMs - activeStartMs) / 1000L) : 0L;
                emitProgress("transcribing", 15, elBefore, -1, "Loading Whisper model...");
                String rawJson = nativeTranscribeWav(modelPath, targetWavPath, language, threads);
                if (rawJson == null || rawJson.trim().isEmpty()) {
                    call.reject("Whisper returned empty output.");
                    return;
                }
                JSONObject parsed = new JSONObject(rawJson);
                JSObject ret = new JSObject();
                ret.put("text", parsed.optString("text", ""));
                JSArray wordsArr = new JSArray();
                JSONArray srcWords = parsed.optJSONArray("words");
                if (srcWords != null) {
                    for (int i = 0; i < srcWords.length(); i++) {
                        JSONObject w = srcWords.optJSONObject(i);
                        if (w == null) continue;
                        JSObject jw = new JSObject();
                        jw.put("word", w.optString("word", "").trim());
                        jw.put("start", w.optDouble("start", 0.0));
                        jw.put("end", w.optDouble("end", 0.0));
                        wordsArr.put(jw);
                    }
                }
                ret.put("words", wordsArr);
                long elDone = activeStartMs > 0L ? Math.max(0L, (System.currentTimeMillis() - activeStartMs) / 1000L) : 0L;
                emitProgress("done", 100, elDone, 0, "Done (" + wordsArr.length() + " words)");
                call.resolve(ret);
            } catch (Exception e) {
                Log.e(TAG, "transcribe failed: " + e.getMessage(), e);
                call.reject("Whisper transcribe failed: " + e.getMessage(), e);
            } finally {
                if (tempWav != null && tempWav.exists()) {
                    try { tempWav.delete(); } catch (Exception ignored) {}
                }
            }
        }, "whisper-transcribe").start();
    }

    /**
     * Decodes any Android-supported audio/video (content:// or file path) into a 16kHz mono 16-bit PCM WAV.
     * Zero FFmpeg, 100% offline.
     */
    private interface ExtractProgressCb { void onPct(int pct); }

    private static void extractTo16kMonoWav(Context ctx, String inputPathOrUri, File outWav, ExtractProgressCb progCb) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        BufferedOutputStream bos = null;
        long totalPcmBytes = 0L;
        final int targetSr = 16000;
        try {
            if (inputPathOrUri.startsWith("content://")) {
                extractor.setDataSource(ctx, Uri.parse(inputPathOrUri), null);
            } else {
                String p = inputPathOrUri.startsWith("file://") ? Uri.parse(inputPathOrUri).getPath() : inputPathOrUri;
                extractor.setDataSource(p);
            }
            int audioTrackIdx = -1;
            MediaFormat format = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    audioTrackIdx = i;
                    format = f;
                    break;
                }
            }
            if (audioTrackIdx < 0 || format == null) {
                throw new Exception("No audio track found in media.");
            }
            extractor.selectTrack(audioTrackIdx);
            String mime = format.getString(MediaFormat.KEY_MIME);
            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(format, null, null, 0);
            codec.start();

            long totalDurUs = format.containsKey(MediaFormat.KEY_DURATION) ? format.getLong(MediaFormat.KEY_DURATION) : 0L;
            int lastExtPct = -1;
            int srcSr = format.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? format.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100;
            int srcCh = format.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;
            int pcmEnc = AudioFormat.ENCODING_PCM_16BIT;
            if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                pcmEnc = format.getInteger(MediaFormat.KEY_PCM_ENCODING);
            }

            if (outWav.exists()) { try { outWav.delete(); } catch (Exception ignored) {} }
            bos = new BufferedOutputStream(new FileOutputStream(outWav), 65536);
            bos.write(new byte[44]);

            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean sawInputEOS = false;
            boolean sawOutputEOS = false;
            double resamplePos = 0.0;
            double step = (double) srcSr / (double) targetSr;

            while (!sawOutputEOS) {
                if (!sawInputEOS) {
                    int inIdx = codec.dequeueInputBuffer(10000);
                    if (inIdx >= 0) {
                        ByteBuffer inBuf = codec.getInputBuffer(inIdx);
                        if (inBuf != null) {
                            int sz = extractor.readSampleData(inBuf, 0);
                            if (sz < 0) {
                                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                sawInputEOS = true;
                            } else {
                                long curSampleUs = extractor.getSampleTime();
                                codec.queueInputBuffer(inIdx, 0, sz, curSampleUs, 0);
                                if (progCb != null && totalDurUs > 0L && curSampleUs >= 0L) {
                                    int p = (int) Math.max(0, Math.min(100, (curSampleUs * 100L) / totalDurUs));
                                    if (p != lastExtPct && (p % 5 == 0 || p == 100)) {
                                        lastExtPct = p;
                                        progCb.onPct(p);
                                    }
                                }
                                extractor.advance();
                            }
                        }
                    }
                }
                int outIdx = codec.dequeueOutputBuffer(info, 10000);
                if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                        srcSr = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                        step = (double) srcSr / (double) targetSr;
                    }
                    if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                        srcCh = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    }
                    if (of.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                        pcmEnc = of.getInteger(MediaFormat.KEY_PCM_ENCODING);
                    }
                } else if (outIdx >= 0) {
                    ByteBuffer outBuf = codec.getOutputBuffer(outIdx);
                    if (outBuf != null && info.size > 0) {
                        outBuf.position(info.offset);
                        outBuf.limit(info.offset + info.size);
                        outBuf.order(ByteOrder.LITTLE_ENDIAN);
                        boolean isFloat = (pcmEnc == AudioFormat.ENCODING_PCM_FLOAT);
                        int bytesPerSample = isFloat ? 4 : 2;
                        int frameCount = info.size / Math.max(1, bytesPerSample * Math.max(1, srcCh));
                        if (frameCount > 0) {
                            float[] mono = new float[frameCount];
                            for (int i = 0; i < frameCount; i++) {
                                float sum = 0f;
                                for (int c = 0; c < srcCh; c++) {
                                    if (isFloat) {
                                        sum += outBuf.getFloat();
                                    } else {
                                        sum += outBuf.getShort() / 32768f;
                                    }
                                }
                                mono[i] = sum / Math.max(1, srcCh);
                            }
                            byte[] outChunk = new byte[Math.max(2, ((int) Math.ceil(frameCount / Math.max(0.01, step)) + 2) * 2)];
                            int outLen = 0;
                            while (resamplePos < frameCount) {
                                int i0 = (int) resamplePos;
                                float frac = (float) (resamplePos - i0);
                                float s0 = mono[i0];
                                float s1 = (i0 + 1 < frameCount) ? mono[i0 + 1] : s0;
                                float val = s0 + (s1 - s0) * frac;
                                if (val > 1f) val = 1f;
                                else if (val < -1f) val = -1f;
                                short q = (short) Math.round(val * 32767f);
                                if (outLen + 2 <= outChunk.length) {
                                    outChunk[outLen++] = (byte) (q & 0xff);
                                    outChunk[outLen++] = (byte) ((q >> 8) & 0xff);
                                }
                                resamplePos += step;
                            }
                            resamplePos -= frameCount;
                            if (resamplePos < 0.0) resamplePos = 0.0;
                            if (outLen > 0) {
                                bos.write(outChunk, 0, outLen);
                                totalPcmBytes += outLen;
                            }
                        }
                    }
                    codec.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        sawOutputEOS = true;
                    }
                }
            }
            bos.flush();
            bos.close();
            bos = null;

            RandomAccessFile raf = new RandomAccessFile(outWav, "rw");
            try {
                raf.seek(0);
                ByteBuffer hdr = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
                hdr.put(new byte[]{'R', 'I', 'F', 'F'});
                hdr.putInt((int) (36L + totalPcmBytes));
                hdr.put(new byte[]{'W', 'A', 'V', 'E', 'f', 'm', 't', ' '});
                hdr.putInt(16);
                hdr.putShort((short) 1);
                hdr.putShort((short) 1);
                hdr.putInt(targetSr);
                hdr.putInt(targetSr * 2);
                hdr.putShort((short) 2);
                hdr.putShort((short) 16);
                hdr.put(new byte[]{'d', 'a', 't', 'a'});
                hdr.putInt((int) totalPcmBytes);
                raf.write(hdr.array());
            } finally {
                raf.close();
            }
        } finally {
            if (bos != null) { try { bos.close(); } catch (Exception ignored) {} }
            if (codec != null) { try { codec.stop(); } catch (Exception ignored) {} try { codec.release(); } catch (Exception ignored) {} }
            try { extractor.release(); } catch (Exception ignored) {}
        }
    }

    private String resolveModelPath(String modelName) {
        File internalDir = new File(getContext().getFilesDir(), "whisper");
        if (!internalDir.exists()) internalDir.mkdirs();
        File f1 = new File(internalDir, modelName);
        if (f1.exists() && f1.length() > 1_000_000L) return f1.getAbsolutePath();
        // Copy bundled model from APK assets/whisper/<modelName> (1-time, 100% offline)
        try (java.io.InputStream is = getContext().getAssets().open("whisper/" + modelName);
             java.io.BufferedOutputStream bos = new java.io.BufferedOutputStream(new java.io.FileOutputStream(f1), 65536)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            bos.flush();
            if (f1.exists() && f1.length() > 1_000_000L) return f1.getAbsolutePath();
        } catch (Exception e) {
            Log.w(TAG, "No bundled asset whisper/" + modelName + ": " + e.getMessage());
            if (f1.exists() && f1.length() < 1_000_000L) { try { f1.delete(); } catch (Exception ignored) {} }
        }
        File extDir = getContext().getExternalFilesDir("whisper");
        if (extDir != null) {
            File f2 = new File(extDir, modelName);
            if (f2.exists() && f2.length() > 1_000_000L) return f2.getAbsolutePath();
        }
        try {
            File pubDoc = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOCUMENTS), "ExecutorPro/whisper/" + modelName);
            if (pubDoc.exists() && pubDoc.length() > 1_000_000L) return pubDoc.getAbsolutePath();
        } catch (Exception ignored) {}
        return f1.getAbsolutePath();
    }
}
