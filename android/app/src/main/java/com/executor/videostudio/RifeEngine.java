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

    static {
        try {
            System.loadLibrary("executor_rife");
            libLoaded = true;
        } catch (Throwable t) {
            Log.w(TAG, "executor_rife native lib unavailable: " + t.getMessage());
            libLoaded = false;
        }
    }

    private RifeEngine() {}

    public static synchronized boolean ensureInitialized(Context ctx, boolean useVulkan) {
        if (!libLoaded || ctx == null) return false;
        if (initAttempted) return ready;
        initAttempted = true;
        try {
            ready = nativeInit(ctx.getAssets(), "rife-v4.6", useVulkan);
            Log.i(TAG, "RIFE ready=" + ready + " vulkan=" + (ready && nativeIsVulkan()));
        } catch (Throwable t) {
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

    public static boolean interpolate(ByteBuffer rgba0, ByteBuffer rgba1, ByteBuffer outRgba, int w, int h, float timestep) {
        if (!isReady() || rgba0 == null || rgba1 == null || outRgba == null) return false;
        if (!rgba0.isDirect() || !rgba1.isDirect() || !outRgba.isDirect()) return false;
        try {
            return nativeInterpolateRgba(rgba0, rgba1, outRgba, w, h, timestep);
        } catch (Throwable t) {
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
    private static native void nativeRelease();
}
