package com.executor.videostudio;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.Log;

import java.nio.ByteBuffer;

/**
 * Native RIFE v4.6 AI Optical Flow bridge (ncnn + Vulkan GPU).
 * Zero-cost when unused (30fps exports stay on direct MediaCodec/GL path).
 */
public final class RifeEngine {
    private static final String TAG = "RifeEngine";
    private static boolean libLoaded = false;
    private static boolean initAttempted = false;
    private static boolean ready = false;
    private static String lastError = "";

    static {
        try {
            System.loadLibrary("executor_rife");
            libLoaded = true;
        } catch (Throwable t) {
            lastError = "libLoad:" + (t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName());
            Log.w(TAG, "executor_rife native lib unavailable: " + t.getMessage());
            libLoaded = false;
        }
    }

    private RifeEngine() {}

    public static synchronized boolean ensureInitialized(Context ctx, boolean useVulkan) {
        if (!libLoaded) {
            if (lastError.isEmpty()) lastError = "libNotLoaded";
            return false;
        }
        if (ctx == null) {
            lastError = "nullCtx";
            return false;
        }
        if (initAttempted) return ready;
        initAttempted = true;
        try {
            ready = nativeInit(ctx.getAssets(), "rife-v4.6", useVulkan);
            if (!ready) {
                String ne = ""; try { ne = nativeGetLastError(); } catch (Throwable ignored) {}
                lastError = (ne != null && !ne.isEmpty()) ? ne : "nativeInitFalse";
            } else {
                lastError = "";
            }
            Log.i(TAG, "RIFE ready=" + ready + " vulkan=" + (ready && nativeIsVulkan()) + " err=" + lastError);
        } catch (Throwable t) {
            lastError = "initEx:" + (t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName());
            Log.e(TAG, "RIFE init failed: " + t.getMessage(), t);
            ready = false;
        }
        return ready;
    }

    public static boolean isReady() {
        return libLoaded && ready;
    }

    public static boolean isVulkanActive() {
        return isReady() && nativeIsVulkan();
    }

    public static String getLastError() {
        return lastError != null ? lastError : "";
    }

    public static boolean interpolate(ByteBuffer rgba0, ByteBuffer rgba1, ByteBuffer outRgba, int w, int h, float timestep) {
        if (!isReady()) {
            if (lastError.isEmpty()) lastError = "notReady";
            return false;
        }
        if (rgba0 == null || rgba1 == null || outRgba == null) {
            lastError = "nullBuf";
            return false;
        }
        if (!rgba0.isDirect() || !rgba1.isDirect() || !outRgba.isDirect()) {
            lastError = "nonDirectBuf";
            return false;
        }
        try {
            boolean ok = nativeInterpolateRgba(rgba0, rgba1, outRgba, w, h, timestep);
            if (!ok) { String ne = ""; try { ne = nativeGetLastError(); } catch (Throwable ignored) {} lastError = (ne != null && !ne.isEmpty()) ? ne : "extractFail"; }
            return ok;
        } catch (Throwable t) {
            lastError = "runEx:" + (t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName());
            Log.e(TAG, "RIFE interpolate error: " + t.getMessage());
            return false;
        }
    }

    public static synchronized void release() {
        if (libLoaded && ready) {
            try { nativeRelease(); } catch (Throwable ignored) {}
        }
        ready = false;
        initAttempted = false;
    }

    private static native boolean nativeInit(AssetManager mgr, String modelDir, boolean wantVulkan);
    private static native boolean nativeInterpolateRgba(ByteBuffer rgba0, ByteBuffer rgba1, ByteBuffer outRgba, int w, int h, float timestep);
    private static native boolean nativeIsVulkan();
    private static native String nativeGetLastError();
    private static native void nativeRelease();
}
