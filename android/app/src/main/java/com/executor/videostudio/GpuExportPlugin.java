package com.executor.videostudio;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Rect;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.segmentation.Segmentation;
import com.google.mlkit.vision.segmentation.SegmentationMask;
import com.google.mlkit.vision.segmentation.Segmenter;
import com.google.mlkit.vision.segmentation.selfie.SelfieSegmenterOptions;
import android.graphics.SurfaceTexture;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;
import android.media.Image;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import android.app.Activity;
import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.util.Base64;
import android.util.Size;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import android.content.Context;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import android.media.MediaMuxer;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLUtils;
import android.opengl.Matrix;
import android.view.Surface;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.BufferedOutputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "GpuExport")
public class GpuExportPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;
    private final java.util.concurrent.atomic.AtomicLong activeRunId = new java.util.concurrent.atomic.AtomicLong(0L);
    // Pillar 2: Zero-PNG Live Loopback Overlay Stream (127.0.0.1 ephemeral port)
    private volatile ServerSocket liveOvServer = null;
    private volatile boolean liveOvServerStop = false;
    private volatile int liveOvPort = 0;
    private volatile int liveOvW = 0, liveOvH = 0;
    private final Object liveOvSync = new Object();
    private ByteBuffer liveOvBuf = null;
    private volatile long liveOvReadyReq = -1L;
    private volatile String liveOvReadyStatus = "";

    private static final float[] FULL_QUAD = {
        -1f, -1f, 0f, 0f,
         1f, -1f, 1f, 0f,
        -1f,  1f, 0f, 1f,
         1f,  1f, 1f, 1f
    };

    private static final String VS_OES =
        "attribute vec2 aPos;\n" +
        "attribute vec2 aTex;\n" +
        "uniform mat4 uSTMatrix;\n" +
        "uniform vec4 uRect;\n" +
        "uniform vec4 uCrop;\n" +
        "uniform float uFlipH;\n" +
        "uniform float uRotRad;\n" +
        "varying vec2 vTex;\n" +
        "varying vec2 vLocal;\n" +
        "void main() {\n" +
        "  vec2 pos = vec2(mix(uRect.x, uRect.z, (aPos.x + 1.0) * 0.5), mix(uRect.y, uRect.w, (aPos.y + 1.0) * 0.5));\n" +
        "  gl_Position = vec4(pos, 0.0, 1.0);\n" +
        "  vLocal = aTex;\n" +
        "  vec2 t = aTex - 0.5;\n" +
        "  if (uFlipH > 0.5) t.x = -t.x;\n" +
        "  if (abs(uRotRad) > 0.01) {\n" +
        "    float cs = cos(uRotRad); float sn = sin(uRotRad);\n" +
        "    t = vec2(t.x * cs - t.y * sn, t.x * sn + t.y * cs);\n" +
        "  }\n" +
        "  vec2 cTex = uCrop.xy + (t + 0.5) * uCrop.zw;\n" +
        "  vTex = (uSTMatrix * vec4(cTex, 0.0, 1.0)).xy;\n" +
        "}";

    // Phase 2: Auto-despill A-Roll Matte composite shader (only active when user enables Studio BG & mattePath is provided)
    private static final String FS_OES_MATTE =
        "#extension GL_OES_EGL_image_external : require\n" +
        "precision mediump float;\n" +
        "varying vec2 vTex;\n" +
        "varying vec2 vLocal;\n" +
        "uniform samplerExternalOES uTex;\n" +
        "uniform samplerExternalOES uMatteTex;\n" +
        "uniform vec3 uWallRgb;\n" +
        "uniform float uBright;\n" +
        "uniform float uContrast;\n" +
        "uniform float uSat;\n" +
        "uniform float uGray;\n" +
        "uniform float uWarm;\n" +
        "uniform float uOpacity;\n" +
        "void main() {\n" +
        "  vec4 c = texture2D(uTex, vTex);\n" +
        "  float m = texture2D(uMatteTex, vTex).r;\n" +
        "  float a = smoothstep(0.24, 0.86, m);\n" +
        "  if (a < 0.01) discard;\n" +
        "  float edge = (1.0 - smoothstep(0.22, 0.88, m)) * a;\n" +
        "  float wl = max(0.001, dot(uWallRgb, vec3(0.299, 0.587, 0.114)));\n" +
        "  float cl = dot(c.rgb, vec3(0.299, 0.587, 0.114));\n" +
        "  vec3 decontam = mix(c.rgb, (c.rgb - uWallRgb * (1.0 - a) * 0.55) / max(0.35, a), edge * 0.65);\n" +
        "  float dl = dot(decontam, vec3(0.299, 0.587, 0.114));\n" +
        "  vec3 wTint = clamp(uWallRgb / wl, 0.0, 2.0);\n" +
        "  vec3 spillFree = mix(decontam, vec3(dl), edge * 0.28 * clamp(length(wTint - vec3(1.0)), 0.20, 1.0));\n" +
        "  vec3 col = clamp(spillFree, 0.0, 1.0);\n" +
        "  col = (col - 0.5) * uContrast + 0.5;\n" +
        "  col *= uBright;\n" +
        "  col.r += uWarm * 0.14; col.b -= uWarm * 0.12;\n" +
        "  float l = dot(col, vec3(0.299, 0.587, 0.114));\n" +
        "  col = mix(vec3(l), col, uSat);\n" +
        "  col = mix(col, vec3(l), uGray);\n" +
        "  gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a * uOpacity * a);\n" +
        "}";

    // Phase 3: Studio BG backdrop shader (solid / smooth gradient / custom photo)
    private static final String FS_STUDIO_BG =
        "precision mediump float;\n" +
        "varying vec2 vTex;\n" +
        "uniform int uBgMode;\n" +
        "uniform vec3 uBg1;\n" +
        "uniform vec3 uBg2;\n" +
        "uniform sampler2D uBgTex;\n" +
        "uniform int uHasBgTex;\n" +
        "uniform vec4 uBgCrop;\n" +
        "void main() {\n" +
        "  vec3 col = uBg1;\n" +
        "  if (uBgMode == 1) {\n" +
        "    col = mix(uBg1, uBg2, clamp((1.0 - vTex.y) * 0.85 + vTex.x * 0.15, 0.0, 1.0));\n" +
        "  } else if (uBgMode == 2 && uHasBgTex == 1) {\n" +
        "    vec2 uv = uBgCrop.xy + vec2(vTex.x, 1.0 - vTex.y) * uBgCrop.zw;\n" +
        "    col = texture2D(uBgTex, clamp(uv, 0.0, 1.0)).rgb;\n" +
        "  }\n" +
        "  gl_FragColor = vec4(col, 1.0);\n" +
        "}";

    // Phase 3: Active export-only matte state (cleared in finally)
    private volatile boolean activeMatteOn = false;
    private VideoDecoderHelper activeMatteArDec = null;
    private VideoDecoderHelper activeMatteDec = null;
    private int activeProgOes = 0;
    private int activeProgOesMatte = 0;
    private int activeProgStudioBg = 0;
    private int activeBgImgTex = 0;
    private int activeBgImgW = 0;
    private int activeBgImgH = 0;
    private int activeBgModeCode = 0;
    private float[] activeBgRgb1 = new float[]{0.08f, 0.09f, 0.14f};
    private float[] activeBgRgb2 = new float[]{0.16f, 0.12f, 0.25f};
    private float[] activeWallRgb = new float[]{0.9f, 0.9f, 0.9f};

    private static final String FS_OES =
        "#extension GL_OES_EGL_image_external : require\n" +
        "precision mediump float;\n" +
        "varying vec2 vTex;\n" +
        "varying vec2 vLocal;\n" +
        "uniform samplerExternalOES uTex;\n" +
        "uniform float uBright;\n" +
        "uniform float uContrast;\n" +
        "uniform float uSat;\n" +
        "uniform float uGray;\n" +
        "uniform float uWarm;\n" +
        "uniform float uOpacity;\n" +
        "uniform vec2 uBoxPx;\n" +
        "uniform float uCornerPx;\n" +
        "uniform float uBorderPx;\n" +
        "uniform vec3 uBorderClr;\n" +
        "void main() {\n" +
        "  vec4 c = texture2D(uTex, vTex);\n" +
        "  c.rgb *= uBright;\n" +
        "  c.rgb = (c.rgb - 0.5) * uContrast + 0.5;\n" +
        "  float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));\n" +
        "  c.rgb = mix(vec3(luma), c.rgb, uSat);\n" +
        "  if (uWarm > 0.01) {\n" +
        "    vec3 sepia = vec3(dot(c.rgb, vec3(0.393, 0.769, 0.189)), dot(c.rgb, vec3(0.349, 0.686, 0.168)), dot(c.rgb, vec3(0.272, 0.534, 0.131)));\n" +
        "    c.rgb = mix(c.rgb, sepia, uWarm);\n" +
        "  }\n" +
        "  if (uGray > 0.5) c.rgb = vec3(luma);\n" +
        "  vec3 rgb = clamp(c.rgb, 0.0, 1.0);\n" +
        "  float alpha = c.a * uOpacity;\n" +
        "  if (uCornerPx > 0.5 || uBorderPx > 0.5) {\n" +
        "    vec2 halfB = uBoxPx * 0.5;\n" +
        "    vec2 p = (vLocal - 0.5) * uBoxPx;\n" +
        "    float r = min(uCornerPx, min(halfB.x, halfB.y));\n" +
        "    vec2 q = abs(p) - (halfB - vec2(r));\n" +
        "    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;\n" +
        "    if (d > 1.0) discard;\n" +
        "    float edgeAA = 1.0 - smoothstep(-0.5, 1.0, d);\n" +
        "    if (uBorderPx > 0.2 && d > -uBorderPx) {\n" +
        "      float bMix = smoothstep(-uBorderPx - 1.0, -uBorderPx + 0.5, d);\n" +
        "      rgb = mix(rgb, uBorderClr, bMix);\n" +
        "    }\n" +
        "    alpha *= edgeAA;\n" +
        "  }\n" +
        "  gl_FragColor = vec4(rgb, alpha);\n" +
        "}";

    private static final String VS_2D =
        "attribute vec2 aPos;\n" +
        "attribute vec2 aTex;\n" +
        "varying vec2 vTex;\n" +
        "void main() {\n" +
        "  gl_Position = vec4(aPos, 0.0, 1.0);\n" +
        "  vTex = vec2(aTex.x, 1.0 - aTex.y);\n" +
        "}";

    private static final String FS_2D =
        "precision highp float;\n" +
        "varying vec2 vTex;\n" +
        "uniform sampler2D uTex;\n" +
        "void main() {\n" +
        "  gl_FragColor = texture2D(uTex, vTex);\n" +
        "}";

    private static final String VS_BLEND =
        "attribute vec2 aPos;\n" +
        "attribute vec2 aTex;\n" +
        "varying vec2 vTex;\n" +
        "void main() {\n" +
        "  gl_Position = vec4(aPos, 0.0, 1.0);\n" +
        "  vTex = aTex;\n" +
        "}";

    private static final String FS_BLEND =
        "precision highp float;\n" +
        "varying vec2 vTex;\n" +
        "uniform sampler2D uTexA;\n" +
        "uniform sampler2D uTexB;\n" +
        "uniform float uAlpha;\n" +
        "uniform vec2 uTexel;\n" +
        "float lumaOf(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }\n" +
        "float blockSad(vec2 uvA, vec2 uvB, vec2 stepPx) {\n" +
        "  float s = 0.0;\n" +
        "  vec2 o0 = vec2(-stepPx.x, -stepPx.y);\n" +
        "  vec2 o1 = vec2( stepPx.x, -stepPx.y);\n" +
        "  vec2 o2 = vec2(0.0, 0.0);\n" +
        "  vec2 o3 = vec2(-stepPx.x,  stepPx.y);\n" +
        "  vec2 o4 = vec2( stepPx.x,  stepPx.y);\n" +
        "  s += abs(lumaOf(texture2D(uTexA, clamp(uvA + o0, 0.0, 1.0)).rgb) - lumaOf(texture2D(uTexB, clamp(uvB + o0, 0.0, 1.0)).rgb));\n" +
        "  s += abs(lumaOf(texture2D(uTexA, clamp(uvA + o1, 0.0, 1.0)).rgb) - lumaOf(texture2D(uTexB, clamp(uvB + o1, 0.0, 1.0)).rgb));\n" +
        "  s += abs(lumaOf(texture2D(uTexA, clamp(uvA + o2, 0.0, 1.0)).rgb) - lumaOf(texture2D(uTexB, clamp(uvB + o2, 0.0, 1.0)).rgb)) * 1.5;\n" +
        "  s += abs(lumaOf(texture2D(uTexA, clamp(uvA + o3, 0.0, 1.0)).rgb) - lumaOf(texture2D(uTexB, clamp(uvB + o3, 0.0, 1.0)).rgb));\n" +
        "  s += abs(lumaOf(texture2D(uTexA, clamp(uvA + o4, 0.0, 1.0)).rgb) - lumaOf(texture2D(uTexB, clamp(uvB + o4, 0.0, 1.0)).rgb));\n" +
        "  return s * 0.181818;\n" +
        "}\n" +
        "void main() {\n" +
        "  vec3 cA0 = texture2D(uTexA, vTex).rgb;\n" +
        "  vec3 cB0 = texture2D(uTexB, vTex).rgb;\n" +
        "  float baseDiff = abs(lumaOf(cA0) - lumaOf(cB0));\n" +
        "  vec3 fallback = mix(cA0, cB0, uAlpha);\n" +
        "  if (baseDiff < 0.014) {\n" +
        "    gl_FragColor = vec4(fallback, 1.0);\n" +
        "    return;\n" +
        "  }\n" +
        "  float cutBlend = smoothstep(0.30, 0.50, baseDiff);\n" +
        "  if (cutBlend > 0.99) {\n" +
        "    gl_FragColor = vec4(mix(fallback, uAlpha < 0.5 ? cA0 : cB0, 0.85), 1.0);\n" +
        "    return;\n" +
        "  }\n" +
        "  vec2 stepBlk = uTexel * 3.0;\n" +
        "  vec2 bestV = vec2(0.0);\n" +
        "  float bestSad = blockSad(vTex, vTex, stepBlk);\n" +
        "  for (int iy = -2; iy <= 2; iy++) {\n" +
        "    for (int ix = -2; ix <= 2; ix++) {\n" +
        "      if (ix == 0 && iy == 0) continue;\n" +
        "      vec2 dv = vec2(float(ix), float(iy)) * uTexel * 2.5;\n" +
        "      float sad = blockSad(vTex - dv * 0.5, vTex + dv * 0.5, stepBlk);\n" +
        "      if (sad + 0.008 < bestSad) { bestSad = sad; bestV = dv; }\n" +
        "    }\n" +
        "  }\n" +
        "  vec2 uvAr = clamp(vTex - bestV * 0.5, 0.0, 1.0);\n" +
        "  vec2 uvBr = clamp(vTex + bestV * 0.5, 0.0, 1.0);\n" +
        "  float gx = (lumaOf(texture2D(uTexA, clamp(uvAr + vec2(uTexel.x * 2.0, 0.0), 0.0, 1.0)).rgb) - lumaOf(texture2D(uTexA, clamp(uvAr - vec2(uTexel.x * 2.0, 0.0), 0.0, 1.0)).rgb)) * 0.25;\n" +
        "  float gy = (lumaOf(texture2D(uTexA, clamp(uvAr + vec2(0.0, uTexel.y * 2.0), 0.0, 1.0)).rgb) - lumaOf(texture2D(uTexA, clamp(uvAr - vec2(0.0, uTexel.y * 2.0), 0.0, 1.0)).rgb)) * 0.25;\n" +
        "  float gt = lumaOf(texture2D(uTexB, uvBr).rgb) - lumaOf(texture2D(uTexA, uvAr).rgb);\n" +
        "  float denom = gx * gx + gy * gy + 0.035;\n" +
        "  vec2 lk = clamp(vec2(-gt * gx / denom, -gt * gy / denom), -1.5, 1.5) * uTexel;\n" +
        "  vec2 flow = bestV + lk;\n" +
        "  vec3 wA = texture2D(uTexA, clamp(vTex - flow * uAlpha, 0.0, 1.0)).rgb;\n" +
        "  vec3 wB = texture2D(uTexB, clamp(vTex + flow * (1.0 - uAlpha), 0.0, 1.0)).rgb;\n" +
        "  float warpDiff = abs(lumaOf(wA) - lumaOf(wB));\n" +
        "  float conf = smoothstep(0.008, 0.075, baseDiff - warpDiff) * (1.0 - cutBlend);\n" +
        "  vec3 warped = mix(wA, wB, uAlpha);\n" +
        "  vec3 blended = mix(fallback, warped, conf);\n" +
        "  gl_FragColor = vec4(mix(blended, uAlpha < 0.5 ? cA0 : cB0, cutBlend * 0.5), 1.0);\n" +
        "}";

    private static final String VS_TRANS =
        "attribute vec2 aPos;\n" +
        "attribute vec2 aTex;\n" +
        "uniform vec4 uRect;\n" +
        "varying vec2 vTex;\n" +
        "void main() {\n" +
        "  vec2 pos = vec2(mix(uRect.x, uRect.z, (aPos.x + 1.0) * 0.5), mix(uRect.y, uRect.w, (aPos.y + 1.0) * 0.5));\n" +
        "  gl_Position = vec4(pos, 0.0, 1.0);\n" +
        "  vTex = aTex;\n" +
        "}";

    private static final String FS_TRANS =
        "precision mediump float;\n" +
        "varying vec2 vTex;\n" +
        "uniform sampler2D uTex;\n" +
        "uniform float uAlpha;\n" +
        "void main() {\n" +
        "  vec4 c = texture2D(uTex, vTex);\n" +
        "  gl_FragColor = vec4(c.rgb, c.a * uAlpha);\n" +
        "}";

    private static final String VS_GL_TRANS =
        "attribute vec2 aPos;\n" +
        "attribute vec2 aTex;\n" +
        "varying vec2 vTex;\n" +
        "void main() {\n" +
        "  gl_Position = vec4(aPos, 0.0, 1.0);\n" +
        "  vTex = aTex;\n" +
        "}";

    private static final String FS_GL_TRANS =
        "precision mediump float;\n" +
        "varying vec2 vTex;\n" +
        "uniform sampler2D uTexA;\n" +
        "uniform sampler2D uTexB;\n" +
        "uniform float uProg;\n" +
        "uniform float uDir;\n" +
        "uniform int uMode;\n" +
        "vec2 safeUv(vec2 uv) {\n" +
        "  vec2 m = mod(uv, 2.0);\n" +
        "  return vec2(m.x > 1.0 ? 2.0 - m.x : m.x, m.y > 1.0 ? 2.0 - m.y : m.y);\n" +
        "}\n" +
        "vec4 getA(vec2 uv) {\n" +
        "  return texture2D(uTexA, safeUv(uv));\n" +
        "}\n" +
        "vec4 getB(vec2 uv) {\n" +
        "  return texture2D(uTexB, safeUv(uv));\n" +
        "}\n" +
        "vec2 zoomUv(vec2 uv, float sc) { return (uv - 0.5) / max(0.01, sc) + 0.5; }\n" +
        "vec2 rotZoomUv(vec2 uv, float sc, float ang) {\n" +
        "  vec2 d = uv - 0.5; float cs = cos(ang); float sn = sin(ang);\n" +
        "  return vec2(d.x * cs - d.y * sn, d.x * sn + d.y * cs) / max(0.01, sc) + 0.5;\n" +
        "}\n" +
        "void main() {\n" +
        "  float p = clamp(uProg, 0.0, 1.0);\n" +
        "  vec4 col = vec4(0.0, 0.0, 0.0, 1.0);\n" +
        "  if (uMode == 1) {\n" +
        "    col = (vTex.x + p < 1.0) ? getA(vTex + vec2(p, 0.0)) : getB(vTex - vec2(1.0 - p, 0.0));\n" +
        "  } else if (uMode == 2) {\n" +
        "    float b = sin(p * 3.14159) * 0.016;\n" +
        "    vec4 acc = vec4(0.0);\n" +
        "    for (int i = -2; i <= 2; i++) {\n" +
        "      float ox = float(i) * b;\n" +
        "      vec2 uv = vTex + vec2(ox, 0.0);\n" +
        "      acc += (uv.x + p < 1.0) ? getA(uv + vec2(p, 0.0)) : getB(uv - vec2(1.0 - p, 0.0));\n" +
        "    }\n" +
        "    col = acc * 0.2;\n" +
        "  } else if (uMode == 3) {\n" +
        "    col = (vTex.x - p > 0.0) ? getA(vTex - vec2(p, 0.0)) : getB(vTex + vec2(1.0 - p, 0.0));\n" +
        "  } else if (uMode == 4) {\n" +
        "    col = (vTex.y - p > 0.0) ? getA(vTex - vec2(0.0, p)) : getB(vTex + vec2(0.0, 1.0 - p));\n" +
        "  } else if (uMode == 5) {\n" +
        "    col = (vTex.y + p < 1.0) ? getA(vTex + vec2(0.0, p)) : getB(vTex - vec2(0.0, 1.0 - p));\n" +
        "  } else if (uMode == 6) {\n" +
        "    col = mix(getA(zoomUv(vTex, 1.0 + 0.22 * p)), getB(zoomUv(vTex, 1.16 - 0.16 * p)), p);\n" +
        "  } else if (uMode == 7) {\n" +
        "    col = mix(getA(zoomUv(vTex, 1.0 + 0.16 * p)), getB(rotZoomUv(vTex, 0.84 + 0.16 * p, (1.0 - p) * 0.22 * uDir)), p);\n" +
        "  } else if (uMode == 8) {\n" +
        "    float dist = length(vTex - 0.5) / 0.72;\n" +
        "    float m = 1.0 - smoothstep(p - 0.025, p + 0.025, dist);\n" +
        "    col = mix(getA(vTex), getB(vTex), m);\n" +
        "  } else if (uMode == 9) {\n" +
        "    float m = 1.0 - smoothstep(p * 0.5 - 0.015, p * 0.5 + 0.015, abs(vTex.x - 0.5));\n" +
        "    col = mix(getA(vTex), getB(vTex), m);\n" +
        "  } else if (uMode == 10) {\n" +
        "    float m = 1.0 - smoothstep(p - 0.02, p + 0.02, 1.0 - vTex.y);\n" +
        "    col = mix(getA(vTex), getB(vTex), m);\n" +
        "  } else if (uMode == 11) {\n" +
        "    float m = 1.0 - smoothstep(p - 0.02, p + 0.02, vTex.x);\n" +
        "    col = mix(getA(vTex), getB(vTex), m);\n" +
        "  } else if (uMode == 12) {\n" +
        "    float d = (vTex.x + (1.0 - vTex.y) * 0.14) / 1.14;\n" +
        "    float m = 1.0 - smoothstep(p - 0.015, p + 0.015, d);\n" +
        "    col = mix(getA(vTex), getB(vTex), m);\n" +
        "  } else if (uMode == 13) {\n" +
        "    float amt = sin(p * 3.14159) * 0.026;\n" +
        "    float sl = step(0.5, fract(sin(floor(vTex.y * 18.0) * 12.9898 + p * 40.0) * 43758.5453)) * 2.0 - 1.0;\n" +
        "    vec2 gUv = vTex + vec2(sl * amt, 0.0);\n" +
        "    vec4 cA = vec4(getA(gUv + vec2(amt, 0.0)).r, getA(gUv).g, getA(gUv - vec2(amt, 0.0)).b, 1.0);\n" +
        "    vec4 cB = vec4(getB(gUv - vec2(amt, 0.0)).r, getB(gUv).g, getB(gUv + vec2(amt, 0.0)).b, 1.0);\n" +
        "    col = mix(cA, cB, p);\n" +
        "  } else if (uMode == 14) {\n" +
        "    float bA = p * 0.007; float bB = (1.0 - p) * 0.009;\n" +
        "    vec4 cA = (getA(vTex) + getA(vTex + vec2(bA, 0.0)) + getA(vTex - vec2(bA, 0.0)) + getA(vTex + vec2(0.0, bA)) + getA(vTex - vec2(0.0, bA))) * 0.2;\n" +
        "    vec4 cB = (getB(vTex) + getB(vTex + vec2(bB, 0.0)) + getB(vTex - vec2(bB, 0.0)) + getB(vTex + vec2(0.0, bB)) + getB(vTex - vec2(0.0, bB))) * 0.2;\n" +
        "    col = mix(cA, cB, p);\n" +
        "  } else if (uMode == 15) {\n" +
        "    float pk = sin(p * 3.14159) * 0.58;\n" +
        "    col = mix(getA(vTex), getB(vTex), p) + vec4(pk, pk * 0.90, pk * 0.75, 0.0);\n" +
        "  } else if (uMode == 16) {\n" +
        "    vec4 cA = getA(vTex); float lm = dot(cA.rgb, vec3(0.299, 0.587, 0.114));\n" +
        "    cA.rgb = mix(cA.rgb, vec3(lm), min(1.0, p * 1.4));\n" +
        "    col = mix(cA, getB(vTex), p);\n" +
        "  } else if (uMode == 17) {\n" +
        "    // cross-zoom: 5-tap radial directional zoom blur\n" +
        "    float strength = sin(p * 3.14159) * 0.085;\n" +
        "    vec2 dir = vTex - 0.5;\n" +
        "    vec4 accA = vec4(0.0); vec4 accB = vec4(0.0);\n" +
        "    for (int i = 0; i < 5; i++) {\n" +
        "      float t = float(i) * 0.25;\n" +
        "      vec2 off = dir * strength * t;\n" +
        "      accA += getA(zoomUv(vTex - off, 1.0 + 0.35 * p));\n" +
        "      accB += getB(zoomUv(vTex + off, 1.35 - 0.35 * p));\n" +
        "    }\n" +
        "    col = mix(accA * 0.2, accB * 0.2, p);\n" +
        "  } else if (uMode == 18) {\n" +
        "    // film-burn: warm amber diagonal light-leak bloom sweep\n" +
        "    float diag = (vTex.x * 0.72 + vTex.y * 0.28);\n" +
        "    float wave = exp(-pow((diag - p) * 3.6, 2.0)) * sin(p * 3.14159);\n" +
        "    vec3 burn = vec3(1.0, 0.52, 0.14) * wave * 1.15;\n" +
        "    col = mix(getA(vTex), getB(vTex), smoothstep(0.18, 0.82, p)) + vec4(burn, 0.0);\n" +
        "  } else if (uMode == 19) {\n" +
        "    // rgb-split: smooth chromatic aberration wave + micro zoom bounce\n" +
        "    float ch = sin(p * 3.14159) * 0.024;\n" +
        "    float sc = 1.0 + sin(p * 3.14159) * 0.08;\n" +
        "    vec2 u = zoomUv(vTex, sc);\n" +
        "    vec2 shift = vec2(ch, ch * 0.22 * sin(vTex.y * 12.0 + p * 6.283));\n" +
        "    vec4 cA = vec4(getA(u + shift).r, getA(u).g, getA(u - shift).b, 1.0);\n" +
        "    vec4 cB = vec4(getB(u - shift).r, getB(u).g, getB(u + shift).b, 1.0);\n" +
        "    col = mix(cA, cB, p);\n" +
        "  } else if (uMode == 20) {\n" +
        "    // luma-dissolve: smooth luminance-threshold ink melt\n" +
        "    vec4 cA = getA(vTex); vec4 cB = getB(vTex);\n" +
        "    float lum = dot(cA.rgb, vec3(0.299, 0.587, 0.114));\n" +
        "    float mask = smoothstep(p * 1.25 - 0.25, p * 1.25, 1.0 - lum);\n" +
        "    col = mix(cA, cB, clamp(mask, 0.0, 1.0));\n" +
        "  } else if (uMode == 21) {\n" +
        "    // whip-up: 5-tap vertical motion-blurred whip tilt (great for 9:16)\n" +
        "    float b = sin(p * 3.14159) * 0.022;\n" +
        "    vec4 acc = vec4(0.0);\n" +
        "    for (int i = -2; i <= 2; i++) {\n" +
        "      float oy = float(i) * b;\n" +
        "      vec2 uv = vTex + vec2(0.0, oy);\n" +
        "      acc += (uv.y + p < 1.0) ? getA(uv + vec2(0.0, p)) : getB(uv - vec2(0.0, 1.0 - p));\n" +
        "    }\n" +
        "    col = acc * 0.2;\n" +
        "  } else if (uMode == 22) {\n" +
        "    // cube-flip: horizontal perspective 3D flip with depth shading\n" +
        "    float s = smoothstep(0.0, 1.0, p);\n" +
        "    float ang = s * 3.14159;\n" +
        "    float cs = cos(ang);\n" +
        "    float scaleX = max(0.001, abs(cs));\n" +
        "    float ux = (vTex.x - 0.5) / scaleX + 0.5;\n" +
        "    float persp = 1.0 + (1.0 - scaleX) * 0.14 * (vTex.x - 0.5);\n" +
        "    vec2 fuv = vec2(ux, (vTex.y - 0.5) * persp + 0.5);\n" +
        "    if (ux < 0.0 || ux > 1.0 || fuv.y < 0.0 || fuv.y > 1.0) {\n" +
        "      col = vec4(0.0, 0.0, 0.0, 1.0);\n" +
        "    } else {\n" +
        "      float shade = 0.55 + 0.45 * scaleX;\n" +
        "      col = (s < 0.5 ? getA(fuv) : getB(vec2(1.0 - fuv.x, fuv.y))) * vec4(vec3(shade), 1.0);\n" +
        "    }\n" +
        "  } else {\n" +
        "    col = mix(getA(vTex), getB(vTex), p);\n" +
        "  }\n" +
        "  gl_FragColor = vec4(clamp(col.rgb, 0.0, 1.0), 1.0);\n" +
        "}";

    private static final String VS_IMG =
        "attribute vec2 aPos;\n" +
        "attribute vec2 aTex;\n" +
        "uniform vec4 uRect;\n" +
        "uniform vec4 uCrop;\n" +
        "uniform float uFlipH;\n" +
        "uniform float uRotRad;\n" +
        "varying vec2 vTex;\n" +
        "varying vec2 vLocal;\n" +
        "void main() {\n" +
        "  vec2 pos = vec2(mix(uRect.x, uRect.z, (aPos.x + 1.0) * 0.5), mix(uRect.y, uRect.w, (aPos.y + 1.0) * 0.5));\n" +
        "  gl_Position = vec4(pos, 0.0, 1.0);\n" +
        "  vLocal = aTex;\n" +
        "  vec2 t = aTex - 0.5;\n" +
        "  if (uFlipH > 0.5) t.x = -t.x;\n" +
        "  if (abs(uRotRad) > 0.01) {\n" +
        "    float cs = cos(uRotRad); float sn = sin(uRotRad);\n" +
        "    t = vec2(t.x * cs - t.y * sn, t.x * sn + t.y * cs);\n" +
        "  }\n" +
        "  vec2 cTex = uCrop.xy + (t + 0.5) * uCrop.zw;\n" +
        "  vTex = vec2(cTex.x, 1.0 - cTex.y);\n" +
        "}";

    private static final String FS_IMG = FS_OES
        .replace("#extension GL_OES_EGL_image_external : require\n", "")
        .replace("samplerExternalOES", "sampler2D");

    static class ClipSeg {
        double start, end, speed, volume = 1.0, scale, opacity, bright, contrast, sat, warm, gray;
        String layout, mask, pipBorderColor, transition;
        double xPct, yPct, splitInnerX = -1, splitInnerY = -1, splitInnerZoom = 1.0, pipX, pipY, pipBoxScale, pipInnerZoom, pipInnerX, pipInnerY, pipBorderWidth;
        double cropT, cropB, cropL, cropR, rotate;
        boolean flipH, manualPos, manualPip, isCircle;
        boolean isGap = false;
        double gapDur = 0.0;
        boolean holdFrame = false;
        long manualPipAt;
    }

    static class CamSeg {
        double start, end, intensity;
        String effect;
    }

    static class OverlaySeg {
        double start, end;
        String path;
        double midSrcT = -1.0;
        String arLayout;
        double arDx = 0, arDy = 0, arZoom = 1.0, pipAlpha = 1.0;
        boolean arTrans = false;
        ClipSeg pipClip;
    }

    static class BrollVidSeg {
        double start, end, speed, inPoint, opacity = 1.0;
        String path, layout, transition = "fade", fit = "cover";
        ClipSeg clip;
    }

    static class BrollImgSeg {
        double start, end, opacity = 1.0;
        String path, layout, transition = "fade", motion = "zoom-in";
        ClipSeg clip;
    }

    static class VideoDecoderHelper {
        MediaExtractor extractor;
        MediaCodec codec;
        SurfaceTexture st;
        Surface surf;
        int texId;
        int vidW = 720, vidH = 1280;
        boolean inputDone = false, outputDone = false;
        long lastPtsUs = -1;
        final Object sync = new Object();
        boolean avail = false;
        int staleFrameCount = 0;
        int dupFrameCount = 0;
        int skipFrameCount = 0;
        int srcFps = 0;
        android.os.HandlerThread frameThread = null;
        android.os.Handler frameHandler = null;
        final float[] stMatrix = new float[16];

        void open(android.content.Context ctx, String path) throws Exception {
            Matrix.setIdentityM(stMatrix, 0);
            int[] t = new int[1];
            GLES20.glGenTextures(1, t, 0);
            texId = t[0];
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texId);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);

            st = new SurfaceTexture(texId);
            frameThread = new android.os.HandlerThread("GpuFrameAvail");
            frameThread.start();
            frameHandler = new android.os.Handler(frameThread.getLooper());
            st.setOnFrameAvailableListener(s -> {
                synchronized (sync) { avail = true; sync.notifyAll(); }
            }, frameHandler);
            surf = new Surface(st);

            extractor = new MediaExtractor();
            if (path.startsWith("content://") || path.startsWith("file://")) {
                extractor.setDataSource(ctx, Uri.parse(path), null);
            } else {
                extractor.setDataSource(path);
            }
            int trk = -1;
            MediaFormat fmt = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String m = f.getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("video/")) { trk = i; fmt = f; break; }
            }
            if (trk < 0 || fmt == null) throw new RuntimeException("No video track");
            extractor.selectTrack(trk);

            int rawW = fmt.getInteger(MediaFormat.KEY_WIDTH);
            int rawH = fmt.getInteger(MediaFormat.KEY_HEIGHT);
            int rot = fmt.containsKey(MediaFormat.KEY_ROTATION) ? fmt.getInteger(MediaFormat.KEY_ROTATION) : 0;
            if (rot == 90 || rot == 270) { vidW = rawH; vidH = rawW; }
            else { vidW = rawW; vidH = rawH; }
            try {
                if (fmt.containsKey(MediaFormat.KEY_FRAME_RATE)) {
                    srcFps = Math.round(fmt.getFloat(MediaFormat.KEY_FRAME_RATE));
                }
            } catch (Exception e1) {
                try { srcFps = fmt.getInteger(MediaFormat.KEY_FRAME_RATE); } catch (Exception ignored) {}
            }

            codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME));
            codec.configure(fmt, surf, null, 0);
            codec.start();
        }

        java.util.concurrent.atomic.AtomicLong runGuard = null;
        long boundRunId = 0L;
        long frameUs = 33_333L;

        void decodeTo(long targetUs) {
            if (codec == null || extractor == null) return;
            try {
                long _srcStepUs = (srcFps > 0) ? Math.round(1_000_000.0 / srcFps) : frameUs;
                long _halfSrcUs = Math.max(3_000L, _srcStepUs / 2L);
                if (lastPtsUs >= 0 && targetUs <= lastPtsUs + _halfSrcUs && targetUs >= lastPtsUs - _srcStepUs) {
                    dupFrameCount++;
                    return;
                }
                if (lastPtsUs >= 0 && (targetUs < lastPtsUs - 200_000L || targetUs > lastPtsUs + 2_000_000L)) {
                    extractor.seekTo(Math.max(0L, targetUs), MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                    codec.flush();
                    inputDone = false;
                    outputDone = false;
                    lastPtsUs = -1;
                }
                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                int decodedGuard = 0;
                int tryAgainGuard = 0;
                while (!outputDone && (runGuard == null || runGuard.get() == boundRunId) && decodedGuard < 1200 && tryAgainGuard < 240) {
                    if (!inputDone) {
                        int inIdx = codec.dequeueInputBuffer(8000);
                        if (inIdx >= 0) {
                            ByteBuffer b = codec.getInputBuffer(inIdx);
                            int sz = extractor.readSampleData(b, 0);
                            if (sz < 0) {
                                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inputDone = true;
                            } else {
                                codec.queueInputBuffer(inIdx, 0, sz, extractor.getSampleTime(), 0);
                                extractor.advance();
                            }
                        }
                    }
                    int outIdx = codec.dequeueOutputBuffer(info, 10000);
                    if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) {
                        tryAgainGuard++;
                        continue;
                    }
                    if (outIdx >= 0) {
                        tryAgainGuard = 0;
                        decodedGuard++;
                        if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
                        boolean render = info.size > 0 && (info.presentationTimeUs >= targetUs - _halfSrcUs || (outputDone && lastPtsUs < 0));
                        if (render) {
                            synchronized (sync) { avail = false; }
                            codec.releaseOutputBuffer(outIdx, true);
                            boolean gotFrame = false;
                            synchronized (sync) {
                                long dl = System.currentTimeMillis() + 600;
                                while (!avail && System.currentTimeMillis() < dl) {
                                    try { sync.wait(8); } catch (InterruptedException ignored) { break; }
                                }
                                if (!avail) {
                                    long dl2 = System.currentTimeMillis() + 400;
                                    while (!avail && System.currentTimeMillis() < dl2) {
                                        try { sync.wait(8); } catch (InterruptedException ignored) { break; }
                                    }
                                }
                                gotFrame = avail;
                            }
                            if (gotFrame) {
                                st.updateTexImage();
                                st.getTransformMatrix(stMatrix);
                                lastPtsUs = info.presentationTimeUs;
                            } else {
                                staleFrameCount++;
                                android.util.Log.w("GpuExport", "SurfaceTexture frame timeout (#" + staleFrameCount + ") at pts=" + info.presentationTimeUs);
                            }
                            break;
                        } else {
                            codec.releaseOutputBuffer(outIdx, false);
                            skipFrameCount++;
                            lastPtsUs = info.presentationTimeUs;
                        }
                    }
                }
                if (!outputDone && decodedGuard >= 1200) {
                    android.util.Log.w("GpuExport", "decodeTo hit GOP guard at targetUs=" + targetUs + " lastPtsUs=" + lastPtsUs);
                }
            } catch (Exception decEx) {
                android.util.Log.e("GpuExport", "decodeTo error at targetUs=" + targetUs + ": " + decEx.getMessage(), decEx);
            }
        }

        void release() {
            if (codec != null) { try { codec.stop(); codec.release(); } catch (Exception ignored) {} codec = null; }
            if (extractor != null) { try { extractor.release(); } catch (Exception ignored) {} extractor = null; }
            if (surf != null) { try { surf.release(); } catch (Exception ignored) {} surf = null; }
            if (st != null) { try { st.release(); } catch (Exception ignored) {} st = null; }
            if (frameThread != null) { try { frameThread.quitSafely(); } catch (Exception ignored) {} frameThread = null; frameHandler = null; }
            if (texId != 0) { try { GLES20.glDeleteTextures(1, new int[]{texId}, 0); } catch (Exception ignored) {} texId = 0; }
        }
    }

    @PluginMethod
    public void applyOtaUpdate(PluginCall call) {
        File otaDir = new File(getContext().getFilesDir(), "ota_www");
        if (new File(otaDir, "index.html").exists()) {
            getActivity().runOnUiThread(() -> {
                getBridge().setServerBasePath(otaDir.getAbsolutePath());
                call.resolve();
            });
        } else {
            call.reject("OTA file missing");
        }
    }

    private void emitExportStage(String stageName, int pct, int frame, int total) {
        try {
            JSObject prog = new JSObject();
            prog.put("stage", stageName);
            prog.put("pct", Math.max(0, Math.min(99, pct)));
            prog.put("frame", frame);
            prog.put("total", total);
            notifyListeners("exportProgress", prog);
        } catch (Exception ignored) {}
    }

    private boolean hasMediaPermission(String kind) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 33) {
            if ("audio".equals(kind)) {
                return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED;
            }
            if ("image".equals(kind)) {
                return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
            }
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_MEDIA_VIDEO) == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void listDeviceMedia(PluginCall call) {
        final String kind = call.getString("kind", "video").toLowerCase();
        final int limit = Math.max(10, Math.min(500, call.getInt("limit", 180)));
        if (!hasMediaPermission(kind)) {
            JSObject out = new JSObject();
            out.put("needsPermission", true);
            out.put("items", new JSArray());
            call.resolve(out);
            return;
        }
        executor.execute(() -> {
            JSArray items = new JSArray();
            Cursor c = null;
            try {
                ContentResolver cr = getContext().getContentResolver();
                Uri colUri;
                String[] proj;
                String sortOrder = MediaStore.MediaColumns.DATE_ADDED + " DESC";
                if ("audio".equals(kind)) {
                    colUri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    proj = new String[]{
                        MediaStore.Audio.Media._ID,
                        MediaStore.Audio.Media.DISPLAY_NAME,
                        MediaStore.Audio.Media.SIZE,
                        MediaStore.Audio.Media.MIME_TYPE,
                        MediaStore.Audio.Media.DURATION,
                        MediaStore.Audio.Media.DATE_ADDED
                    };
                } else if ("image".equals(kind)) {
                    colUri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    proj = new String[]{
                        MediaStore.Images.Media._ID,
                        MediaStore.Images.Media.DISPLAY_NAME,
                        MediaStore.Images.Media.SIZE,
                        MediaStore.Images.Media.MIME_TYPE,
                        MediaStore.Images.Media.DATE_ADDED
                    };
                } else {
                    colUri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                    proj = new String[]{
                        MediaStore.Video.Media._ID,
                        MediaStore.Video.Media.DISPLAY_NAME,
                        MediaStore.Video.Media.SIZE,
                        MediaStore.Video.Media.MIME_TYPE,
                        MediaStore.Video.Media.DURATION,
                        MediaStore.Video.Media.WIDTH,
                        MediaStore.Video.Media.HEIGHT,
                        MediaStore.Video.Media.DATE_ADDED
                    };
                }
                c = cr.query(colUri, proj, null, null, sortOrder);
                int count = 0;
                if (c != null) {
                    int idIdx = c.getColumnIndex(MediaStore.MediaColumns._ID);
                    int nameIdx = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
                    int sizeIdx = c.getColumnIndex(MediaStore.MediaColumns.SIZE);
                    int mimeIdx = c.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
                    int dateIdx = c.getColumnIndex(MediaStore.MediaColumns.DATE_ADDED);
                    int durIdx = c.getColumnIndex("duration");
                    int wIdx = c.getColumnIndex("width");
                    int hIdx = c.getColumnIndex("height");
                    while (c.moveToNext() && count < limit) {
                        if (idIdx < 0) continue;
                        long id = c.getLong(idIdx);
                        long sz = (sizeIdx >= 0 && !c.isNull(sizeIdx)) ? c.getLong(sizeIdx) : 0L;
                        if (sz <= 0L) continue;
                        Uri itemUri = ContentUris.withAppendedId(colUri, id);
                        JSObject obj = new JSObject();
                        obj.put("id", String.valueOf(id));
                        obj.put("kind", kind);
                        obj.put("uri", itemUri.toString());
                        obj.put("name", (nameIdx >= 0 && !c.isNull(nameIdx)) ? c.getString(nameIdx) : (kind + "_" + id));
                        obj.put("size", sz);
                        obj.put("mimeType", (mimeIdx >= 0 && !c.isNull(mimeIdx)) ? c.getString(mimeIdx) : (kind + "/*"));
                        obj.put("dateAdded", (dateIdx >= 0 && !c.isNull(dateIdx)) ? c.getLong(dateIdx) : 0L);
                        obj.put("durationMs", (durIdx >= 0 && !c.isNull(durIdx)) ? c.getLong(durIdx) : 0L);
                        if (wIdx >= 0 && !c.isNull(wIdx)) obj.put("width", c.getInt(wIdx));
                        if (hIdx >= 0 && !c.isNull(hIdx)) obj.put("height", c.getInt(hIdx));
                        items.put(obj);
                        count++;
                    }
                }
                JSObject ret = new JSObject();
                ret.put("needsPermission", false);
                ret.put("items", items);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("listDeviceMedia failed: " + e.getMessage());
            } finally {
                if (c != null) { try { c.close(); } catch (Exception ignored) {} }
            }
        });
    }

    @PluginMethod
    public void getMediaThumbnail(PluginCall call) {
        final String uriStr = call.getString("uri", "");
        if (uriStr == null || uriStr.isEmpty()) {
            JSObject out = new JSObject(); out.put("dataUrl", ""); call.resolve(out); return;
        }
        executor.execute(() -> {
            Bitmap bmp = null;
            try {
                Uri uri = Uri.parse(uriStr);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    bmp = getContext().getContentResolver().loadThumbnail(uri, new Size(240, 240), null);
                }
                if (bmp == null) {
                    long id = ContentUris.parseId(uri);
                    if (uriStr.contains("/video/")) {
                        bmp = MediaStore.Video.Thumbnails.getThumbnail(getContext().getContentResolver(), id, MediaStore.Video.Thumbnails.MINI_KIND, null);
                    } else if (uriStr.contains("/images/")) {
                        bmp = MediaStore.Images.Thumbnails.getThumbnail(getContext().getContentResolver(), id, MediaStore.Images.Thumbnails.MINI_KIND, null);
                    }
                }
                String dataUrl = "";
                if (bmp != null) {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.JPEG, 72, bos);
                    dataUrl = "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
                }
                JSObject out = new JSObject();
                out.put("dataUrl", dataUrl);
                call.resolve(out);
            } catch (Exception e) {
                JSObject out = new JSObject(); out.put("dataUrl", ""); call.resolve(out);
            } finally {
                if (bmp != null && !bmp.isRecycled()) bmp.recycle();
            }
        });
    }

    @PluginMethod
    public void pickMedia(PluginCall call) {
        String mimeType = call.getString("type", "video/*");
        if (mimeType == null || mimeType.trim().isEmpty()) mimeType = "video/*";
        // Always use ACTION_OPEN_DOCUMENT so Android grants PERSISTABLE read permission
        // across app restarts/reloads/reboots (ACTION_PICK only grants temporary session URIs).
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "onMediaPicked");
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                fallback.addCategory(Intent.CATEGORY_OPENABLE);
                fallback.setType(mimeType);
                fallback.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                startActivityForResult(call, fallback, "onMediaPicked");
            } catch (Exception e2) {
                call.reject("Could not open native picker: " + e2.getMessage());
            }
        }
    }

    @ActivityCallback
    private void onMediaPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject out = new JSObject();
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            JSObject out = new JSObject();
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        try {
            int takeFlags = result.getData().getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if ((takeFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) {
                takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION;
            }
            getContext().getContentResolver().takePersistableUriPermission(uri, takeFlags);
        } catch (Exception ignored) {
            // Some document providers grant temporary read access only; still valid for current session
        }
        String displayName = uri.getLastPathSegment();
        long fileSize = -1L;
        String mime = null;
        try {
            ContentResolver cr = getContext().getContentResolver();
            mime = cr.getType(uri);
            Cursor c = cr.query(uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null);
            if (c != null) {
                try {
                    if (c.moveToFirst()) {
                        int nIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        int sIdx = c.getColumnIndex(OpenableColumns.SIZE);
                        if (nIdx >= 0 && !c.isNull(nIdx)) displayName = c.getString(nIdx);
                        if (sIdx >= 0 && !c.isNull(sIdx)) fileSize = c.getLong(sIdx);
                    }
                } finally {
                    c.close();
                }
            }
        } catch (Exception ignored) {}
        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("uri", uri.toString());
        ret.put("name", displayName != null ? displayName : "Video.mp4");
        ret.put("size", fileSize);
        ret.put("mimeType", mime != null ? mime : "video/mp4");
        call.resolve(ret);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        activeRunId.incrementAndGet();
        cancelled = true;
        call.resolve();
    }

    private void stopLiveOvServer() {
        liveOvServerStop = true;
        ServerSocket srv = liveOvServer;
        liveOvServer = null;
        liveOvPort = 0;
        if (srv != null) {
            try { srv.close(); } catch (Exception ignored) {}
        }
        synchronized (liveOvSync) {
            liveOvReadyReq = -1L;
            liveOvReadyStatus = "err";
            liveOvBuf = null;
            liveOvW = 0;
            liveOvH = 0;
            liveOvSync.notifyAll();
        }
    }

    private static String extractQueryParam(String query, String key) {
        if (query == null || query.isEmpty()) return "";
        String[] parts = query.split("&");
        String prefix = key + "=";
        for (String p : parts) {
            if (p.startsWith(prefix)) return p.substring(prefix.length());
        }
        return "";
    }

    private void handleLiveOvClient(Socket sock, int expectedBytes) {
        try {
            sock.setSoTimeout(3000);
            InputStream in = sock.getInputStream();
            OutputStream out = sock.getOutputStream();

            ByteArrayOutputStream hdrBuf = new ByteArrayOutputStream(512);
            int prev3 = 0, prev2 = 0, prev1 = 0, b;
            while ((b = in.read()) != -1) {
                hdrBuf.write(b);
                if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && b == '\n') break;
                if (hdrBuf.size() > 16384) break;
                prev3 = prev2; prev2 = prev1; prev1 = b;
            }
            String hdrText = new String(hdrBuf.toByteArray(), StandardCharsets.US_ASCII);
            if (hdrText.isEmpty()) return;
            String[] lines = hdrText.split("\r\n");
            String reqLine = lines[0];
            String[] reqParts = reqLine.split(" ");
            String method = reqParts.length > 0 ? reqParts[0].toUpperCase() : "";
            String target = reqParts.length > 1 ? reqParts[1] : "/";
            String path = target;
            String query = "";
            int qIdx = target.indexOf('?');
            if (qIdx >= 0) {
                path = target.substring(0, qIdx);
                query = target.substring(qIdx + 1);
            }

            int contentLen = 0;
            for (int i = 1; i < lines.length; i++) {
                String ln = lines[i];
                int cIdx = ln.indexOf(':');
                if (cIdx > 0 && ln.substring(0, cIdx).trim().equalsIgnoreCase("content-length")) {
                    try { contentLen = Integer.parseInt(ln.substring(cIdx + 1).trim()); } catch (Exception ignored) {}
                }
            }

            String cors = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n";
            if ("OPTIONS".equals(method)) {
                byte[] resp = ("HTTP/1.1 204 No Content\r\n" + cors + "Content-Length: 0\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
                out.write(resp); out.flush();
                return;
            }
            if ("GET".equals(method) && "/ping".equals(path)) {
                byte[] resp = ("HTTP/1.1 200 OK\r\n" + cors + "Content-Type: text/plain\r\nContent-Length: 2\r\n\r\nok").getBytes(StandardCharsets.US_ASCII);
                out.write(resp); out.flush();
                return;
            }
            if ("POST".equals(method) && "/ov".equals(path)) {
                long reqId = -1L;
                try { reqId = Long.parseLong(extractQueryParam(query, "req")); } catch (Exception ignored) {}
                String st = extractQueryParam(query, "st");
                if ("raw".equals(st)) {
                    boolean ok = false;
                    if (contentLen == expectedBytes && expectedBytes > 0) {
                        synchronized (liveOvSync) {
                            if (liveOvBuf != null && liveOvBuf.capacity() >= expectedBytes) {
                                liveOvBuf.clear();
                                byte[] chunk = new byte[65536];
                                int rem = expectedBytes;
                                while (rem > 0) {
                                    int r = in.read(chunk, 0, Math.min(chunk.length, rem));
                                    if (r <= 0) break;
                                    liveOvBuf.put(chunk, 0, r);
                                    rem -= r;
                                }
                                if (rem == 0) {
                                    liveOvBuf.flip();
                                    ok = true;
                                }
                            }
                        }
                    }
                    synchronized (liveOvSync) {
                        liveOvReadyReq = reqId;
                        liveOvReadyStatus = ok ? "raw" : "err";
                        liveOvSync.notifyAll();
                    }
                } else {
                    if (contentLen > 0) {
                        byte[] drain = new byte[Math.min(contentLen, 4096)];
                        int rem = contentLen;
                        while (rem > 0) {
                            int r = in.read(drain, 0, Math.min(drain.length, rem));
                            if (r <= 0) break;
                            rem -= r;
                        }
                    }
                    synchronized (liveOvSync) {
                        liveOvReadyReq = reqId;
                        liveOvReadyStatus = ("same".equals(st) || "empty".equals(st)) ? st : "empty";
                        liveOvSync.notifyAll();
                    }
                }
                byte[] resp = ("HTTP/1.1 200 OK\r\n" + cors + "Content-Type: text/plain\r\nContent-Length: 2\r\n\r\nok").getBytes(StandardCharsets.US_ASCII);
                out.write(resp); out.flush();
                return;
            }
            byte[] resp = ("HTTP/1.1 404 Not Found\r\n" + cors + "Content-Length: 0\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
            out.write(resp); out.flush();
        } catch (Exception ignored) {
        } finally {
            try { sock.close(); } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void openOverlayStream(PluginCall call) {
        stopLiveOvServer();
        final int reqW = Math.max(16, call.getInt("width", 720) & ~15);
        final int reqH = Math.max(16, call.getInt("height", 1280) & ~15);
        final int expectedBytes = reqW * reqH * 4;
        try {
            final ServerSocket srv = new ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"));
            synchronized (liveOvSync) {
                liveOvBuf = ByteBuffer.allocateDirect(expectedBytes);
                liveOvW = reqW;
                liveOvH = reqH;
                liveOvReadyReq = -1L;
                liveOvReadyStatus = "";
            }
            liveOvServerStop = false;
            liveOvServer = srv;
            liveOvPort = srv.getLocalPort();
            Thread th = new Thread(() -> {
                while (!liveOvServerStop && !srv.isClosed()) {
                    try {
                        Socket s = srv.accept();
                        handleLiveOvClient(s, expectedBytes);
                    } catch (Exception e) {
                        if (liveOvServerStop || srv.isClosed()) break;
                    }
                }
            }, "GpuLiveOvHttp");
            th.setDaemon(true);
            th.start();
            JSObject ret = new JSObject();
            ret.put("port", liveOvPort);
            call.resolve(ret);
        } catch (Exception e) {
            stopLiveOvServer();
            JSObject ret = new JSObject();
            ret.put("port", 0);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void exportVideo(PluginCall call) {
        final long myRunId = activeRunId.incrementAndGet();
        cancelled = false;
        String arollPath = call.getString("arollPath");
        String audioWavPath = call.getString("audioWavPath");
        String outPath = call.getString("outPath");
        final String[] stage = {"init"};
        int w = Math.max(16, call.getInt("width", 720) & ~15);
        int h = Math.max(16, call.getInt("height", 1280) & ~15);
        int fps = call.getInt("fps", 24);
        int bitrate = call.getInt("bitrate", 8000000);
        double outDur = call.getDouble("outDuration", 1.0);
        String clipsJson = call.getString("clipsJson", "[]");
        String overlaysJson = call.getString("overlaysJson", "[]");
        String brollVidsJson = call.getString("brollVidsJson", "[]");
        String brollImgsJson = call.getString("brollImgsJson", "[]");
        String camJson = call.getString("camJson", "[]");
        boolean topProgBar = call.getBoolean("topProgBar", false);
        final String mattePath = call.getString("mattePath", "");
        final String studioBgMode = call.getString("bgMode", "off");
        final String studioBgColor = call.getString("bgColor", "#141824");
        final String studioBgColor2 = call.getString("bgColor2", "#2a2040");
        final String studioBgImgPath = call.getString("bgImgPath", "");
        final String wallRgbJson = call.getString("wallRgbJson", "[0.9,0.9,0.9]");
        final boolean matteActive = (mattePath != null && !mattePath.trim().isEmpty() && !"off".equalsIgnoreCase(studioBgMode) && new File(mattePath.trim()).exists());
        final boolean liveOvActive = call.getBoolean("liveOvActive", false) && liveOvPort > 0 && liveOvBuf != null && liveOvW == w && liveOvH == h;
        boolean mixArollAudio = call.getBoolean("mixArollAudio", false);
        double voiceVol = call.getDouble("voiceVol", 1.0);
        final boolean autoDuckEnabled = call.getBoolean("autoDuck", false);
        final double autoDuckDb = Math.max(0.0, Math.min(24.0, call.getDouble("duckDb", 12.0)));
        final String musicEffectsJson = call.getString("musicEffectsJson", "[]");
        final List<double[]> mfxRanges = new java.util.ArrayList<>();
        final List<Integer> mfxKinds = new java.util.ArrayList<>(); // 1=silence, 2=duck, 3=muffle
        try {
            org.json.JSONArray mArr = new org.json.JSONArray(musicEffectsJson);
            for (int mi = 0; mi < mArr.length(); mi++) {
                org.json.JSONObject mo = mArr.optJSONObject(mi);
                if (mo == null) continue;
                double ms = mo.has("start") ? mo.optDouble("start", 0) : mo.optDouble("time", 0);
                double md = mo.optDouble("duration", 1.2);
                double me = mo.has("end") ? mo.optDouble("end", ms + md) : (ms + md);
                String mk = (mo.optString("type", "") + " " + mo.optString("effect", "") + " " + mo.optString("kind", "")).toLowerCase();
                int code = (mk.contains("silence") || mk.contains("drop")) ? 1 : (mk.contains("duck") ? 2 : ((mk.contains("muffle") || mk.contains("lowpass") || mk.contains("underwater")) ? 3 : 0));
                if (code > 0 && me > ms) { mfxRanges.add(new double[]{ms, me}); mfxKinds.add(code); }
            }
        } catch (Exception ignored) {}

        if (arollPath == null || outPath == null) {
            call.reject("Missing arollPath or outPath");
            return;
        }

        executor.submit(() -> {
            MediaCodec vEnc = null, aEnc = null;
            MediaMuxer muxer = null;
            EGLDisplay eglDisplay = EGL14.EGL_NO_DISPLAY;
            EGLContext eglContext = EGL14.EGL_NO_CONTEXT;
            EGLSurface eglSurface = EGL14.EGL_NO_SURFACE;
            VideoDecoderHelper arDec = new VideoDecoderHelper();
            VideoDecoderHelper brDec = null;
            VideoDecoderHelper matteDec = null;
            int studioBgImgTex = 0;
            String activeBrPath = "";
            int ovTexId = 0;
            int brImgTexId = 0, brImgW = 1, brImgH = 1;
            String loadedBrImgPath = "";
            File arPcmTmp = null;
            File aacTmpFile = null;
            java.io.DataOutputStream aacDos = null;
            java.io.DataInputStream aacDis = null;
            int[] fboIds = new int[2];
        int[] freezeFboArr = new int[1];
        int[] arBlendFbo = new int[2];
        boolean rifeEnabled = false;
        int rifeConsecFails = 0;
        String activeEngine = (fps > 32) ? "GLSL-OF" : "DIRECT-30";
        int[] rifeTexArr = new int[1];
        java.nio.ByteBuffer[] rifeFrameBufs = new java.nio.ByteBuffer[2];
        java.nio.ByteBuffer rifeOutBuf = null;
        int[] arBlendTex = new int[2];
        int[] freezeTexArr = new int[1];
        boolean hasFreezeFrame = false;
            int[] fboTexIds = new int[2];

            try {
                List<ClipSeg> clips = parseClips(clipsJson);
                List<OverlaySeg> overlays = parseOverlays(overlaysJson);
                List<BrollVidSeg> brollVids = parseBrollVids(brollVidsJson);
                List<BrollImgSeg> brollImgs = parseBrollImgs(brollImgsJson);
                List<CamSeg> camCues = parseCams(camJson);

                File outFile = new File(outPath);
                if (outFile.getParentFile() != null) outFile.getParentFile().mkdirs();

                boolean hasWavAudio = audioWavPath != null && new File(audioWavPath).exists();
                muxer = new MediaMuxer(outPath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);

                // Configure Hardware Video Encoder
                MediaFormat vFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h);
                vFmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                vFmt.setInteger(MediaFormat.KEY_BIT_RATE, bitrate);
                vFmt.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
                vFmt.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
                if (android.os.Build.VERSION.SDK_INT >= 24) {
                    try {
                        vFmt.setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709);
                        vFmt.setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO);
                        vFmt.setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_FULL);
                    } catch (Exception ignored) {}
                }
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    try { vFmt.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0); } catch (Exception ignored) {}
                }
                stage[0] = "video-encoder-init";
                vEnc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
                vEnc.configure(vFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                Surface encSurface = vEnc.createInputSurface();
                vEnc.start();

                // Setup EGL on Encoder Surface
                stage[0] = "egl-init";
                eglDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
                int[] ver = new int[2];
                EGL14.eglInitialize(eglDisplay, ver, 0, ver, 1);
                int[] cfgAttr = {
                    EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
                    EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                    0x3142, 1, // EGL_RECORDABLE_ANDROID
                    EGL14.EGL_NONE
                };
                EGLConfig[] cfgs = new EGLConfig[1];
                int[] num = new int[1];
                EGL14.eglChooseConfig(eglDisplay, cfgAttr, 0, cfgs, 0, 1, num, 0);
                if (num[0] == 0 || cfgs[0] == null) {
                    int[] fallbackAttr = {
                        EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8,
                        EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                        EGL14.EGL_NONE
                    };
                    EGL14.eglChooseConfig(eglDisplay, fallbackAttr, 0, cfgs, 0, 1, num, 0);
                }
                if (num[0] == 0 || cfgs[0] == null) throw new RuntimeException("No matching EGLConfig");
                eglContext = EGL14.eglCreateContext(eglDisplay, cfgs[0], EGL14.EGL_NO_CONTEXT, new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
                eglSurface = EGL14.eglCreateWindowSurface(eglDisplay, cfgs[0], encSurface, new int[]{EGL14.EGL_NONE}, 0);
                EGL14.eglMakeCurrent(eglDisplay, eglSurface, eglSurface, eglContext);

                int progOes = buildProgram(VS_OES, FS_OES);
                int progOesMatte = matteActive ? buildProgram(VS_OES, FS_OES_MATTE) : 0;
                int progStudioBg = matteActive ? buildProgram(VS_BLEND, FS_STUDIO_BG) : 0;
                int prog2d = buildProgram(VS_2D, FS_2D);
                int progRaw2d = buildProgram(VS_BLEND, FS_2D);
                int progBlend = buildProgram(VS_BLEND, FS_BLEND);
                int progImg = buildProgram(VS_IMG, FS_IMG);
                int progTrans = buildProgram(VS_TRANS, FS_TRANS);
                int progGlTrans = buildProgram(VS_GL_TRANS, FS_GL_TRANS);
                GLES20.glGenFramebuffers(2, fboIds, 0);
                GLES20.glGenTextures(2, fboTexIds, 0);
                for (int fi = 0; fi < 2; fi++) {
                    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, fboTexIds[fi]);
                    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fboIds[fi]);
                    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, fboTexIds[fi], 0);
                }
                GLES20.glGenFramebuffers(1, freezeFboArr, 0);
                GLES20.glGenTextures(1, freezeTexArr, 0);
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, freezeTexArr[0]);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, freezeFboArr[0]);
                GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, freezeTexArr[0], 0);
                GLES20.glGenFramebuffers(2, arBlendFbo, 0);
                GLES20.glGenTextures(2, arBlendTex, 0);
                for (int bi = 0; bi < 2; bi++) {
                    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, arBlendTex[bi]);
                    GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, arBlendFbo[bi]);
                    GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, arBlendTex[bi], 0);
                }
                for (int bi = 0; bi < 2; bi++) {
                    GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, arBlendFbo[bi]);
                    if (GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER) != GLES20.GL_FRAMEBUFFER_COMPLETE) {
                        arBlendFbo[0] = 0; arBlendFbo[1] = 0;
                        break;
                    }
                }

                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
                int[] brImgTexArr = new int[1];
                GLES20.glGenTextures(1, brImgTexArr, 0);
                brImgTexId = brImgTexArr[0];
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, brImgTexId);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                int[] prevBrImgTexArr = new int[1];
                GLES20.glGenTextures(1, prevBrImgTexArr, 0);
                int prevBrImgTexId = prevBrImgTexArr[0];
                String loadedPrevBrImgPath = "";
                int prevBrImgW = 1, prevBrImgH = 1;
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, prevBrImgTexId);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);

                int[] ovTexArr = new int[1];
                GLES20.glGenTextures(1, ovTexArr, 0);
                ovTexId = ovTexArr[0];
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, ovTexId);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);

                stage[0] = "aroll-open";
                emitExportStage("aroll-open", 0, 0, 0);
                arDec.open(getContext(), arollPath);
                if (matteActive && progOesMatte != 0 && progStudioBg != 0) {
                    try {
                        matteDec = new VideoDecoderHelper();
                        matteDec.open(getContext(), mattePath.trim());
                        activeMatteArDec = arDec;
                        activeMatteDec = matteDec;
                        activeProgOes = progOes;
                        activeProgOesMatte = progOesMatte;
                        activeProgStudioBg = progStudioBg;
                        activeBgRgb1 = parseHexRgb(studioBgColor);
                        activeBgRgb2 = parseHexRgb(studioBgColor2);
                        activeBgModeCode = "image".equalsIgnoreCase(studioBgMode) ? 2 : ("gradient".equalsIgnoreCase(studioBgMode) ? 1 : 0);
                        try {
                            org.json.JSONArray wArr = new org.json.JSONArray(wallRgbJson);
                            if (wArr.length() >= 3) {
                                activeWallRgb = new float[]{(float) wArr.optDouble(0, 0.9), (float) wArr.optDouble(1, 0.9), (float) wArr.optDouble(2, 0.9)};
                            }
                        } catch (Exception ignored) {}
                        if (activeBgModeCode == 2 && studioBgImgPath != null && !studioBgImgPath.trim().isEmpty()) {
                            File bgF = new File(studioBgImgPath.trim());
                            if (bgF.exists()) {
                                Bitmap bgBmp = BitmapFactory.decodeFile(bgF.getAbsolutePath());
                                if (bgBmp != null) {
                                    int[] texArr = new int[1];
                                    GLES20.glGenTextures(1, texArr, 0);
                                    studioBgImgTex = texArr[0];
                                    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, studioBgImgTex);
                                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                                    GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                                    android.opengl.GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bgBmp, 0);
                                    activeBgImgTex = studioBgImgTex;
                                    activeBgImgW = bgBmp.getWidth();
                                    activeBgImgH = bgBmp.getHeight();
                                    bgBmp.recycle();
                                }
                            }
                        }
                        activeMatteOn = true;
                    } catch (Exception mEx) {
                        android.util.Log.w("GpuExportPlugin", "Studio BG matte open failed, falling back to original A-Roll: " + mEx.getMessage());
                        activeMatteOn = false;
                        if (matteDec != null) { try { matteDec.release(); } catch (Exception ignored) {} matteDec = null; }
                    }
                }
                boolean needOpticalFlow = (fps > 32 || (arDec.srcFps > 0 && arDec.srcFps < fps - 2));
                if (needOpticalFlow && arBlendFbo[0] != 0 && arBlendFbo[1] != 0) {
                    activeEngine = "GLSL-OF";
                    try {
                        if (RifeEngine.ensureInitialized(getContext(), true)) {
                            int rgbaBytes = Math.max(4, w * h * 4);
                            rifeFrameBufs[0] = java.nio.ByteBuffer.allocateDirect(rgbaBytes);
                            rifeFrameBufs[1] = java.nio.ByteBuffer.allocateDirect(rgbaBytes);
                            rifeOutBuf = java.nio.ByteBuffer.allocateDirect(rgbaBytes);
                            GLES20.glGenTextures(1, rifeTexArr, 0);
                            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, rifeTexArr[0]);
                            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
                            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
                            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
                            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
                            GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
                            rifeEnabled = true;
                            activeEngine = RifeEngine.isVulkanActive() ? "RIFE-VK" : "RIFE-CPU";
                            android.util.Log.i("GpuExportPlugin", "RIFE v4.6 active for src=" + arDec.srcFps + "fps -> " + fps + "fps (" + activeEngine + ")");
                        } else {
                            String _rErr = RifeEngine.getLastError();
                            activeEngine = "GLSL-OF(init" + (_rErr.isEmpty() ? "" : ":" + _rErr) + ")";
                        }
                    } catch (Throwable rt) {
                        android.util.Log.w("GpuExportPlugin", "RIFE init fallback to GLSL optical flow: " + rt.getMessage());
                        rifeEnabled = false;
                        activeEngine = "GLSL-OF(ex)";
                    }
                } else {
                    activeEngine = "DIRECT-" + fps;
                }

                int wavSr = 48000;
                if (hasWavAudio) {
                    try (FileInputStream hdrFis = new FileInputStream(audioWavPath)) {
                        byte[] hdr = new byte[44];
                        if (hdrFis.read(hdr) >= 28) {
                            int parsedSr = (hdr[24] & 0xFF) | ((hdr[25] & 0xFF) << 8) | ((hdr[26] & 0xFF) << 16) | ((hdr[27] & 0xFF) << 24);
                            if (parsedSr >= 8000 && parsedSr <= 96000) wavSr = parsedSr;
                        }
                    } catch (Exception ignored) {}
                }
                if (mixArollAudio && voiceVol > 0.001) {
                    stage[0] = "aroll-audio-extract";
                    emitExportStage("aroll-audio-extract", 1, 0, 0);
                    arPcmTmp = extractArollPcm(getContext(), arollPath, clips, voiceVol, wavSr);
                }
                boolean hasArPcm = arPcmTmp != null && arPcmTmp.exists() && arPcmTmp.length() > 0;
                boolean hasAudio = hasWavAudio || hasArPcm;
                // Configure Audio Encoder if WAV or native A-Roll audio exists
                int aTrack = -1, vTrack = -1;
                boolean muxerStarted = false;
                if (hasAudio) {
                    MediaFormat aFmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, wavSr, 2);
                    aFmt.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
                    aFmt.setInteger(MediaFormat.KEY_BIT_RATE, 192000);
                    aFmt.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384);
                    aEnc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
                    aEnc.configure(aFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                    aEnc.start();
                }

                // Wait for encoder format before muxer start if needed
                List<byte[]> pendingVData = new ArrayList<>();
                List<MediaCodec.BufferInfo> pendingVInfo = new ArrayList<>();
                MediaFormat vOutFmt = null;
                MediaFormat aOutFmt = null;

                // Encode Audio first into memory/muxer or interleaved?
                // Interleaving: we can encode all audio buffers first, collect aac packets, then muxer starts as soon as both formats are known!
                aacTmpFile = File.createTempFile("exec_aac_", ".bin", getContext().getCacheDir());
                int aacTotalPkts = 0;
                int aacReadIdx = 0;
                byte[] nextAacBuf = null;
                MediaCodec.BufferInfo nextAacInfo = new MediaCodec.BufferInfo();
                boolean hasNextAac = false;
                byte[] aacScratch = new byte[16384];
                stage[0] = "audio-encode";
                emitExportStage("audio-encode", 2, 0, 0);
                if (hasAudio && aEnc != null) {
                    aacDos = new java.io.DataOutputStream(new java.io.BufferedOutputStream(new java.io.FileOutputStream(aacTmpFile), 32768));
                    FileInputStream wavFis = hasWavAudio ? new FileInputStream(audioWavPath) : null;
                    FileInputStream arFis = hasArPcm ? new FileInputStream(arPcmTmp) : null;
                    try {
                        if (wavFis != null) wavFis.skip(44); // WAV header
                        byte[] wavBuf = new byte[4096];
                        byte[] arBuf = new byte[4096];
                        byte[] mixBuf = new byte[4096];
                        boolean wavDone = (wavFis == null);
                        boolean arDone = (arFis == null);
                        boolean aInDone = false, aOutDone = false;
                        long samplesRead = 0;
                        final double duckFloor = autoDuckEnabled ? Math.pow(10.0, -autoDuckDb / 20.0) : 1.0;
                        final double lpAlpha = 1.0 - Math.exp(-2.0 * Math.PI * 480.0 / wavSr);
                        double duckEnv = 1.0, lpL = 0.0, lpR = 0.0, voicePeakEnv = 0.0;
                        MediaCodec.BufferInfo aInfo = new MediaCodec.BufferInfo();
                        int aTryAgain = 0;
                        while (!aOutDone && !cancelled && activeRunId.get() == myRunId && aTryAgain < 600) {
                            if (!aInDone) {
                                int inIdx = aEnc.dequeueInputBuffer(5000);
                                if (inIdx >= 0) {
                                    ByteBuffer ib = aEnc.getInputBuffer(inIdx);
                                    int chunkMax = Math.min(mixBuf.length, ib.capacity()) & ~3;
                                    int rw = 0, ra = 0;
                                    if (!wavDone) {
                                        rw = wavFis.read(wavBuf, 0, chunkMax);
                                        if (rw <= 0) { rw = 0; wavDone = true; }
                                    }
                                    if (!arDone) {
                                        ra = arFis.read(arBuf, 0, chunkMax);
                                        if (ra <= 0) { ra = 0; arDone = true; }
                                    }
                                    int r = Math.max(rw, ra) & ~3;
                                    if (r <= 0) {
                                        aEnc.queueInputBuffer(inIdx, 0, 0, (samplesRead * 1_000_000L) / wavSr, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                        aInDone = true;
                                    } else {
                                        if (rw > 0 && ra > 0) {
                                            final boolean applyStemDsp = autoDuckEnabled || !mfxRanges.isEmpty();
                                            for (int bi = 0; bi < r; bi += 4) {
                                                int s1L = (bi + 1 < rw) ? (short) ((wavBuf[bi] & 0xFF) | (wavBuf[bi + 1] << 8)) : 0;
                                                int s1R = (bi + 3 < rw) ? (short) ((wavBuf[bi + 2] & 0xFF) | (wavBuf[bi + 3] << 8)) : 0;
                                                int s2L = (bi + 1 < ra) ? (short) ((arBuf[bi] & 0xFF) | (arBuf[bi + 1] << 8)) : 0;
                                                int s2R = (bi + 3 < ra) ? (short) ((arBuf[bi + 2] & 0xFF) | (arBuf[bi + 3] << 8)) : 0;
                                                if (applyStemDsp) {
                                                    double tSec = (double) (samplesRead + (bi / 4)) / wavSr;
                                                    double tgt = 1.0;
                                                    boolean muffle = false;
                                                    if (autoDuckEnabled) {
                                                        double vp = Math.max(Math.abs(s2L), Math.abs(s2R)) / 32768.0;
                                                        voicePeakEnv = (vp > voicePeakEnv) ? (voicePeakEnv + 0.12 * (vp - voicePeakEnv)) : (voicePeakEnv * 0.9992);
                                                        if (voicePeakEnv > 0.035) tgt = Math.min(tgt, duckFloor);
                                                    }
                                                    for (int mi = 0; mi < mfxRanges.size(); mi++) {
                                                        double[] rg = mfxRanges.get(mi);
                                                        if (tSec >= rg[0] && tSec <= rg[1]) {
                                                            int kc = mfxKinds.get(mi);
                                                            if (kc == 1) tgt = 0.0;
                                                            else if (kc == 2) tgt = Math.min(tgt, 0.31);
                                                            else if (kc == 3) { tgt = Math.min(tgt, 0.60); muffle = true; }
                                                        }
                                                    }
                                                    duckEnv += (tgt - duckEnv) * 0.0025;
                                                    double mL = s1L * duckEnv;
                                                    double mR = s1R * duckEnv;
                                                    if (muffle) {
                                                        lpL += lpAlpha * (mL - lpL);
                                                        lpR += lpAlpha * (mR - lpR);
                                                        mL = lpL; mR = lpR;
                                                    } else {
                                                        lpL = mL; lpR = mR;
                                                    }
                                                    s1L = (int) Math.round(mL);
                                                    s1R = (int) Math.round(mR);
                                                }
                                                int sumL = softLimitPcm(s1L + s2L);
                                                int sumR = softLimitPcm(s1R + s2R);
                                                mixBuf[bi] = (byte) (sumL & 0xFF);
                                                mixBuf[bi + 1] = (byte) ((sumL >> 8) & 0xFF);
                                                if (bi + 3 < r) {
                                                    mixBuf[bi + 2] = (byte) (sumR & 0xFF);
                                                    mixBuf[bi + 3] = (byte) ((sumR >> 8) & 0xFF);
                                                }
                                            }
                                        } else if (rw > 0) {
                                            System.arraycopy(wavBuf, 0, mixBuf, 0, r);
                                        } else {
                                            System.arraycopy(arBuf, 0, mixBuf, 0, r);
                                        }
                                        ib.clear();
                                        ib.put(mixBuf, 0, r);
                                        long pts = (samplesRead * 1_000_000L) / wavSr;
                                        samplesRead += r / 4; // 16-bit stereo = 4 bytes/sample
                                        aEnc.queueInputBuffer(inIdx, 0, r, pts, 0);
                                    }
                                }
                            }
                            int outIdx = aEnc.dequeueOutputBuffer(aInfo, 5000);
                            if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                                aOutFmt = aEnc.getOutputFormat();
                                aTryAgain = 0;
                            } else if (outIdx >= 0) {
                                aTryAgain = 0;
                                if ((aInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) aOutDone = true;
                                if ((aInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && aInfo.size > 0) {
                                    ByteBuffer ob = aEnc.getOutputBuffer(outIdx);
                                    if (aInfo.size > aacScratch.length) aacScratch = new byte[aInfo.size];
                                    ob.position(aInfo.offset);
                                    ob.get(aacScratch, 0, aInfo.size);
                                    aacDos.writeInt(aInfo.size);
                                    aacDos.writeLong(aInfo.presentationTimeUs);
                                    aacDos.writeInt(aInfo.flags);
                                    aacDos.write(aacScratch, 0, aInfo.size);
                                    aacTotalPkts++;
                                }
                                aEnc.releaseOutputBuffer(outIdx, false);
                            } else {
                                aTryAgain++;
                            }
                        }
                    } finally {
                        if (wavFis != null) { try { wavFis.close(); } catch (Exception ignored) {} }
                        if (arFis != null) { try { arFis.close(); } catch (Exception ignored) {} }
                        if (aacDos != null) { try { aacDos.flush(); aacDos.close(); } catch (Exception ignored) {} aacDos = null; }
                    }
                    aEnc.stop(); aEnc.release(); aEnc = null;
                    if (aacTotalPkts > 0) {
                        aacDis = new java.io.DataInputStream(new java.io.BufferedInputStream(new java.io.FileInputStream(aacTmpFile), 32768));
                        int nSz = aacDis.readInt();
                        long nPts = aacDis.readLong();
                        int nFlags = aacDis.readInt();
                        if (nextAacBuf == null || nSz > nextAacBuf.length) nextAacBuf = new byte[Math.max(nSz, 4096)];
                        aacDis.readFully(nextAacBuf, 0, nSz);
                        nextAacInfo.set(0, nSz, nPts, nFlags);
                        hasNextAac = true;
                        aacReadIdx = 1;
                    }
                }

                int totalFrames = Math.max(1, (int) Math.ceil(outDur * fps));
                long frameDurNs = 1_000_000_000L / fps;
                String loadedOvPath = "";
                int lastLiveOvIdx = -1;
                boolean liveOvHasTex = false;
                long liveOvReqSeq = 0L;
                MediaCodec.BufferInfo vInfo = new MediaCodec.BufferInfo();
                int aPktIdx = 0;

                FloatBuffer fb = ByteBuffer.allocateDirect(FULL_QUAD.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
                fb.put(FULL_QUAD).position(0);

                boolean hasAnyHoldGap = false;
                for (ClipSeg csCheck : clips) {
                    if (csCheck != null && csCheck.isGap && csCheck.holdFrame) { hasAnyHoldGap = true; break; }
                }
                int ovHintIdx = 0;
                int arCurrSlot = 0;
                long arPrevPtsUs = -1L;
                long arCurrPtsUs = -1L;
                ClipSeg arLastBlendClip = null;
                stage[0] = "gpu-frame-loop";
                emitExportStage("gpu-frame-loop", 3, 0, totalFrames);
                for (int fIdx = 0; fIdx < totalFrames && !cancelled && activeRunId.get() == myRunId; fIdx++) {
                    double outT = fIdx / (double) fps;
                    ClipSeg activeClip = findClipAt(clips, outT);
                    double srcT = mapOutToSrc(clips, outT);
                    float camSc = getCameraScaleAt(camCues, srcT);

                    boolean inGapSeg = (activeClip != null && activeClip.isGap);
                    long arTargetUs = (long) Math.round(srcT * 1_000_000.0);
                    if (activeClip != null && (!inGapSeg || (activeClip.holdFrame && !hasFreezeFrame))) {
                        arDec.runGuard = activeRunId; arDec.boundRunId = myRunId;
                        arDec.frameUs = Math.max(8_000L, Math.round(1_000_000.0 / Math.max(1, fps)));
                        arDec.decodeTo(arTargetUs);
                    if (activeMatteOn && matteDec != null) {
                        matteDec.runGuard = activeRunId; matteDec.boundRunId = myRunId;
                        matteDec.frameUs = arDec.frameUs;
                        matteDec.decodeTo(arTargetUs);
                    }
                        if (needOpticalFlow && !inGapSeg && arDec.lastPtsUs >= 0 && arBlendFbo[0] != 0 && arBlendFbo[1] != 0) {
                            if (activeClip != arLastBlendClip) {
                                arPrevPtsUs = -1L;
                                arCurrPtsUs = -1L;
                                arLastBlendClip = activeClip;
                            }
                            if (arDec.lastPtsUs != arCurrPtsUs) {
                                boolean isCont = (arCurrPtsUs >= 0 && arDec.lastPtsUs > arCurrPtsUs && (arDec.lastPtsUs - arCurrPtsUs) <= 120_000L);
                                if (isCont) {
                                    arPrevPtsUs = arCurrPtsUs;
                                    arCurrSlot = 1 - arCurrSlot;
                                } else {
                                    arPrevPtsUs = -1L;
                                }
                                arCurrPtsUs = arDec.lastPtsUs;
                                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, arBlendFbo[arCurrSlot]);
                                GLES20.glViewport(0, 0, w, h);
                                GLES20.glClearColor(0f, 0f, 0f, 1f);
                                GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                                drawOesQuad(progOes, fb, arDec, applyArPos(new float[]{-1f, -1f, 1f, 1f}, activeClip), activeClip, w, h, 0.5f, getClipCornerPx(activeClip, w, h), 0f, camSc, false, 1f);
                                if (rifeEnabled && rifeFrameBufs[arCurrSlot] != null) {
                                    rifeFrameBufs[arCurrSlot].position(0);
                                    GLES20.glReadPixels(0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, rifeFrameBufs[arCurrSlot]);
                                }
                                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
                            }
                        }
                    }

                    BrollImgSeg activeBrImg = findBrollImgAt(brollImgs, outT);
                    if (activeBrImg != null && !activeBrImg.path.equals(loadedBrImgPath)) {
                        Bitmap ibmp = BitmapFactory.decodeFile(activeBrImg.path);
                        if (ibmp != null) {
                            brImgW = Math.max(1, ibmp.getWidth());
                            brImgH = Math.max(1, ibmp.getHeight());
                            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, brImgTexId);
                            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, ibmp, 0);
                            ibmp.recycle();
                            loadedBrImgPath = activeBrImg.path;
                        }
                    }

                    BrollVidSeg activeBr = findBrollVidAt(brollVids, outT);
                    if (activeBr != null) {
                        if (brDec == null || !activeBr.path.equals(activeBrPath)) {
                            if (brDec != null) brDec.release();
                            brDec = new VideoDecoderHelper();
                            brDec.open(getContext(), activeBr.path);
                            activeBrPath = activeBr.path;
                        }
                        double bt = Math.max(0.0, activeBr.inPoint + (outT - activeBr.start) * activeBr.speed);
                        brDec.runGuard = activeRunId; brDec.boundRunId = myRunId;
                        brDec.frameUs = Math.max(8_000L, Math.round(1_000_000.0 / Math.max(1, fps)));
                        brDec.decodeTo((long) (bt * 1_000_000.0));
                    }

                    int nextOvIdx = findOverlayIdxAt(overlays, outT, ovHintIdx);
                    OverlaySeg activeOv = (nextOvIdx >= 0) ? overlays.get(nextOvIdx) : null;
                    if (nextOvIdx >= 0) ovHintIdx = nextOvIdx;
                    if (activeOv != null && liveOvActive && activeOv.path.isEmpty()) {
                        if (nextOvIdx != lastLiveOvIdx) {
                            long reqId = ++liveOvReqSeq;
                            synchronized (liveOvSync) {
                                liveOvReadyReq = -1L;
                                liveOvReadyStatus = "";
                            }
                            JSObject ev = new JSObject();
                            ev.put("reqId", reqId);
                            ev.put("segIdx", nextOvIdx);
                            ev.put("fIdx", fIdx);
                            ev.put("outT", outT);
                            ev.put("midSrcT", activeOv.midSrcT >= 0 ? activeOv.midSrcT : outT);
                            notifyListeners("overlayNeedFrame", ev);
                            String gotSt = "err";
                            long deadlineMs = System.currentTimeMillis() + 4000L;
                            synchronized (liveOvSync) {
                                while (liveOvReadyReq != reqId && !cancelled && activeRunId.get() == myRunId) {
                                    long waitMs = deadlineMs - System.currentTimeMillis();
                                    if (waitMs <= 0) break;
                                    try { liveOvSync.wait(Math.min(waitMs, 200L)); } catch (InterruptedException ignored) {}
                                }
                                if (liveOvReadyReq == reqId) gotSt = liveOvReadyStatus;
                                boolean isContigPrev = (lastLiveOvIdx >= 0 && lastLiveOvIdx < overlays.size()
                                    && Math.abs(activeOv.start - overlays.get(lastLiveOvIdx).end) < 0.05);
                                if ("raw".equals(gotSt) && liveOvBuf != null) {
                                    liveOvBuf.position(0);
                                    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, ovTexId);
                                    if (!liveOvHasTex) {
                                        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, liveOvBuf);
                                        liveOvHasTex = true;
                                    } else {
                                        GLES20.glTexSubImage2D(GLES20.GL_TEXTURE_2D, 0, 0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, liveOvBuf);
                                    }
                                    loadedOvPath = "__live__";
                                } else if ("empty".equals(gotSt)) {
                                    loadedOvPath = "";
                                } else if ("same".equals(gotSt)) {
                                    if (liveOvHasTex && !loadedOvPath.isEmpty()) {
                                        loadedOvPath = "__live__";
                                    } else {
                                        loadedOvPath = "";
                                    }
                                } else if (liveOvHasTex && isContigPrev && !loadedOvPath.isEmpty()) {
                                    // Hold last valid overlay texture only within the same continuous run so stale cues never bleed into the next scene
                                    loadedOvPath = "__live__";
                                } else {
                                    loadedOvPath = "";
                                }
                            }
                            lastLiveOvIdx = nextOvIdx;
                        }
                    } else if (activeOv != null && !activeOv.path.isEmpty() && !activeOv.path.equals(loadedOvPath)) {
                        Bitmap bmp = BitmapFactory.decodeFile(activeOv.path);
                        if (bmp != null) {
                            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, ovTexId);
                            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bmp, 0);
                            bmp.recycle();
                            loadedOvPath = activeOv.path;
                        }
                    } else if (activeOv == null) {
                        lastLiveOvIdx = -1;
                        loadedOvPath = "";
                    }

                    if (hasAnyHoldGap && activeClip != null && (!inGapSeg || !hasFreezeFrame) && arDec.lastPtsUs >= 0 && freezeFboArr[0] != 0) {
                        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, freezeFboArr[0]);
                        GLES20.glViewport(0, 0, w, h);
                        GLES20.glClearColor(0f, 0f, 0f, 1f);
                        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                        drawOesQuad(progOes, fb, arDec, applyArPos(new float[]{-1f, -1f, 1f, 1f}, activeClip), activeClip, w, h, 0.5f, 0f, 0f, camSc, false, 1f);
                        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
                        hasFreezeFrame = true;
                    }
                    GLES20.glViewport(0, 0, w, h);
                    GLES20.glClearColor(0f, 0f, 0f, 1f);
                    GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                    GLES20.glEnable(GLES20.GL_BLEND);
                    GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA);

                    String ovArLay = (activeOv != null && activeOv.arLayout != null && !"auto".equals(activeOv.arLayout)) ? activeOv.arLayout : "auto";
                    String lay = activeBr != null ? activeBr.layout : (activeBrImg != null ? activeBrImg.layout : (!"auto".equals(ovArLay) ? ovArLay : (activeClip != null ? activeClip.layout : "fullscreen")));
                    boolean drawArPipAfterOv = false;
                    boolean brDrivesSplit = (activeBr != null && brDec != null && ("split-top".equals(activeBr.layout) || "split-bottom".equals(activeBr.layout) || "split-left".equals(activeBr.layout) || "split-right".equals(activeBr.layout)));
                    boolean brImgDrivesSplit = (activeBr == null && activeBrImg != null && !loadedBrImgPath.isEmpty() && ("split-top".equals(activeBrImg.layout) || "split-bottom".equals(activeBrImg.layout) || "split-left".equals(activeBrImg.layout) || "split-right".equals(activeBrImg.layout)));
                    boolean ovDrivesSplit = ("split-top".equals(ovArLay) || "split-bottom".equals(ovArLay) || "split-left".equals(ovArLay) || "split-right".equals(ovArLay));
                    boolean brollDrivesSplit = brDrivesSplit || brImgDrivesSplit || ovDrivesSplit;
                    float brAlpha = 1f, brZoom = 1f, brDx = 0f, brDy = 0f;
                    float brImgAlpha = 1f, brImgZoom = 1f, brImgDx = 0f, brImgDy = 0f, brImgPanX = 0f;
                    float arTransZoom = 1f, arTransDx = 0f, arTransDy = 0f;
                    boolean brImgInWin = false, brImgOutWin = false;
                    float brImgEase = 0f, brImgRawU = 0f;
                    String brImgTransName = "fade";
                    if (activeBr == null && activeBrImg != null && !loadedBrImgPath.isEmpty()) {
                        double durImg = Math.max(0.1, activeBrImg.end - activeBrImg.start);
                        double cueProg = Math.max(0.0, Math.min(1.0, (outT - activeBrImg.start) / durImg));
                        double eProg = cueProg * cueProg * (3.0 - 2.0 * cueProg);
                        String mot = activeBrImg.motion != null ? activeBrImg.motion.trim().toLowerCase() : "";
                        if (mot.isEmpty() || "none".equals(mot) || "static".equals(mot)) {
                            int mIdx = Math.abs(brollImgs.indexOf(activeBrImg)) % 4;
                            mot = (mIdx == 0) ? "zoom-in" : (mIdx == 1 ? "pan-left" : (mIdx == 2 ? "zoom-out" : "pan-right"));
                        }
                        if ("zoom-in".equals(mot) || "ken-burns".equals(mot)) brImgZoom = (float)(1.0 + 0.14 * eProg);
                        else if ("zoom-out".equals(mot)) brImgZoom = (float)(1.14 - 0.14 * eProg);
                        else if ("pan-left".equals(mot)) { brImgZoom = 1.14f; brImgPanX = (float)(0.38 - 0.76 * eProg); }
                        else if ("pan-right".equals(mot)) { brImgZoom = 1.14f; brImgPanX = (float)(-0.38 + 0.76 * eProg); }
                        else brImgZoom = (float)(1.0 + 0.14 * eProg);
                        double hTr = ("cut".equals(activeBrImg.transition) || durImg < 1.0) ? 0.0 : Math.min(0.34, durImg * 0.28);
                        boolean hasAdjNextImg = false, hasAdjShortPrevImg = false;
                        for (BrollImgSeg ob : brollImgs) {
                            if (ob != activeBrImg && Math.abs(ob.start - activeBrImg.end) < 0.14) hasAdjNextImg = true;
                            if (ob != activeBrImg && Math.abs(ob.end - activeBrImg.start) < 0.14 && (ob.end - ob.start) < 1.0) hasAdjShortPrevImg = true;
                        }
                        for (BrollVidSeg ob : brollVids) {
                            if (Math.abs(ob.start - activeBrImg.end) < 0.14) hasAdjNextImg = true;
                            if (Math.abs(ob.end - activeBrImg.start) < 0.14 && (ob.end - ob.start) < 1.0) hasAdjShortPrevImg = true;
                        }
                        if (hTr > 0.01) {
                            String bTr = activeBrImg.transition != null ? activeBrImg.transition : "fade";
                            brImgTransName = bTr;
                            boolean isSpImg = "split-top".equals(lay) || "split-bottom".equals(lay) || "split-left".equals(lay) || "split-right".equals(lay);
                            double multImg = "whip-pan".equals(bTr) ? 2.3 : 2.0;
                            if (!hasAdjShortPrevImg && outT < activeBrImg.start + hTr) {
                                brImgInWin = true;
                                double u = Math.max(0.0, Math.min(1.0, (outT - (activeBrImg.start - hTr)) / (2.0 * hTr)));
                                float ease = (float)(u * u * u * (u * (u * 6.0 - 15.0) + 10.0));
                                brImgRawU = (float) u;
                                brImgEase = ease;
                                if ("fade".equals(bTr) || "dissolve".equals(bTr)) brImgAlpha = ease;
                                else if ("zoom".equals(bTr) || "zoom-in".equals(bTr)) { brImgAlpha = ease; brImgZoom *= (float)(0.86 + 0.14 * ease); arTransZoom = isSpImg ? (float)(0.86 + 0.14 * ease) : (float)(1.0 + 0.14 * ease); }
                                else if ("slide".equals(bTr) || "whip-pan".equals(bTr)) { brImgDx = (float)((1.0 - ease) * multImg); arTransDx = isSpImg ? brImgDx : (float)(-ease * multImg); }
                                else if ("slide-left".equals(bTr)) { brImgDx = -(1f - ease) * 2f; arTransDx = isSpImg ? brImgDx : (ease * 2f); }
                                else if ("slide-up".equals(bTr)) { brImgDy = -(1f - ease) * 2f; arTransDy = isSpImg ? brImgDy : (ease * 2f); }
                                else if ("slide-down".equals(bTr)) { brImgDy = (1f - ease) * 2f; arTransDy = isSpImg ? brImgDy : (-ease * 2f); }
                                else brImgAlpha = ease;
                            } else if (!hasAdjNextImg && outT > activeBrImg.end - hTr) {
                                brImgOutWin = true;
                                double u = Math.max(0.0, Math.min(1.0, (outT - (activeBrImg.end - hTr)) / (2.0 * hTr)));
                                float outS = (float)(u * u * u * (u * (u * 6.0 - 15.0) + 10.0));
                                brImgRawU = (float) u;
                                brImgEase = outS;
                                float outA = 1f - outS;
                                if ("fade".equals(bTr) || "dissolve".equals(bTr)) brImgAlpha = outA;
                                else if ("zoom".equals(bTr) || "zoom-in".equals(bTr)) { brImgAlpha = outA; brImgZoom *= (float)(1.0 + 0.14 * outS); arTransZoom = isSpImg ? (float)(1.0 + 0.14 * outS) : (float)(0.86 + 0.14 * outS); }
                                else if ("slide".equals(bTr) || "whip-pan".equals(bTr)) { brImgDx = (float)(-outS * multImg); arTransDx = isSpImg ? brImgDx : (float)((1.0 - outS) * multImg); }
                                else if ("slide-left".equals(bTr)) { brImgDx = outS * 2f; arTransDx = isSpImg ? brImgDx : (-(1f - outS) * 2f); }
                                else if ("slide-up".equals(bTr)) { brImgDy = outS * 2f; arTransDy = isSpImg ? brImgDy : (-(1f - outS) * 2f); }
                                else if ("slide-down".equals(bTr)) { brImgDy = -outS * 2f; arTransDy = isSpImg ? brImgDy : ((1f - outS) * 2f); }
                                else brImgAlpha = outA;
                            }
                        }
                        brImgAlpha *= (float) activeBrImg.opacity;
                    }
                    float pipAlpha = (activeOv != null) ? (float) Math.max(0.0, Math.min(1.0, activeOv.pipAlpha)) : 1f;
                    if (ovDrivesSplit && activeOv != null && activeOv.arTrans) {
                        arTransDx = (float) activeOv.arDx;
                        arTransDy = (float) activeOv.arDy;
                        arTransZoom = (float) activeOv.arZoom;
                    }
                    boolean brVidInWin = false, brVidOutWin = false;
                    float brVidEase = 0f, brVidRawU = 0f;
                    String brVidTransName = "fade";
                    if (activeBr != null) {
                        double brDur = Math.max(0.0, activeBr.end - activeBr.start);
                        String bTr = activeBr.transition != null ? activeBr.transition : "fade";
                        brVidTransName = bTr;
                        double half = ("cut".equals(bTr) || brDur < 1.0) ? 0.0 : Math.min(0.34, brDur * 0.28);
                        boolean hasAdjNext = false;
                        boolean hasAdjPrev = false;
                        boolean hasAdjShortPrev = false;
                        for (BrollVidSeg ob : brollVids) {
                            if (ob != activeBr && Math.abs(ob.start - activeBr.end) < 0.14) hasAdjNext = true;
                            if (ob != activeBr && Math.abs(ob.end - activeBr.start) < 0.14) {
                                hasAdjPrev = true;
                                if ((ob.end - ob.start) < 1.0) hasAdjShortPrev = true;
                            }
                        }
                        for (BrollImgSeg ob : brollImgs) {
                            if (Math.abs(ob.start - activeBr.end) < 0.14) hasAdjNext = true;
                            if (Math.abs(ob.end - activeBr.start) < 0.14) {
                                hasAdjPrev = true;
                                if ((ob.end - ob.start) < 1.0) hasAdjShortPrev = true;
                            }
                        }
                        boolean inWin = !hasAdjShortPrev && half > 0.01 && outT >= activeBr.start - half && outT <= activeBr.start + half;
                        boolean outWin = !hasAdjNext && half > 0.01 && outT >= activeBr.end - half && outT <= activeBr.end + half;
                        brVidInWin = inWin;
                        brVidOutWin = outWin;
                        double uIn = inWin ? Math.max(0.0, Math.min(1.0, (outT - (activeBr.start - half)) / (2.0 * half))) : (outT < activeBr.start - half ? 0.0 : 1.0);
                        double easeIn = uIn * uIn * uIn * (uIn * (uIn * 6.0 - 15.0) + 10.0);
                        double uOut = outWin ? Math.max(0.0, Math.min(1.0, (outT - (activeBr.end - half)) / (2.0 * half))) : (outT > activeBr.end + half ? 1.0 : 0.0);
                        double outS = uOut * uOut * uOut * (uOut * (uOut * 6.0 - 15.0) + 10.0);
                        double easeOut = hasAdjNext ? 1.0 : (1.0 - outS);
                        if (inWin) { pipAlpha = hasAdjPrev ? 1f : (float) easeIn; brVidEase = (float) easeIn; brVidRawU = (float) uIn; }
                        else if (outWin) { pipAlpha = (float) easeOut; brVidEase = (float) outS; brVidRawU = (float) uOut; }
                        brAlpha = (float) (activeBr.opacity * easeOut * ("fade".equals(bTr) || "dissolve".equals(bTr) ? easeIn : Math.min(1.0, easeIn * 1.45)));
                        boolean isSp = "split-top".equals(lay) || "split-bottom".equals(lay) || "split-left".equals(lay) || "split-right".equals(lay);
                        double mult = "whip-pan".equals(bTr) ? 2.3 : 2.0;
                        if (inWin) {
                            if ("zoom".equals(bTr) || "zoom-in".equals(bTr)) {
                                brZoom = (float) (0.88 + 0.12 * easeIn);
                                arTransZoom = isSp ? brZoom : (float) (1.0 + 0.16 * easeIn);
                            } else if ("slide".equals(bTr) || "whip-pan".equals(bTr)) {
                                brDx = (float) ((1.0 - easeIn) * mult);
                                arTransDx = isSp ? brDx : (float) (-easeIn * mult);
                            } else if ("slide-left".equals(bTr)) {
                                brDx = (float) (-(1.0 - easeIn) * 2.0);
                                arTransDx = isSp ? brDx : (float) (easeIn * 2.0);
                            } else if ("slide-up".equals(bTr)) {
                                brDy = (float) (-(1.0 - easeIn) * 2.0);
                                arTransDy = isSp ? brDy : (float) (easeIn * 2.0);
                            } else if ("slide-down".equals(bTr)) {
                                brDy = (float) ((1.0 - easeIn) * 2.0);
                                arTransDy = isSp ? brDy : (float) (-easeIn * 2.0);
                            }
                        } else if (outWin) {
                            if ("zoom".equals(bTr) || "zoom-in".equals(bTr)) {
                                brZoom = (float) (1.0 + 0.16 * outS);
                                arTransZoom = isSp ? brZoom : (float) (0.88 + 0.12 * outS);
                            } else if ("slide".equals(bTr) || "whip-pan".equals(bTr)) {
                                brDx = (float) (-outS * mult);
                                arTransDx = isSp ? brDx : (float) ((1.0 - outS) * mult);
                            } else if ("slide-left".equals(bTr)) {
                                brDx = (float) (outS * 2.0);
                                arTransDx = isSp ? brDx : (float) (-(1.0 - outS) * 2.0);
                            } else if ("slide-up".equals(bTr)) {
                                brDy = (float) (outS * 2.0);
                                arTransDy = isSp ? brDy : (float) (-(1.0 - outS) * 2.0);
                            } else if ("slide-down".equals(bTr)) {
                                brDy = (float) (-outS * 2.0);
                                arTransDy = isSp ? brDy : (float) ((1.0 - outS) * 2.0);
                            }
                        }
                    }
                    double arRefS = activeBr != null ? activeBr.start : (activeBrImg != null ? activeBrImg.start : -1);
                    double arRefE = activeBr != null ? activeBr.end : (activeBrImg != null ? activeBrImg.end : -1);
                    ClipSeg arDrawClip = activeClip;
                    if (arRefS >= 0 && arRefE >= arRefS) {
                        if (outT < arRefS) arDrawClip = findClipAt(clips, Math.min(arRefE, arRefS + 0.01));
                        else if (outT > arRefE) arDrawClip = findClipAt(clips, Math.max(arRefS, arRefE - 0.01));
                        if (arDrawClip == null || arDrawClip.splitInnerX < 0) {
                            ClipSeg midAr = findClipAt(clips, (arRefS + arRefE) * 0.5);
                            if (midAr != null && midAr.splitInnerX >= 0) arDrawClip = midAr;
                        }
                    }
                    if (arDrawClip == null) arDrawClip = activeClip;
                    ClipSeg brSplitClip = (activeBr != null && activeBr.clip != null) ? activeBr.clip : (activeBrImg != null ? activeBrImg.clip : null);
                    double effSplitX = (arDrawClip != null && arDrawClip.splitInnerX >= 0) ? arDrawClip.splitInnerX : (brSplitClip != null && brSplitClip.splitInnerX >= 0 ? brSplitClip.splitInnerX : (arDrawClip != null ? arDrawClip.xPct : 0.5));
                    boolean isLandAr = arDec != null && arDec.vidW > arDec.vidH;
                    float defSplitY = isLandAr ? 0.45f : 0.14f;
                    double effSplitY = (arDrawClip != null && arDrawClip.splitInnerY >= 0) ? arDrawClip.splitInnerY : (brSplitClip != null && brSplitClip.splitInnerY >= 0 ? brSplitClip.splitInnerY : (arDrawClip != null && arDrawClip.manualPos ? arDrawClip.yPct : defSplitY));
                    double effSplitZoom = (arDrawClip != null && arDrawClip.splitInnerZoom > 1.001) ? arDrawClip.splitInnerZoom : (brSplitClip != null && brSplitClip.splitInnerZoom > 1.001 ? brSplitClip.splitInnerZoom : 1.0);
                    float splitXBias = (float) Math.max(0.0, Math.min(1.0, 1.0 - effSplitX));
                    float splitYBias = (float) Math.max(0.0, Math.min(1.0, effSplitY));
                    float splitCamSc = camSc * (float) Math.max(1.0, effSplitZoom);
                    boolean isUnifiedLayout = "fullscreen".equals(lay) || "pip".equals(lay) || "pip-circle".equals(lay)
                        || "split-top".equals(lay) || "split-bottom".equals(lay) || "split-left".equals(lay) || "split-right".equals(lay);
                    boolean useUnifiedFbo = isUnifiedLayout && ((activeBr != null && brDec != null && (brVidInWin || brVidOutWin))
                        || (activeBr == null && activeBrImg != null && !loadedBrImgPath.isEmpty() && (brImgInWin || brImgOutWin)));

                    if (useUnifiedFbo) {
                        boolean isEntering = (activeBr != null) ? brVidInWin : brImgInWin;
                        float uEase = (activeBr != null) ? brVidEase : brImgEase;
                        float uRaw = (activeBr != null) ? brVidRawU : brImgRawU;
                        String uTr = (activeBr != null) ? brVidTransName : brImgTransName;
                        float steadyBrAlpha = (activeBr != null) ? (float) activeBr.opacity : (float) activeBrImg.opacity;
                        boolean isBlendTr = "fade".equals(uTr) || "dissolve".equals(uTr) || "zoom".equals(uTr) || "zoom-in".equals(uTr) || "spin-zoom".equals(uTr) || "flash".equals(uTr) || "light-leak".equals(uTr) || "blur-in".equals(uTr) || "glitch".equals(uTr) || "bw-fade".equals(uTr);
                        boolean isPipLay = "fullscreen".equals(lay) || "pip".equals(lay) || "pip-circle".equals(lay);
                        boolean seqPipHandoff = isBlendTr && isPipLay;

                        // Check if an adjacent previous B-Roll image exists when entering so FBO 0 holds Scene A (B-Roll 1 -> B-Roll 2)
                        BrollImgSeg adjPrevBrImg = null;
                        if (isEntering && (activeBrImg != null || activeBr != null)) {
                            double curStart = (activeBr != null) ? activeBr.start : activeBrImg.start;
                            for (BrollImgSeg ob : brollImgs) {
                                if (ob != activeBrImg && Math.abs(ob.end - curStart) < 0.14 && (ob.end - ob.start) >= 1.0 && ob.path != null && !ob.path.isEmpty()) {
                                    adjPrevBrImg = ob;
                                    break;
                                }
                            }
                        }
                        if (adjPrevBrImg != null && !adjPrevBrImg.path.equals(loadedPrevBrImgPath)) {
                            Bitmap pbmp = BitmapFactory.decodeFile(adjPrevBrImg.path);
                            if (pbmp != null) {
                                prevBrImgW = Math.max(1, pbmp.getWidth());
                                prevBrImgH = Math.max(1, pbmp.getHeight());
                                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, prevBrImgTexId);
                                GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, pbmp, 0);
                                pbmp.recycle();
                                loadedPrevBrImgPath = adjPrevBrImg.path;
                            }
                        }
                        if (adjPrevBrImg != null) seqPipHandoff = false;

                        // FBO 0: Scene A (adjacent previous B-Roll if any, else fullscreen A-Roll)
                        GLES20.glBlendFuncSeparate(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA, GLES20.GL_ZERO, GLES20.GL_ONE);
                        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fboIds[0]);
                        GLES20.glViewport(0, 0, w, h);
                        GLES20.glClearColor(0f, 0f, 0f, 1f);
                        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                        if (adjPrevBrImg != null && !loadedPrevBrImgPath.isEmpty()) {
                            String pLay = adjPrevBrImg.layout != null ? adjPrevBrImg.layout : "fullscreen";
                            float pOp = (float) adjPrevBrImg.opacity;
                            if ("split-top".equals(pLay) || "split-bottom".equals(pLay)) {
                                boolean pArBot = "split-top".equals(pLay);
                                float[] pArRect = pArBot ? new float[]{-1f, -1f, 1f, 0f} : new float[]{-1f, 0f, 1f, 1f};
                                float[] pBrRect = pArBot ? new float[]{-1f, 0f, 1f, 1f} : new float[]{-1f, -1f, 1f, 0f};
                                drawOesQuadEx(progOes, fb, arDec, pArRect, arDrawClip, w, h / 2, splitXBias, splitYBias, 0f, 0f, splitCamSc, false, 1f);
                                drawImgQuad(progImg, fb, prevBrImgTexId, prevBrImgW, prevBrImgH, pBrRect, adjPrevBrImg.clip, w, h / 2, 0.5f, 0.5f, 0f, 0f, 1.05f, pOp);
                            } else if ("split-left".equals(pLay) || "split-right".equals(pLay)) {
                                boolean pArRight = "split-left".equals(pLay);
                                float[] pArRect = pArRight ? new float[]{0f, -1f, 1f, 1f} : new float[]{-1f, -1f, 0f, 1f};
                                float[] pBrRect = pArRight ? new float[]{-1f, -1f, 0f, 1f} : new float[]{0f, -1f, 1f, 1f};
                                drawOesQuadEx(progOes, fb, arDec, pArRect, arDrawClip, w / 2, h, splitXBias, splitYBias, 0f, 0f, splitCamSc, false, 1f);
                                drawImgQuad(progImg, fb, prevBrImgTexId, prevBrImgW, prevBrImgH, pBrRect, adjPrevBrImg.clip, w / 2, h, 0.5f, 0.5f, 0f, 0f, 1.05f, pOp);
                            } else {
                                drawImgQuad(progImg, fb, prevBrImgTexId, prevBrImgW, prevBrImgH, new float[]{-1f, -1f, 1f, 1f}, adjPrevBrImg.clip, w, h, 0.5f, 0.5f, 0f, 0f, 1.05f, pOp);
                            }
                        } else {
                            drawOesQuad(progOes, fb, arDec, applyArPos(new float[]{-1f, -1f, 1f, 1f}, arDrawClip), arDrawClip, w, h, 0.5f, getClipCornerPx(arDrawClip, w, h), 0f, camSc, false, 1f);
                        }

                        // FBO 1: B-Roll scene (steady opacity & position, zero double-speaker ghosting)
                        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fboIds[1]);
                        GLES20.glViewport(0, 0, w, h);
                        GLES20.glClearColor(0f, 0f, 0f, 1f);
                        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                        boolean drawPipInFbo1 = false;
                        if ("split-top".equals(lay) || "split-bottom".equals(lay)) {
                            boolean arOnBottom = brollDrivesSplit ? "split-top".equals(lay) : "split-bottom".equals(lay);
                            float[] arRect = arOnBottom ? new float[]{-1f, -1f, 1f, 0f} : new float[]{-1f, 0f, 1f, 1f};
                            drawOesQuadEx(progOes, fb, arDec, arRect, arDrawClip, w, h / 2, splitXBias, splitYBias, 0f, 0f, splitCamSc, false, 1f);
                            if (activeBr != null && brDec != null) {
                                float[] brRect = arOnBottom ? new float[]{-1f, 0f, 1f, 1f} : new float[]{-1f, -1f, 1f, 0f};
                                drawOesQuad(progOes, fb, brDec, brRect, activeBr.clip, w, h / 2, 0.5f, 0f, 0f, 1f, false, steadyBrAlpha);
                            } else if (activeBrImg != null && !loadedBrImgPath.isEmpty()) {
                                float[] brRect = arOnBottom ? new float[]{-1f, 0f, 1f, 1f} : new float[]{-1f, -1f, 1f, 0f};
                                drawImgQuad(progImg, fb, brImgTexId, brImgW, brImgH, brRect, activeBrImg.clip, w, h / 2, 0.5f + brImgPanX, 0.5f, 0f, 0f, brImgZoom, steadyBrAlpha);
                            }
                        } else if ("split-left".equals(lay) || "split-right".equals(lay)) {
                            boolean arOnRight = brollDrivesSplit ? "split-left".equals(lay) : "split-right".equals(lay);
                            float[] arRect = arOnRight ? new float[]{0f, -1f, 1f, 1f} : new float[]{-1f, -1f, 0f, 1f};
                            drawOesQuadEx(progOes, fb, arDec, arRect, arDrawClip, w / 2, h, splitXBias, splitYBias, 0f, 0f, splitCamSc, false, 1f);
                            if (activeBr != null && brDec != null) {
                                float[] brRect = arOnRight ? new float[]{-1f, -1f, 0f, 1f} : new float[]{0f, -1f, 1f, 1f};
                                drawOesQuad(progOes, fb, brDec, brRect, activeBr.clip, w / 2, h, 0.5f, 0f, 0f, 1f, false, steadyBrAlpha);
                            } else if (activeBrImg != null && !loadedBrImgPath.isEmpty()) {
                                float[] brRect = arOnRight ? new float[]{-1f, -1f, 0f, 1f} : new float[]{0f, -1f, 1f, 1f};
                                drawImgQuad(progImg, fb, brImgTexId, brImgW, brImgH, brRect, activeBrImg.clip, w / 2, h, 0.5f + brImgPanX, 0.5f, 0f, 0f, brImgZoom, steadyBrAlpha);
                            }
                        } else {
                            if (activeBr != null && brDec != null) {
                                double vd = Math.max(0.1, activeBr.end - activeBr.start);
                                double vp = Math.max(0.0, Math.min(1.0, (outT - activeBr.start) / vd));
                                double ve = vp * vp * (3.0 - 2.0 * vp);
                                int vmIdx = Math.abs(brollVids.indexOf(activeBr)) % 2;
                                float vZoom = (vmIdx == 0) ? (float)(1.0 + 0.10 * ve) : (float)(1.10 - 0.10 * ve);
                                drawOesQuad(progOes, fb, brDec, new float[]{-1f, -1f, 1f, 1f}, activeBr.clip, w, h, 0.5f, 0f, 0f, vZoom, false, steadyBrAlpha);
                            } else if (activeBrImg != null && !loadedBrImgPath.isEmpty()) {
                                drawImgQuad(progImg, fb, brImgTexId, brImgW, brImgH, new float[]{-1f, -1f, 1f, 1f}, activeBrImg.clip, w, h, 0.5f + brImgPanX, 0.5f, 0f, 0f, brImgZoom, steadyBrAlpha);
                            }
                            drawPipInFbo1 = !seqPipHandoff;
                        }
                        if (drawPipInFbo1) {
                            double pipRefS = activeBr != null ? activeBr.start : (activeBrImg != null ? activeBrImg.start : -1);
                            double pipRefE = activeBr != null ? activeBr.end : (activeBrImg != null ? activeBrImg.end : -1);
                            ClipSeg pipAr = activeClip;
                            if (pipRefS >= 0 && pipRefE >= pipRefS) {
                                if (outT < pipRefS) pipAr = findClipAt(clips, Math.min(pipRefE, pipRefS + 0.01));
                                else if (outT > pipRefE) pipAr = findClipAt(clips, Math.max(pipRefS, pipRefE - 0.01));
                            }
                            if (pipAr == null) pipAr = activeClip;
                            ClipSeg brC = (activeBr != null) ? activeBr.clip : (activeBrImg != null ? activeBrImg.clip : (activeOv != null ? activeOv.pipClip : null));
                            boolean brWins = brC != null && brC.manualPip && (!(pipAr != null && pipAr.manualPip) || brC.manualPipAt >= pipAr.manualPipAt);
                            boolean isCir = brWins
                                ? (brC.isCircle || "pip-circle".equals(ovArLay))
                                : ((pipAr != null && ("pip-circle".equals(pipAr.layout) || pipAr.isCircle)) || (brC != null && brC.isCircle) || "pip-circle".equals(ovArLay));
                            double rawBoxSc = brWins ? (brC.pipBoxScale > 0 ? brC.pipBoxScale : 1.0)
                                : ((pipAr != null && Math.abs(pipAr.pipBoxScale - 1.0) > 0.01) ? pipAr.pipBoxScale
                                : (brC != null && Math.abs(brC.pipBoxScale - 1.0) > 0.01 ? brC.pipBoxScale : (pipAr != null ? pipAr.scale : 1.0)));
                            float boxSc = (float) Math.max(0.55, Math.min(1.75, rawBoxSc));
                            boolean isLand = w > h;
                            float pipW = w * (isLand ? 0.19f : 0.27f) * boxSc;
                            float maxPipH = h * (isLand ? 0.38f : 0.32f) * boxSc;
                            float pipH = isCir ? pipW : Math.min(maxPipH, isLand ? (pipW * 0.90f) : (pipW * 1.18f));
                            if (isCir) { float d = Math.min(pipW, maxPipH); pipW = d; pipH = d; }
                            float defPx = isLand ? (w - pipW - w * 0.035f) : (w - pipW - w * 0.08f);
                            float defPy = isLand ? (h - pipH - h * 0.06f) : (h * 0.095f);
                            double effPipX = brWins ? (brC.pipX >= 0 ? brC.pipX : (brC.manualPos ? brC.xPct : (pipAr != null && pipAr.pipX >= 0 ? pipAr.pipX : -1.0)))
                                : ((pipAr != null && pipAr.pipX >= 0) ? pipAr.pipX : (brC != null && brC.pipX >= 0 ? brC.pipX : (brC != null && brC.manualPos ? brC.xPct : -1.0)));
                            double effPipY = brWins ? (brC.pipY >= 0 ? brC.pipY : (brC.manualPos ? brC.yPct : (pipAr != null && pipAr.pipY >= 0 ? pipAr.pipY : -1.0)))
                                : ((pipAr != null && pipAr.pipY >= 0) ? pipAr.pipY : (brC != null && brC.pipY >= 0 ? brC.pipY : (brC != null && brC.manualPos ? brC.yPct : -1.0)));
                            float px = effPipX >= 0 ? (float)(effPipX * w - pipW * 0.5f) : defPx;
                            float pyTop = effPipY >= 0 ? (float)(effPipY * h - pipH * 0.5f) : defPy;
                            float glL = (px / w) * 2f - 1f;
                            float glR = ((px + pipW) / w) * 2f - 1f;
                            float glT = 1f - (pyTop / h) * 2f;
                            float glB = 1f - ((pyTop + pipH) / h) * 2f;
                            float cornerPx = isCir ? (pipW * 0.5f) : Math.max(12f, w * 0.028f);
                            float bwRaw = brWins ? ((brC != null && brC.pipBorderWidth >= 0) ? (float) brC.pipBorderWidth : (pipAr != null ? (float) pipAr.pipBorderWidth : 2.5f)) : ((pipAr != null && pipAr.manualPip && pipAr.pipBorderWidth >= 0) ? (float) pipAr.pipBorderWidth : ((brC != null && brC.pipBorderWidth >= 0) ? (float) brC.pipBorderWidth : (pipAr != null ? (float) pipAr.pipBorderWidth : 2.5f)));
                            float borderPx = bwRaw <= 0f ? 0f : Math.max(1.5f, bwRaw * (w / 360f));
                            ClipSeg pipClip = new ClipSeg();
                            if (pipAr != null) {
                                pipClip.opacity = pipAr.opacity > 0 ? pipAr.opacity : 1.0;
                                pipClip.pipInnerX = pipAr.pipInnerX; pipClip.pipInnerY = pipAr.pipInnerY;
                                pipClip.pipInnerZoom = pipAr.pipInnerZoom; pipClip.pipBorderColor = pipAr.pipBorderColor;
                                pipClip.bright = pipAr.bright; pipClip.contrast = pipAr.contrast;
                                pipClip.sat = pipAr.sat; pipClip.warm = pipAr.warm; pipClip.gray = pipAr.gray;
                                pipClip.flipH = pipAr.flipH; pipClip.rotate = pipAr.rotate;
                            } else {
                                pipClip.opacity = 1.0;
                                pipClip.bright = 1; pipClip.contrast = 1; pipClip.sat = 1;
                                pipClip.pipInnerX = 0.5; pipClip.pipInnerY = -1; pipClip.pipInnerZoom = 1; pipClip.pipBorderColor = "#ffffff";
                            }
                            if (brC != null) {
                                if (brWins) {
                                    pipClip.pipInnerZoom = brC.pipInnerZoom;
                                    pipClip.pipInnerX = brC.pipInnerX;
                                    if (brC.pipInnerY >= 0) pipClip.pipInnerY = brC.pipInnerY;
                                    if (brC.pipBorderColor != null && !brC.pipBorderColor.isEmpty()) pipClip.pipBorderColor = brC.pipBorderColor;
                                } else {
                                    if (!(pipAr != null && pipAr.manualPip)) {
                                        if (Math.abs(brC.pipInnerZoom - 1.0) > 0.01 && Math.abs(pipClip.pipInnerZoom - 1.0) <= 0.01) pipClip.pipInnerZoom = brC.pipInnerZoom;
                                        if (Math.abs(brC.pipInnerX - 0.5) > 0.02 && Math.abs(pipClip.pipInnerX - 0.5) <= 0.02) pipClip.pipInnerX = brC.pipInnerX;
                                        if (brC.pipInnerY >= 0 && pipClip.pipInnerY < 0) pipClip.pipInnerY = brC.pipInnerY;
                                        if (brC.pipBorderColor != null && !brC.pipBorderColor.isEmpty()) pipClip.pipBorderColor = brC.pipBorderColor;
                                    }
                                }
                            }
                            drawOesQuad(progOes, fb, arDec, new float[]{glL, glB, glR, glT}, pipClip, (int) pipW, (int) pipH, 0.12f, cornerPx, borderPx, 1.0f, true, 1f);
                        }

                        // Composite Scene A -> Scene B onto encoder framebuffer 0
                        GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA);
                        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
                        GLES20.glViewport(0, 0, w, h);
                        GLES20.glClearColor(0f, 0f, 0f, 1f);
                        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                        int texA = isEntering ? fboTexIds[0] : fboTexIds[1];
                        int texB = isEntering ? fboTexIds[1] : fboTexIds[0];
                        float multU = "whip-pan".equals(uTr) ? 2.3f : 2.0f;
                        int glMode = mapGlTransMode(uTr);
                        float uDir = isEntering ? 1f : -1f;
                        if (seqPipHandoff) {
                            float bgU = Math.max(0f, Math.min(1f, isEntering ? (uRaw / 0.65f) : ((uRaw - 0.35f) / 0.65f)));
                            float pipU = Math.max(0f, Math.min(1f, isEntering ? ((uRaw - 0.65f) / 0.35f) : (1f - uRaw / 0.35f)));
                            float bgEase = bgU * bgU * bgU * (bgU * (bgU * 6f - 15f) + 10f);
                            float pipEase = pipU * pipU * pipU * (pipU * (pipU * 6f - 15f) + 10f);
                            drawGlTransQuad(progGlTrans, fb, texA, texB, bgEase, uDir, glMode);
                            if (pipEase >= 0.02f) {
                                double pipRefS = activeBr != null ? activeBr.start : (activeBrImg != null ? activeBrImg.start : -1);
                                double pipRefE = activeBr != null ? activeBr.end : (activeBrImg != null ? activeBrImg.end : -1);
                                ClipSeg pipAr = activeClip;
                                if (pipRefS >= 0 && pipRefE >= pipRefS) {
                                    if (outT < pipRefS) pipAr = findClipAt(clips, Math.min(pipRefE, pipRefS + 0.01));
                                    else if (outT > pipRefE) pipAr = findClipAt(clips, Math.max(pipRefS, pipRefE - 0.01));
                                }
                                if (pipAr == null) pipAr = activeClip;
                                ClipSeg brC = (activeBr != null) ? activeBr.clip : (activeBrImg != null ? activeBrImg.clip : (activeOv != null ? activeOv.pipClip : null));
                                boolean brWins = brC != null && brC.manualPip && (!(pipAr != null && pipAr.manualPip) || brC.manualPipAt >= pipAr.manualPipAt);
                                boolean isCir = brWins ? (brC.isCircle || "pip-circle".equals(ovArLay)) : ((pipAr != null && ("pip-circle".equals(pipAr.layout) || pipAr.isCircle)) || (brC != null && brC.isCircle) || "pip-circle".equals(ovArLay));
                                double rawBoxSc = brWins ? (brC.pipBoxScale > 0 ? brC.pipBoxScale : 1.0)
                                    : ((pipAr != null && Math.abs(pipAr.pipBoxScale - 1.0) > 0.01) ? pipAr.pipBoxScale
                                    : (brC != null && Math.abs(brC.pipBoxScale - 1.0) > 0.01 ? brC.pipBoxScale : (pipAr != null ? pipAr.scale : 1.0)));
                                float pipAnimSc = (float) (0.86 + 0.14 * pipEase);
                                float boxSc = (float) Math.max(0.55, Math.min(1.75, rawBoxSc)) * pipAnimSc;
                                boolean isLand = w > h;
                                float pipW = w * (isLand ? 0.19f : 0.27f) * boxSc;
                                float maxPipH = h * (isLand ? 0.38f : 0.32f) * boxSc;
                                float pipH = isCir ? pipW : Math.min(maxPipH, isLand ? (pipW * 0.90f) : (pipW * 1.18f));
                                if (isCir) { float d = Math.min(pipW, maxPipH); pipW = d; pipH = d; }
                                float defPx = isLand ? (w - pipW - w * 0.035f) : (w - pipW - w * 0.08f);
                                float defPy = isLand ? (h - pipH - h * 0.06f) : (h * 0.095f);
                                double effPipX = brWins ? (brC.pipX >= 0 ? brC.pipX : (brC.manualPos ? brC.xPct : (pipAr != null && pipAr.pipX >= 0 ? pipAr.pipX : -1.0)))
                                    : ((pipAr != null && pipAr.pipX >= 0) ? pipAr.pipX : (brC != null && brC.pipX >= 0 ? brC.pipX : (brC != null && brC.manualPos ? brC.xPct : -1.0)));
                                double effPipY = brWins ? (brC.pipY >= 0 ? brC.pipY : (brC.manualPos ? brC.yPct : (pipAr != null && pipAr.pipY >= 0 ? pipAr.pipY : -1.0)))
                                    : ((pipAr != null && pipAr.pipY >= 0) ? pipAr.pipY : (brC != null && brC.pipY >= 0 ? brC.pipY : (brC != null && brC.manualPos ? brC.yPct : -1.0)));
                                float px = effPipX >= 0 ? (float)(effPipX * w - pipW * 0.5f) : defPx;
                                float pyTop = effPipY >= 0 ? (float)(effPipY * h - pipH * 0.5f) : defPy;
                                float glL = (px / w) * 2f - 1f, glR = ((px + pipW) / w) * 2f - 1f;
                                float glT = 1f - (pyTop / h) * 2f, glB = 1f - ((pyTop + pipH) / h) * 2f;
                                float cornerPx = isCir ? (pipW * 0.5f) : Math.max(12f, w * 0.028f);
                                float bwRaw = brWins ? ((brC != null && brC.pipBorderWidth >= 0) ? (float) brC.pipBorderWidth : (pipAr != null ? (float) pipAr.pipBorderWidth : 2.5f)) : ((pipAr != null && pipAr.manualPip && pipAr.pipBorderWidth >= 0) ? (float) pipAr.pipBorderWidth : ((brC != null && brC.pipBorderWidth >= 0) ? (float) brC.pipBorderWidth : (pipAr != null ? (float) pipAr.pipBorderWidth : 2.5f)));
                                float borderPx = bwRaw <= 0f ? 0f : Math.max(1.5f, bwRaw * (w / 360f));
                                ClipSeg pipClip = new ClipSeg();
                                if (pipAr != null) {
                                    pipClip.opacity = pipAr.opacity > 0 ? pipAr.opacity : 1.0;
                                    pipClip.pipInnerX = pipAr.pipInnerX; pipClip.pipInnerY = pipAr.pipInnerY;
                                    pipClip.pipInnerZoom = pipAr.pipInnerZoom; pipClip.pipBorderColor = pipAr.pipBorderColor;
                                    pipClip.bright = pipAr.bright; pipClip.contrast = pipAr.contrast;
                                    pipClip.sat = pipAr.sat; pipClip.warm = pipAr.warm; pipClip.gray = pipAr.gray;
                                    pipClip.flipH = pipAr.flipH; pipClip.rotate = pipAr.rotate;
                                } else {
                                    pipClip.opacity = 1.0; pipClip.bright = 1; pipClip.contrast = 1; pipClip.sat = 1;
                                    pipClip.pipInnerX = 0.5; pipClip.pipInnerY = -1; pipClip.pipInnerZoom = 1; pipClip.pipBorderColor = "#ffffff";
                                }
                                if (brC != null) {
                                    if (brWins) {
                                        pipClip.pipInnerZoom = brC.pipInnerZoom; pipClip.pipInnerX = brC.pipInnerX;
                                        if (brC.pipInnerY >= 0) pipClip.pipInnerY = brC.pipInnerY;
                                        if (brC.pipBorderColor != null && !brC.pipBorderColor.isEmpty()) pipClip.pipBorderColor = brC.pipBorderColor;
                                    } else {
                                        if (!(pipAr != null && pipAr.manualPip)) {
                                            if (Math.abs(brC.pipInnerZoom - 1.0) > 0.01 && Math.abs(pipClip.pipInnerZoom - 1.0) <= 0.01) pipClip.pipInnerZoom = brC.pipInnerZoom;
                                            if (Math.abs(brC.pipInnerX - 0.5) > 0.02 && Math.abs(pipClip.pipInnerX - 0.5) <= 0.02) pipClip.pipInnerX = brC.pipInnerX;
                                            if (brC.pipInnerY >= 0 && pipClip.pipInnerY < 0) pipClip.pipInnerY = brC.pipInnerY;
                                            if (brC.pipBorderColor != null && !brC.pipBorderColor.isEmpty()) pipClip.pipBorderColor = brC.pipBorderColor;
                                        }
                                    }
                                }
                                drawOesQuad(progOes, fb, arDec, new float[]{glL, glB, glR, glT}, pipClip, (int) pipW, (int) pipH, 0.12f, cornerPx, borderPx, 1.0f, true, pipEase);
                            }
                        } else {
                            drawGlTransQuad(progGlTrans, fb, texA, texB, uEase, uDir, glMode);
                        }
                        if (activeOv != null && !loadedOvPath.isEmpty()) {
                            draw2dOverlay(prog2d, fb, ovTexId);
                        }
                    } else {
                    boolean splitMoving = (activeBr != null && (brAlpha < 0.995f || Math.abs(brDx) > 0.005f || Math.abs(brDy) > 0.005f))
                        || (activeBrImg != null && (brImgAlpha < 0.995f || Math.abs(brImgDx) > 0.005f || Math.abs(brImgDy) > 0.005f))
                        || Math.abs(arTransDx) > 0.005f || Math.abs(arTransDy) > 0.005f || (activeOv != null && activeOv.arTrans);
                    if ("split-top".equals(lay) || "split-bottom".equals(lay)) {
                        if (splitMoving && !inGapSeg) {
                            drawOesQuad(progOes, fb, arDec, new float[]{-1f, -1f, 1f, 1f}, arDrawClip, w, h, splitYBias, 0f, 0f, camSc, false, 1f);
                        }
                        boolean arOnBottom = brollDrivesSplit ? "split-top".equals(lay) : "split-bottom".equals(lay);
                        float[] arRect = arOnBottom ? new float[]{-1f + arTransDx, -1f + arTransDy, 1f + arTransDx, 0f + arTransDy} : new float[]{-1f + arTransDx, 0f + arTransDy, 1f + arTransDx, 1f + arTransDy};
                        if (!inGapSeg) {
                            drawOesQuadEx(progOes, fb, arDec, arRect, arDrawClip, w, h / 2, splitXBias, splitYBias, 0f, 0f, splitCamSc * arTransZoom, false, 1f);
                        } else if (activeClip != null && activeClip.holdFrame && hasFreezeFrame) {
                            draw2dOverlay(prog2d, fb, freezeTexArr[0]);
                        }
                        if (activeBr != null && brDec != null) {
                            float[] brRect = arOnBottom ? new float[]{-1f + brDx, 0f + brDy, 1f + brDx, 1f + brDy} : new float[]{-1f + brDx, -1f + brDy, 1f + brDx, 0f + brDy};
                            drawOesQuad(progOes, fb, brDec, brRect, activeBr.clip, w, h / 2, 0.5f, 0f, 0f, brZoom, false, brAlpha);
                        } else if (activeBrImg != null && !loadedBrImgPath.isEmpty()) {
                            float[] brRect = arOnBottom ? new float[]{-1f + brImgDx, 0f + brImgDy, 1f + brImgDx, 1f + brImgDy} : new float[]{-1f + brImgDx, -1f + brImgDy, 1f + brImgDx, 0f + brImgDy};
                            drawImgQuad(progImg, fb, brImgTexId, brImgW, brImgH, brRect, activeBrImg.clip, w, h / 2, 0.5f + brImgPanX, 0.5f, 0f, 0f, brImgZoom, brImgAlpha);
                        }
                    } else if ("split-left".equals(lay) || "split-right".equals(lay)) {
                        if (splitMoving && !inGapSeg) {
                            drawOesQuad(progOes, fb, arDec, new float[]{-1f, -1f, 1f, 1f}, arDrawClip, w, h, 0.5f, 0f, 0f, camSc, false, 1f);
                        }
                        boolean arOnRight = brollDrivesSplit ? "split-left".equals(lay) : "split-right".equals(lay);
                        float[] arRect = arOnRight ? new float[]{0f + arTransDx, -1f + arTransDy, 1f + arTransDx, 1f + arTransDy} : new float[]{-1f + arTransDx, -1f + arTransDy, 0f + arTransDx, 1f + arTransDy};
                        if (!inGapSeg) {
                            drawOesQuadEx(progOes, fb, arDec, arRect, arDrawClip, w / 2, h, splitXBias, splitYBias, 0f, 0f, splitCamSc * arTransZoom, false, 1f);
                        } else if (activeClip != null && activeClip.holdFrame && hasFreezeFrame) {
                            draw2dOverlay(prog2d, fb, freezeTexArr[0]);
                        }
                        if (activeBr != null && brDec != null) {
                            float[] brRect = arOnRight ? new float[]{-1f + brDx, -1f + brDy, 0f + brDx, 1f + brDy} : new float[]{0f + brDx, -1f + brDy, 1f + brDx, 1f + brDy};
                            drawOesQuad(progOes, fb, brDec, brRect, activeBr.clip, w / 2, h, 0.5f, 0f, 0f, brZoom, false, brAlpha);
                        } else if (activeBrImg != null && !loadedBrImgPath.isEmpty()) {
                            float[] brRect = arOnRight ? new float[]{-1f + brImgDx, -1f + brImgDy, 0f + brImgDx, 1f + brImgDy} : new float[]{0f + brImgDx, -1f + brImgDy, 1f + brImgDx, 1f + brImgDy};
                            drawImgQuad(progImg, fb, brImgTexId, brImgW, brImgH, brRect, activeBrImg.clip, w / 2, h, 0.5f + brImgPanX, 0.5f, 0f, 0f, brImgZoom, brImgAlpha);
                        }
                    } else if (activeBr == null && activeBrImg != null && !loadedBrImgPath.isEmpty() && ("fullscreen".equals(lay) || "pip".equals(lay) || "pip-circle".equals(lay))) {
                        drawImgQuad(progImg, fb, brImgTexId, brImgW, brImgH, new float[]{-1f + brImgDx, -1f + brImgDy, 1f + brImgDx, 1f + brImgDy}, activeBrImg.clip, w, h, 0.5f + brImgPanX, 0.5f, 0f, 0f, brImgZoom, brImgAlpha);
                        drawArPipAfterOv = !inGapSeg;
                    } else if (activeBr != null && brDec != null && ("fullscreen".equals(lay) || "pip".equals(lay) || "pip-circle".equals(lay))) {
                        drawOesQuad(progOes, fb, brDec, new float[]{-1f + brDx, -1f + brDy, 1f + brDx, 1f + brDy}, activeBr.clip, w, h, 0.5f, 0f, 0f, brZoom, false, brAlpha);
                        drawArPipAfterOv = !inGapSeg;
                    } else if (activeBr != null && brDec != null && "card-square".equals(lay)) {
                        if (!inGapSeg) {
                            drawOesQuad(progOes, fb, arDec, applyArPos(new float[]{-1f, -1f, 1f, 1f}, activeClip), activeClip, w, h, 0.5f, getClipCornerPx(activeClip, w, h), 0f, camSc, false, 1f);
                        } else if (activeClip != null && activeClip.holdFrame && hasFreezeFrame) {
                            draw2dOverlay(prog2d, fb, freezeTexArr[0]);
                        }
                        boolean isVertCard = h > w;
                        float cardSc = Math.max(0.4f, Math.min(1.8f, (float) (activeBr.clip != null && activeBr.clip.scale > 0 ? activeBr.clip.scale : 1.0)));
                        float sidePx = (isVertCard ? (w * 0.58f) : (h * 0.44f)) * cardSc;
                        float ndcW = (sidePx / Math.max(1f, (float) w)) * 2f;
                        float ndcH = (sidePx / Math.max(1f, (float) h)) * 2f;
                        float cxPct = activeBr.clip != null && activeBr.clip.xPct >= 0.01 && activeBr.clip.xPct <= 0.99 ? (float) activeBr.clip.xPct : (isVertCard ? 0.50f : 0.76f);
                        float cyPct = activeBr.clip != null && activeBr.clip.yPct >= 0.01 && activeBr.clip.yPct <= 0.99 ? (float) activeBr.clip.yPct : (isVertCard ? 0.68f : 0.50f);
                        float ndcCx = cxPct * 2f - 1f;
                        float ndcCy = 1f - cyPct * 2f;
                        float[] cRect = new float[]{ ndcCx - ndcW * 0.5f, ndcCy - ndcH * 0.5f, ndcCx + ndcW * 0.5f, ndcCy + ndcH * 0.5f };
                        drawOesQuad(progOes, fb, brDec, cRect, activeBr.clip, (int) Math.max(16, sidePx), (int) Math.max(16, sidePx), 0.5f, 12f, 0f, brZoom, false, brAlpha);
                    } else if ("pip-aroll".equals(ovArLay) || (activeClip != null && ("pip".equals(activeClip.layout) || "pip-circle".equals(activeClip.layout)))) {
                        if (!inGapSeg) {
                            drawOesQuad(progOes, fb, arDec, applyArPos(new float[]{-1f, -1f, 1f, 1f}, activeClip), activeClip, w, h, 0.5f, getClipCornerPx(activeClip, w, h), 0f, camSc, false, 1f);
                            drawArPipAfterOv = true;
                        } else if (activeClip != null && activeClip.holdFrame && hasFreezeFrame) {
                            draw2dOverlay(prog2d, fb, freezeTexArr[0]);
                        }
                    } else {
                        float arInDx = 0f, arInDy = 0f, arInSc = 1f, arInAl = 1f;
                        double activeClipOutStart = 0.0;
                        for (ClipSeg cOut : clips) {
                            if (cOut == activeClip) break;
                            activeClipOutStart += cOut.isGap ? Math.max(0.05, cOut.gapDur) : Math.max(0.0, cOut.end - cOut.start) / Math.max(0.25, cOut.speed);
                        }
                        boolean arNearBrollJoin = false;
                        for (BrollImgSeg bi : brollImgs) { if (Math.abs(bi.end - activeClipOutStart) < 0.45 || Math.abs(bi.start - activeClipOutStart) < 0.45) { arNearBrollJoin = true; break; } }
                        if (!arNearBrollJoin) for (BrollVidSeg bv : brollVids) { if (Math.abs(bv.end - activeClipOutStart) < 0.45 || Math.abs(bv.start - activeClipOutStart) < 0.45) { arNearBrollJoin = true; break; } }
                        double arInDur = 0.34;
                        ClipSeg prevArCut = (activeClip != null && !activeClip.isGap && !arNearBrollJoin && activeClip.transition != null && !"cut".equals(activeClip.transition) && (activeClip.end - activeClip.start) >= 1.0 && activeClipOutStart > 0.05)
                            ? findClipAt(clips, Math.max(0.0, activeClipOutStart - 0.04)) : null;
                        if (prevArCut != null && prevArCut.isGap) prevArCut = null;
                        if (prevArCut != null && prevArCut != activeClip && outT >= activeClipOutStart && outT <= activeClipOutStart + arInDur) {
                            double u = Math.max(0.0, Math.min(1.0, (outT - activeClipOutStart) / arInDur));
                            float e = (float)(u * u * u * (u * (u * 6.0 - 15.0) + 10.0));
                            GLES20.glBlendFuncSeparate(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA, GLES20.GL_ZERO, GLES20.GL_ONE);
                            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fboIds[0]);
                            GLES20.glViewport(0, 0, w, h);
                            GLES20.glClearColor(0f, 0f, 0f, 1f);
                            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                            drawOesQuad(progOes, fb, arDec, applyArPos(new float[]{-1f, -1f, 1f, 1f}, prevArCut), prevArCut, w, h, 0.5f, getClipCornerPx(prevArCut, w, h), 0f, camSc, false, 1f);
                            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fboIds[1]);
                            GLES20.glViewport(0, 0, w, h);
                            GLES20.glClearColor(0f, 0f, 0f, 1f);
                            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                            drawOesQuad(progOes, fb, arDec, applyArPos(new float[]{-1f, -1f, 1f, 1f}, activeClip), activeClip, w, h, 0.5f, getClipCornerPx(activeClip, w, h), 0f, camSc, false, 1f);
                            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0);
                            GLES20.glViewport(0, 0, w, h);
                            GLES20.glClearColor(0f, 0f, 0f, 1f);
                            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                            drawGlTransQuad(progGlTrans, fb, fboTexIds[0], fboTexIds[1], e, 1f, mapGlTransMode(activeClip.transition));
                        } else {
                            if (activeClip != null && !activeClip.isGap && !arNearBrollJoin && activeClip.transition != null && !"cut".equals(activeClip.transition) && (activeClip.end - activeClip.start) >= 1.0) {
                                if (outT >= activeClipOutStart && outT <= activeClipOutStart + arInDur) {
                                    double u = Math.max(0.0, Math.min(1.0, (outT - activeClipOutStart) / arInDur));
                                    float e = (float)(u * u * u * (u * (u * 6.0 - 15.0) + 10.0));
                                    String atr = activeClip.transition;
                                    if ("fade".equals(atr) || "dissolve".equals(atr) || "flash".equals(atr)) arInAl = e;
                                    else if ("slide".equals(atr) || "whip-pan".equals(atr)) arInDx = (1f - e) * 2f;
                                    else if ("slide-left".equals(atr)) arInDx = -(1f - e) * 2f;
                                    else if ("slide-up".equals(atr)) arInDy = -(1f - e) * 2f;
                                    else if ("slide-down".equals(atr)) arInDy = (1f - e) * 2f;
                                    else if ("zoom".equals(atr)) { arInAl = e; arInSc = 0.85f + 0.15f * e; }
                                }
                            }
                            if (inGapSeg) {
                                if (activeClip != null && activeClip.holdFrame && hasFreezeFrame) {
                                    draw2dOverlay(prog2d, fb, freezeTexArr[0]);
                                }
                            } else if (activeClip != null) {
                                boolean useOpticalFlow = needOpticalFlow;
                                boolean canBlendAr = (useOpticalFlow && arPrevPtsUs >= 0 && arCurrPtsUs > arPrevPtsUs
                                    && (arCurrPtsUs - arPrevPtsUs) <= 120_000L
                                    && Math.abs(arInDx) < 0.001f && Math.abs(arInDy) < 0.001f
                                    && Math.abs(arInSc - 1f) < 0.001f && arInAl >= 0.99f
                                    && arBlendTex[0] != 0 && arBlendTex[1] != 0);
                                double bAlpha = canBlendAr ? ((arTargetUs - arPrevPtsUs) / (double) (arCurrPtsUs - arPrevPtsUs)) : 1.0;
                                if (canBlendAr && bAlpha > 0.04 && bAlpha < 0.96) {
                                    boolean rifeOk = false;
                                    if (rifeEnabled && rifeTexArr[0] != 0 && rifeFrameBufs[0] != null && rifeFrameBufs[1] != null && rifeOutBuf != null) {
                                        rifeOutBuf.position(0);
                                        rifeOk = RifeEngine.interpolate(rifeFrameBufs[1 - arCurrSlot], rifeFrameBufs[arCurrSlot], rifeOutBuf, w, h, (float) bAlpha);
                                        if (rifeOk) {
                                            rifeConsecFails = 0;
                                            rifeOutBuf.position(0);
                                            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, rifeTexArr[0]);
                                            GLES20.glTexSubImage2D(GLES20.GL_TEXTURE_2D, 0, 0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, rifeOutBuf);
                                            draw2dOverlay(progRaw2d, fb, rifeTexArr[0]);
                                        } else {
                                            rifeConsecFails++;
                                            if (rifeConsecFails >= 5) {
                                                rifeEnabled = false;
                                                String _rErr2 = RifeEngine.getLastError();
                                                activeEngine = "GLSL-OF(run" + (_rErr2.isEmpty() ? "" : ":" + _rErr2) + ")";
                                            }
                                        }
                                    }
                                    if (!rifeOk) {
                                        drawBlendOverlay(progBlend, fb, arBlendTex[1 - arCurrSlot], arBlendTex[arCurrSlot], (float) bAlpha, w, h);
                                    }
                                } else {
                                    float[] baseAr = applyArPos(new float[]{-1f, -1f, 1f, 1f}, activeClip);
                                    float[] trAr = new float[]{baseAr[0] + arInDx, baseAr[1] + arInDy, baseAr[2] + arInDx, baseAr[3] + arInDy};
                                    drawOesQuad(progOes, fb, arDec, trAr, activeClip, w, h, 0.5f, getClipCornerPx(activeClip, w, h), 0f, camSc * arInSc, false, arInAl);
                                }
                            }
                        }
                    }

                    if (activeOv != null && !loadedOvPath.isEmpty()) {
                        draw2dOverlay(prog2d, fb, ovTexId);
                    }
                    if (drawArPipAfterOv && pipAlpha >= 0.02f) {
                        double pipRefS = activeBr != null ? activeBr.start : (activeBrImg != null ? activeBrImg.start : -1);
                        double pipRefE = activeBr != null ? activeBr.end : (activeBrImg != null ? activeBrImg.end : -1);
                        ClipSeg pipAr = activeClip;
                        if (pipRefS >= 0 && pipRefE >= pipRefS) {
                            if (outT < pipRefS) pipAr = findClipAt(clips, Math.min(pipRefE, pipRefS + 0.01));
                            else if (outT > pipRefE) pipAr = findClipAt(clips, Math.max(pipRefS, pipRefE - 0.01));
                        }
                        if (pipAr == null) pipAr = activeClip;
                        ClipSeg brC = (activeBr != null) ? activeBr.clip : (activeBrImg != null ? activeBrImg.clip : (activeOv != null ? activeOv.pipClip : null));
                        boolean brWins = brC != null && brC.manualPip && (!(pipAr != null && pipAr.manualPip) || brC.manualPipAt >= pipAr.manualPipAt);
                        boolean isCir = brWins
                            ? (brC.isCircle || "pip-circle".equals(ovArLay))
                            : ((pipAr != null && ("pip-circle".equals(pipAr.layout) || pipAr.isCircle)) || (brC != null && brC.isCircle) || "pip-circle".equals(ovArLay));
                        double rawBoxSc = brWins ? (brC.pipBoxScale > 0 ? brC.pipBoxScale : 1.0)
                            : ((pipAr != null && Math.abs(pipAr.pipBoxScale - 1.0) > 0.01) ? pipAr.pipBoxScale
                            : (brC != null && Math.abs(brC.pipBoxScale - 1.0) > 0.01 ? brC.pipBoxScale : (pipAr != null ? pipAr.scale : 1.0)));
                        float pipAnimSc = (float) (0.86 + 0.14 * pipAlpha);
                        float boxSc = (float) Math.max(0.55, Math.min(1.75, rawBoxSc)) * pipAnimSc;
                        boolean isLand = w > h;
                        float pipW = w * (isLand ? 0.19f : 0.27f) * boxSc;
                        float maxPipH = h * (isLand ? 0.38f : 0.32f) * boxSc;
                        float pipH = isCir ? pipW : Math.min(maxPipH, isLand ? (pipW * 0.90f) : (pipW * 1.18f));
                        if (isCir) { float d = Math.min(pipW, maxPipH); pipW = d; pipH = d; }
                        float defPx = isLand ? (w - pipW - w * 0.035f) : (w - pipW - w * 0.08f);
                        float defPy = isLand ? (h - pipH - h * 0.06f) : (h * 0.095f);
                        double effPipX = brWins ? (brC.pipX >= 0 ? brC.pipX : (brC.manualPos ? brC.xPct : (pipAr != null && pipAr.pipX >= 0 ? pipAr.pipX : -1.0)))
                            : ((pipAr != null && pipAr.pipX >= 0) ? pipAr.pipX : (brC != null && brC.pipX >= 0 ? brC.pipX : (brC != null && brC.manualPos ? brC.xPct : -1.0)));
                        double effPipY = brWins ? (brC.pipY >= 0 ? brC.pipY : (brC.manualPos ? brC.yPct : (pipAr != null && pipAr.pipY >= 0 ? pipAr.pipY : -1.0)))
                            : ((pipAr != null && pipAr.pipY >= 0) ? pipAr.pipY : (brC != null && brC.pipY >= 0 ? brC.pipY : (brC != null && brC.manualPos ? brC.yPct : -1.0)));
                        float px = effPipX >= 0 ? (float)(effPipX * w - pipW * 0.5f) : defPx;
                        float pyTop = effPipY >= 0 ? (float)(effPipY * h - pipH * 0.5f) : defPy;
                        float pipSlideDx = (activeBr != null) ? brDx : ((activeBrImg != null) ? brImgDx : 0f);
                        float pipSlideDy = (activeBr != null) ? brDy : ((activeBrImg != null) ? brImgDy : 0f);
                        float glL = (px / w) * 2f - 1f + pipSlideDx;
                        float glR = ((px + pipW) / w) * 2f - 1f + pipSlideDx;
                        float glT = 1f - (pyTop / h) * 2f + pipSlideDy;
                        float glB = 1f - ((pyTop + pipH) / h) * 2f + pipSlideDy;
                        float cornerPx = isCir ? (pipW * 0.5f) : Math.max(12f, w * 0.028f);
                        float bwRaw = brWins ? ((brC != null && brC.pipBorderWidth >= 0) ? (float) brC.pipBorderWidth : (pipAr != null ? (float) pipAr.pipBorderWidth : 2.5f)) : ((pipAr != null && pipAr.manualPip && pipAr.pipBorderWidth >= 0) ? (float) pipAr.pipBorderWidth : ((brC != null && brC.pipBorderWidth >= 0) ? (float) brC.pipBorderWidth : (pipAr != null ? (float) pipAr.pipBorderWidth : 2.5f)));
                        float borderPx = bwRaw <= 0f ? 0f : Math.max(1.5f, bwRaw * (w / 360f));
                        ClipSeg pipClip = new ClipSeg();
                        if (pipAr != null) {
                            pipClip.opacity = pipAr.opacity > 0 ? pipAr.opacity : 1.0;
                            pipClip.pipInnerX = pipAr.pipInnerX; pipClip.pipInnerY = pipAr.pipInnerY;
                            pipClip.pipInnerZoom = pipAr.pipInnerZoom; pipClip.pipBorderColor = pipAr.pipBorderColor;
                            pipClip.bright = pipAr.bright; pipClip.contrast = pipAr.contrast;
                            pipClip.sat = pipAr.sat; pipClip.warm = pipAr.warm; pipClip.gray = pipAr.gray;
                            pipClip.flipH = pipAr.flipH; pipClip.rotate = pipAr.rotate;
                        } else {
                            pipClip.opacity = 1.0;
                            pipClip.bright = 1; pipClip.contrast = 1; pipClip.sat = 1;
                            pipClip.pipInnerX = 0.5; pipClip.pipInnerY = -1; pipClip.pipInnerZoom = 1; pipClip.pipBorderColor = "#ffffff";
                        }
                        if (brC != null) {
                            if (brWins) {
                                pipClip.pipInnerZoom = brC.pipInnerZoom;
                                pipClip.pipInnerX = brC.pipInnerX;
                                if (brC.pipInnerY >= 0) pipClip.pipInnerY = brC.pipInnerY;
                                if (brC.pipBorderColor != null && !brC.pipBorderColor.isEmpty()) pipClip.pipBorderColor = brC.pipBorderColor;
                            } else {
                                if (!(pipAr != null && pipAr.manualPip)) {
                                    if (Math.abs(brC.pipInnerZoom - 1.0) > 0.01 && Math.abs(pipClip.pipInnerZoom - 1.0) <= 0.01) pipClip.pipInnerZoom = brC.pipInnerZoom;
                                    if (Math.abs(brC.pipInnerX - 0.5) > 0.02 && Math.abs(pipClip.pipInnerX - 0.5) <= 0.02) pipClip.pipInnerX = brC.pipInnerX;
                                    if (brC.pipInnerY >= 0 && pipClip.pipInnerY < 0) pipClip.pipInnerY = brC.pipInnerY;
                                    if (brC.pipBorderColor != null && !brC.pipBorderColor.isEmpty()) pipClip.pipBorderColor = brC.pipBorderColor;
                                }
                            }
                        }
                        drawOesQuad(progOes, fb, arDec, new float[]{glL, glB, glR, glT}, pipClip, (int) pipW, (int) pipH, 0.12f, cornerPx, borderPx, 1.0f, true, pipAlpha);
                    }
                    }

                    if (topProgBar && totalFrames > 1) {
                        int barH = Math.max(4, h / 220);
                        int barW = Math.max(2, (int) Math.round(w * ((fIdx + 1) / (double) totalFrames)));
                        GLES20.glEnable(GLES20.GL_SCISSOR_TEST);
                        GLES20.glScissor(0, h - barH, w, barH);
                        GLES20.glClearColor(1f, 1f, 1f, 0.18f);
                        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                        GLES20.glScissor(0, h - barH, barW, barH);
                        GLES20.glClearColor(0.13f, 0.95f, 1f, 1f);
                        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
                        GLES20.glDisable(GLES20.GL_SCISSOR_TEST);
                    }

                    EGLExt.eglPresentationTimeANDROID(eglDisplay, eglSurface, Math.round((fIdx * 1_000_000_000.0) / fps));
                    EGL14.eglSwapBuffers(eglDisplay, eglSurface);

                    // Drain video encoder (with light periodic wait to prevent backpressure drops on long exports)
                    int drainIter = 0;
                    while (true) {
                        long dTimeout = (drainIter == 0) ? 1000L : 0L;
                        drainIter++;
                        int outIdx = vEnc.dequeueOutputBuffer(vInfo, dTimeout);
                        if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            vOutFmt = vEnc.getOutputFormat();
                            vTrack = muxer.addTrack(vOutFmt);
                            if (hasAudio && aOutFmt != null) aTrack = muxer.addTrack(aOutFmt);
                            muxer.start();
                            muxerStarted = true;
                        } else if (outIdx >= 0) {
                            if ((vInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && vInfo.size > 0 && muxerStarted) {
                                ByteBuffer ob = vEnc.getOutputBuffer(outIdx);
                                ob.position(vInfo.offset);
                                ob.limit(vInfo.offset + vInfo.size);
                                while (aTrack >= 0 && hasNextAac && nextAacInfo.presentationTimeUs <= vInfo.presentationTimeUs) {
                                    muxer.writeSampleData(aTrack, ByteBuffer.wrap(nextAacBuf, 0, nextAacInfo.size), nextAacInfo);
                                    if (aacReadIdx < aacTotalPkts && aacDis != null) {
                                        int nSz = aacDis.readInt();
                                        long nPts = aacDis.readLong();
                                        int nFlags = aacDis.readInt();
                                        if (nSz > nextAacBuf.length) nextAacBuf = new byte[nSz];
                                        aacDis.readFully(nextAacBuf, 0, nSz);
                                        nextAacInfo.set(0, nSz, nPts, nFlags);
                                        aacReadIdx++;
                                    } else {
                                        hasNextAac = false;
                                    }
                                }
                                muxer.writeSampleData(vTrack, ob, vInfo);
                            }
                            vEnc.releaseOutputBuffer(outIdx, false);
                        } else {
                            break;
                        }
                    }

                    if (fIdx % 8 == 0 || fIdx == totalFrames - 1) {
                        JSObject prog = new JSObject();
                        prog.put("stage", "gpu-frame-loop");
                        prog.put("frame", fIdx + 1);
                        prog.put("total", totalFrames);
                        prog.put("engine", activeEngine);
                        prog.put("stale", arDec.staleFrameCount);
                        prog.put("srcFps", arDec.srcFps);
                        prog.put("dup", arDec.dupFrameCount);
                        prog.put("skip", arDec.skipFrameCount);
                        prog.put("pct", Math.min(99, (int) Math.round(((fIdx + 1) * 100.0) / totalFrames)));
                        notifyListeners("exportProgress", prog);
                    }
                }

                // Signal EOS to video encoder (skip drain if cancelled)
                final boolean runAborted = cancelled || activeRunId.get() != myRunId;
                if (!runAborted) {
                stage[0] = "muxer-finalize";
                vEnc.signalEndOfInputStream();
                boolean vDone = false;
                int eosTryAgain = 0;
                while (!vDone && !cancelled && eosTryAgain < 80) {
                    int outIdx = vEnc.dequeueOutputBuffer(vInfo, 10000);
                    if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        eosTryAgain = 0;
                        if (!muxerStarted) {
                            vOutFmt = vEnc.getOutputFormat();
                            vTrack = muxer.addTrack(vOutFmt);
                            if (hasAudio && aOutFmt != null) aTrack = muxer.addTrack(aOutFmt);
                            muxer.start();
                            muxerStarted = true;
                        }
                    } else if (outIdx >= 0) {
                        eosTryAgain = 0;
                        if ((vInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) vDone = true;
                        if ((vInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && vInfo.size > 0 && muxerStarted) {
                            ByteBuffer ob = vEnc.getOutputBuffer(outIdx);
                            ob.position(vInfo.offset);
                            ob.limit(vInfo.offset + vInfo.size);
                            muxer.writeSampleData(vTrack, ob, vInfo);
                        }
                        vEnc.releaseOutputBuffer(outIdx, false);
                    } else if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) {
                        eosTryAgain++;
                    }
                }

                if (muxerStarted && !cancelled) {
                    while (aTrack >= 0 && hasNextAac && !cancelled) {
                        muxer.writeSampleData(aTrack, ByteBuffer.wrap(nextAacBuf, 0, nextAacInfo.size), nextAacInfo);
                        if (aacReadIdx < aacTotalPkts && aacDis != null) {
                            int nSz = aacDis.readInt();
                            long nPts = aacDis.readLong();
                            int nFlags = aacDis.readInt();
                            if (nSz > nextAacBuf.length) nextAacBuf = new byte[nSz];
                            aacDis.readFully(nextAacBuf, 0, nSz);
                            nextAacInfo.set(0, nSz, nPts, nFlags);
                            aacReadIdx++;
                        } else {
                            hasNextAac = false;
                        }
                    }
                }
                }

                if (cancelled || activeRunId.get() != myRunId) {
                    try { if (outFile.exists()) outFile.delete(); } catch (Exception ignored) {}
                    call.reject("Export cancelled");
                } else {
                    JSObject ret = new JSObject();
                    ret.put("outPath", outPath);
                    ret.put("size", outFile.length());
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("GpuExport [" + stage[0] + "] failed: " + e.getClass().getSimpleName() + ": " + e.getMessage(), e);
            } finally {
                if (aacDos != null) { try { aacDos.close(); } catch (Exception ignored) {} }
                if (aacDis != null) { try { aacDis.close(); } catch (Exception ignored) {} }
                if (aacTmpFile != null && aacTmpFile.exists()) { try { aacTmpFile.delete(); } catch (Exception ignored) {} }
                if (arPcmTmp != null && arPcmTmp.exists()) { try { arPcmTmp.delete(); } catch (Exception ignored) {} }
                activeMatteOn = false;
                activeMatteArDec = null;
                activeMatteDec = null;
                activeProgOes = 0;
                activeProgOesMatte = 0;
                activeProgStudioBg = 0;
                activeBgImgTex = 0;
                activeBgImgW = 0;
                activeBgImgH = 0;
                if (matteDec != null) { try { matteDec.release(); } catch (Exception ignored) {} }
                if (studioBgImgTex != 0) { try { GLES20.glDeleteTextures(1, new int[]{studioBgImgTex}, 0); } catch (Exception ignored) {} }
                arDec.release();
                if (brDec != null) brDec.release();
                if (ovTexId != 0) { try { GLES20.glDeleteTextures(1, new int[]{ovTexId}, 0); } catch (Exception ignored) {} }
                if (activeRunId.get() == myRunId) stopLiveOvServer();
                if (brImgTexId != 0) { try { GLES20.glDeleteTextures(1, new int[]{brImgTexId}, 0); } catch (Exception ignored) {} }
                if (fboTexIds[0] != 0 || fboTexIds[1] != 0) { try { GLES20.glDeleteTextures(2, fboTexIds, 0); } catch (Exception ignored) {} }
                if (fboIds[0] != 0 || fboIds[1] != 0) { try { GLES20.glDeleteFramebuffers(2, fboIds, 0); } catch (Exception ignored) {} }
                if (freezeFboArr[0] != 0) { try { GLES20.glDeleteFramebuffers(1, freezeFboArr, 0); } catch (Exception ignored) {} }
                if (freezeTexArr[0] != 0) { try { GLES20.glDeleteTextures(1, freezeTexArr, 0); } catch (Exception ignored) {} }
                if (arBlendFbo[0] != 0 || arBlendFbo[1] != 0) { try { GLES20.glDeleteFramebuffers(2, arBlendFbo, 0); } catch (Exception ignored) {} }
                if (arBlendTex[0] != 0 || arBlendTex[1] != 0) { try { GLES20.glDeleteTextures(2, arBlendTex, 0); } catch (Exception ignored) {} }
                if (rifeTexArr[0] != 0) { try { GLES20.glDeleteTextures(1, rifeTexArr, 0); } catch (Exception ignored) {} }
                if (vEnc != null) { try { vEnc.stop(); vEnc.release(); } catch (Exception ignored) {} }
                if (aEnc != null) { try { aEnc.stop(); aEnc.release(); } catch (Exception ignored) {} }
                if (muxer != null) { try { muxer.stop(); muxer.release(); } catch (Exception ignored) {} }
                if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
                    EGL14.eglMakeCurrent(eglDisplay, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
                    if (eglSurface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(eglDisplay, eglSurface);
                    if (eglContext != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(eglDisplay, eglContext);
                    EGL14.eglTerminate(eglDisplay);
                }
            }
        });
    }

    private float[] applyArPos(float[] rect, ClipSeg clip) {
        if (clip == null || clip.splitInnerX >= 0 || clip.splitInnerY >= 0 || (clip.layout != null && clip.layout.startsWith("split-"))) return rect;
        if (!clip.manualPos && Math.abs(clip.xPct - 0.5) <= 0.06 && Math.abs(clip.yPct - 0.5) <= 0.06) return rect;
        float dx = (float) ((clip.xPct - 0.5) * 2.0);
        float dy = (float) (-(clip.yPct - 0.5) * 2.0);
        return new float[]{rect[0] + dx, rect[1] + dy, rect[2] + dx, rect[3] + dy};
    }

    private float getClipCornerPx(ClipSeg clip, int w, int h) {
        if (clip == null || clip.mask == null) return 0f;
        if ("circle".equals(clip.mask)) return Math.min(w, h) * 0.5f;
        if ("rounded".equals(clip.mask)) return Math.min(w, h) * 0.14f;
        if ("pill".equals(clip.mask)) return Math.min(w, h) * 0.5f;
        return 0f;
    }

    private float[] parseHexRgb(String hex) {
        try {
            String h = (hex == null ? "#ffffff" : hex).replace("#", "");
            int v = (int) Long.parseLong(h, 16);
            return new float[]{((v >> 16) & 255) / 255f, ((v >> 8) & 255) / 255f, (v & 255) / 255f};
        } catch (Exception e) {
            return new float[]{1f, 1f, 1f};
        }
    }

    private void drawOesQuad(int prog, FloatBuffer fb, VideoDecoderHelper dec, float[] rect, ClipSeg clip, int boxW, int boxH, float yBias, float cornerPx, float borderPx, float camSc, boolean isPip, float extraOpacity) {
        drawOesQuadEx(prog, fb, dec, rect, clip, boxW, boxH, 0.5f, yBias, cornerPx, borderPx, camSc, isPip, extraOpacity);
    }

    private void drawStudioBgQuad(FloatBuffer fb, float[] rect, int boxW, int boxH) {
        if (activeProgStudioBg == 0) return;
        GLES20.glUseProgram(activeProgStudioBg);
        fb.position(0);
        int aPos = GLES20.glGetAttribLocation(activeProgStudioBg, "aPos");
        int aTex = GLES20.glGetAttribLocation(activeProgStudioBg, "aTex");
        GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, fb);
        fb.position(2);
        GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 16, fb);
        GLES20.glUniform4f(GLES20.glGetUniformLocation(activeProgStudioBg, "uRect"), rect[0], rect[1], rect[2], rect[3]);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(activeProgStudioBg, "uBgMode"), activeBgModeCode);
        GLES20.glUniform3f(GLES20.glGetUniformLocation(activeProgStudioBg, "uBg1"), activeBgRgb1[0], activeBgRgb1[1], activeBgRgb1[2]);
        GLES20.glUniform3f(GLES20.glGetUniformLocation(activeProgStudioBg, "uBg2"), activeBgRgb2[0], activeBgRgb2[1], activeBgRgb2[2]);
        boolean hasImg = (activeBgModeCode == 2 && activeBgImgTex != 0 && activeBgImgW > 0 && activeBgImgH > 0);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(activeProgStudioBg, "uHasBgTex"), hasImg ? 1 : 0);
        float bcw = 1f, bch = 1f, bcx = 0f, bcy = 0f;
        if (hasImg) {
            float ir = (float) activeBgImgW / Math.max(1, activeBgImgH);
            float dr = (float) Math.max(1, boxW) / Math.max(1, boxH);
            if (ir > dr) { bcw = dr / ir; bcx = (1f - bcw) * 0.5f; }
            else if (ir < dr) { bch = ir / dr; bcy = (1f - bch) * 0.5f; }
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, activeBgImgTex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(activeProgStudioBg, "uBgTex"), 0);
        }
        GLES20.glUniform4f(GLES20.glGetUniformLocation(activeProgStudioBg, "uBgCrop"), bcx, bcy, bcw, bch);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
    }

    private void drawOesQuadEx(int prog, FloatBuffer fb, VideoDecoderHelper dec, float[] rect, ClipSeg clip, int boxW, int boxH, float xBiasIn, float yBias, float cornerPx, float borderPx, float camSc, boolean isPip, float extraOpacity) {
        final boolean useMatte = (activeMatteOn && dec == activeMatteArDec && prog == activeProgOes && activeProgOesMatte != 0 && activeMatteDec != null);
        if (useMatte) {
            drawStudioBgQuad(fb, rect, boxW, boxH);
            prog = activeProgOesMatte;
            GLES20.glEnable(GLES20.GL_BLEND);
            GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA);
        }
        GLES20.glUseProgram(prog);
        fb.position(0);
        int aPos = GLES20.glGetAttribLocation(prog, "aPos");
        int aTex = GLES20.glGetAttribLocation(prog, "aTex");
        GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, fb);
        fb.position(2);
        GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 16, fb);

        float vRatio = (float) dec.vidW / Math.max(1, dec.vidH);
        float dRatio = (float) boxW / Math.max(1, boxH);
        float cw = 1f, ch = 1f, cx = 0f, cy = 0f;
        boolean isLandSrcPip = isPip && boxW >= boxH * 0.95f && dec.vidW > dec.vidH;
        float defPipInY = isLandSrcPip ? 0.48f : 0.22f;
        float defPipZoom = isLandSrcPip ? 1.55f : 1.0f;
        float effPipInY = (clip != null && clip.pipInnerY >= 0) ? (float) clip.pipInnerY : defPipInY;
        float xBias = isPip && clip != null ? (float) Math.max(0.0, Math.min(1.0, clip.pipInnerX)) : xBiasIn;
        float effYBias = isPip ? (float) Math.max(0.0, Math.min(1.0, 1.0 - effPipInY)) : (1.0f - yBias);
        if (vRatio > dRatio) { cw = dRatio / vRatio; cx = (1f - cw) * xBias; }
        else if (vRatio < dRatio) { ch = vRatio / dRatio; cy = (1f - ch) * effYBias; }
        float sc = isPip
            ? (clip != null && clip.pipInnerZoom >= 1.0 ? (float) clip.pipInnerZoom : defPipZoom)
            : ((clip != null ? (float) Math.max(1.0, clip.scale) : 1f) * camSc);
        if (sc > 1.001f) {
            float ncw = cw / sc, nch = ch / sc;
            cx += (cw - ncw) * xBias;
            cy += (ch - nch) * effYBias;
            cw = ncw; ch = nch;
        }
        if (clip != null && (clip.cropL > 0 || clip.cropR > 0 || clip.cropT > 0 || clip.cropB > 0)) {
            float cl = (float)(clip.cropL / 100.0), cr = (float)(clip.cropR / 100.0);
            float ct = (float)(clip.cropT / 100.0), cb = (float)(clip.cropB / 100.0);
            cx += cw * cl; cy += ch * cb;
            cw = Math.max(0.02f, cw * (1f - cl - cr));
            ch = Math.max(0.02f, ch * (1f - ct - cb));
        }

        float[] bRgb = parseHexRgb(clip != null ? clip.pipBorderColor : "#ffffff");
        GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uSTMatrix"), 1, false, dec.stMatrix, 0);
        GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uRect"), rect[0], rect[1], rect[2], rect[3]);
        GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uCrop"), cx, cy, cw, ch);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uFlipH"), (clip != null && clip.flipH) ? 1f : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uRotRad"), clip != null ? (float) Math.toRadians(clip.rotate) : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uBright"), clip != null ? (float) clip.bright : 1f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uContrast"), clip != null ? (float) clip.contrast : 1f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSat"), clip != null ? (float) clip.sat : 1f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGray"), clip != null ? (float) clip.gray : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uWarm"), clip != null ? (float) clip.warm : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uOpacity"), (clip != null ? (float) clip.opacity : 1f) * extraOpacity);
        GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uBoxPx"), (float) Math.max(2, boxW), (float) Math.max(2, boxH));
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uCornerPx"), cornerPx);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uBorderPx"), borderPx);
        GLES20.glUniform3f(GLES20.glGetUniformLocation(prog, "uBorderClr"), bRgb[0], bRgb[1], bRgb[2]);

        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, dec.texId);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTex"), 0);
        if (useMatte) {
            GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, activeMatteDec.texId);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uMatteTex"), 1);
            GLES20.glUniform3f(GLES20.glGetUniformLocation(prog, "uWallRgb"), activeWallRgb[0], activeWallRgb[1], activeWallRgb[2]);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        }
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
    }

    private void drawImgQuad(int prog, FloatBuffer fb, int texId, int imgW, int imgH, float[] rect, ClipSeg clip, int boxW, int boxH, float xBias, float yBias, float cornerPx, float borderPx, float camSc, float extraOpacity) {
        GLES20.glUseProgram(prog);
        fb.position(0);
        int aPos = GLES20.glGetAttribLocation(prog, "aPos");
        int aTex = GLES20.glGetAttribLocation(prog, "aTex");
        GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, fb);
        fb.position(2);
        GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 16, fb);

        float vRatio = (float) Math.max(1, imgW) / Math.max(1, imgH);
        float dRatio = (float) Math.max(1, boxW) / Math.max(1, boxH);
        float cw = 1f, ch = 1f, cx = 0f, cy = 0f;
        float xb = Math.max(0f, Math.min(1f, xBias));
        float yb = Math.max(0f, Math.min(1f, yBias));
        if (vRatio > dRatio) { cw = dRatio / vRatio; cx = (1f - cw) * xb; }
        else if (vRatio < dRatio) { ch = vRatio / dRatio; cy = (1f - ch) * yb; }
        float sc = (clip != null ? (float) Math.max(1.0, clip.scale) : 1f) * camSc;
        if (sc > 1.001f) {
            float ncw = cw / sc, nch = ch / sc;
            cx += (cw - ncw) * xb;
            cy += (ch - nch) * yb;
            cw = ncw; ch = nch;
        }
        if (clip != null && (clip.cropL > 0 || clip.cropR > 0 || clip.cropT > 0 || clip.cropB > 0)) {
            float cl = (float)(clip.cropL / 100.0), cr = (float)(clip.cropR / 100.0);
            float ct = (float)(clip.cropT / 100.0), cb = (float)(clip.cropB / 100.0);
            cx += cw * cl; cy += ch * cb;
            cw = Math.max(0.02f, cw * (1f - cl - cr));
            ch = Math.max(0.02f, ch * (1f - ct - cb));
        }

        float[] bRgb = parseHexRgb(clip != null ? clip.pipBorderColor : "#ffffff");
        GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uRect"), rect[0], rect[1], rect[2], rect[3]);
        GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uCrop"), cx, cy, cw, ch);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uFlipH"), (clip != null && clip.flipH) ? 1f : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uRotRad"), clip != null ? (float) Math.toRadians(clip.rotate) : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uBright"), clip != null ? (float) clip.bright : 1f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uContrast"), clip != null ? (float) clip.contrast : 1f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSat"), clip != null ? (float) clip.sat : 1f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uGray"), clip != null ? (float) clip.gray : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uWarm"), clip != null ? (float) clip.warm : 0f);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uOpacity"), (clip != null ? (float) clip.opacity : 1f) * extraOpacity);
        GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uBoxPx"), (float) Math.max(2, boxW), (float) Math.max(2, boxH));
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uCornerPx"), cornerPx);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uBorderPx"), borderPx);
        GLES20.glUniform3f(GLES20.glGetUniformLocation(prog, "uBorderClr"), bRgb[0], bRgb[1], bRgb[2]);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texId);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTex"), 0);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
    }

    private void drawBlendOverlay(int prog, FloatBuffer fb, int texA, int texB, float alpha, int outW, int outH) {
        GLES20.glUseProgram(prog);
        int aPos = GLES20.glGetAttribLocation(prog, "aPos");
        int aTex = GLES20.glGetAttribLocation(prog, "aTex");
        fb.position(0);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, fb);
        GLES20.glEnableVertexAttribArray(aPos);
        fb.position(2);
        GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 16, fb);
        GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texA);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTexA"), 0);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texB);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTexB"), 1);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uAlpha"), Math.max(0f, Math.min(1f, alpha)));
        GLES20.glUniform2f(GLES20.glGetUniformLocation(prog, "uTexel"), 1f / Math.max(1f, (float) outW), 1f / Math.max(1f, (float) outH));
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glDisableVertexAttribArray(aPos);
        GLES20.glDisableVertexAttribArray(aTex);
    }

    private void draw2dOverlay(int prog, FloatBuffer fb, int texId) {
        GLES20.glUseProgram(prog);
        fb.position(0);
        int aPos = GLES20.glGetAttribLocation(prog, "aPos");
        int aTex = GLES20.glGetAttribLocation(prog, "aTex");
        GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, fb);
        fb.position(2);
        GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 16, fb);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texId);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTex"), 0);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
    }

    private void drawTransQuad(int prog, FloatBuffer fb, int texId, float[] rect, float alpha) {
        GLES20.glUseProgram(prog);
        fb.position(0);
        int aPos = GLES20.glGetAttribLocation(prog, "aPos");
        int aTex = GLES20.glGetAttribLocation(prog, "aTex");
        GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, fb);
        fb.position(2);
        GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 16, fb);
        GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uRect"), rect[0], rect[1], rect[2], rect[3]);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uAlpha"), alpha);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texId);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTex"), 0);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
    }

    private int mapGlTransMode(String tr) {
        if (tr == null) return 0;
        switch (tr) {
            case "slide":
            case "slide-right": return 1;
            case "whip-pan": return 2;
            case "slide-left": return 3;
            case "slide-up": return 4;
            case "slide-down": return 5;
            case "zoom":
            case "zoom-in": return 6;
            case "spin-zoom": return 7;
            case "iris-circle": return 8;
            case "curtain": return 9;
            case "paper-roll": return 10;
            case "film-roll": return 11;
            case "paper-cut": return 12;
            case "glitch": return 13;
            case "blur-in": return 14;
            case "flash":
            case "light-leak": return 15;
            case "bw-fade": return 16;
            case "cross-zoom":
            case "zoom-blur": return 17;
            case "film-burn": return 18;
            case "rgb-split": return 19;
            case "luma-dissolve": return 20;
            case "whip-up": return 21;
            case "cube-flip": return 22;
            default: return 0;
        }
    }

    private void drawGlTransQuad(int prog, FloatBuffer fb, int texA, int texB, float progress, float dir, int mode) {
        GLES20.glUseProgram(prog);
        fb.position(0);
        int aPos = GLES20.glGetAttribLocation(prog, "aPos");
        int aTex = GLES20.glGetAttribLocation(prog, "aTex");
        GLES20.glEnableVertexAttribArray(aPos);
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, fb);
        fb.position(2);
        GLES20.glEnableVertexAttribArray(aTex);
        GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 16, fb);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texA);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTexA"), 0);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texB);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uTexB"), 1);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uProg"), progress);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uDir"), dir);
        GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uMode"), mode);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
    }

    private int buildProgram(String vsSrc, String fsSrc) {
        int vs = GLES20.glCreateShader(GLES20.GL_VERTEX_SHADER);
        GLES20.glShaderSource(vs, vsSrc); GLES20.glCompileShader(vs);
        int fs = GLES20.glCreateShader(GLES20.GL_FRAGMENT_SHADER);
        GLES20.glShaderSource(fs, fsSrc); GLES20.glCompileShader(fs);
        int p = GLES20.glCreateProgram();
        GLES20.glAttachShader(p, vs); GLES20.glAttachShader(p, fs); GLES20.glLinkProgram(p);
        return p;
    }

    private List<ClipSeg> parseClips(String js) throws Exception {
        JSONArray arr = new JSONArray(js);
        List<ClipSeg> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            ClipSeg c = new ClipSeg();
            c.start = o.optDouble("start", 0); c.end = o.optDouble("end", 1);
            c.speed = o.optDouble("speed", 1); c.volume = o.optDouble("volume", 1.0); c.scale = o.optDouble("scale", 1);
            c.opacity = o.optDouble("opacity", 1); c.bright = o.optDouble("bright", 1);
            c.contrast = o.optDouble("contrast", 1); c.sat = o.optDouble("sat", 1);
            c.warm = o.optDouble("warm", 0); c.gray = o.optDouble("gray", 0);
            c.layout = o.optString("layout", "auto");
            c.mask = o.optString("mask", "none");
            c.transition = o.optString("transition", "cut");
            c.xPct = o.optDouble("xPct", 0.5); c.yPct = o.optDouble("yPct", 0.5);
            c.splitInnerX = o.optDouble("splitInnerX", -1.0); c.splitInnerY = o.optDouble("splitInnerY", -1.0);
            c.splitInnerZoom = o.optDouble("splitInnerZoom", 1.0);
            c.manualPos = o.optBoolean("manualPos", false);
            c.manualPip = o.optBoolean("manualPip", false);
            c.manualPipAt = o.optLong("manualPipAt", 0L);
            c.isGap = o.optBoolean("isGap", false);
            c.gapDur = Math.max(0.0, o.optDouble("gapDur", 0.0));
            c.holdFrame = o.optBoolean("holdFrame", false);
            c.pipX = o.optDouble("pipX", -1.0); c.pipY = o.optDouble("pipY", -1.0);
            c.pipBoxScale = o.optDouble("pipBoxScale", 1.0);
            c.pipInnerZoom = o.optDouble("pipInnerZoom", 1.0);
            c.pipInnerX = o.optDouble("pipInnerX", 0.5); c.pipInnerY = o.optDouble("pipInnerY", -1.0);
            c.pipBorderColor = o.optString("pipBorderColor", "#ffffff");
            c.pipBorderWidth = o.optDouble("pipBorderWidth", 2.5);
            c.cropT = o.optDouble("cropT", 0); c.cropB = o.optDouble("cropB", 0);
            c.cropL = o.optDouble("cropL", 0); c.cropR = o.optDouble("cropR", 0);
            c.flipH = o.optBoolean("flipH", false); c.rotate = o.optDouble("rotate", 0);
            c.isCircle = o.optBoolean("isCircle", false);
            out.add(c);
        }
        return out;
    }

    private List<CamSeg> parseCams(String js) throws Exception {
        JSONArray arr = new JSONArray(js);
        List<CamSeg> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            CamSeg cm = new CamSeg();
            cm.start = o.optDouble("start", 0); cm.end = o.optDouble("end", 0);
            cm.intensity = o.optDouble("intensity", 1.12);
            cm.effect = o.optString("effect", "push-in");
            out.add(cm);
        }
        return out;
    }

    private float getCameraScaleAt(List<CamSeg> cams, double t) {
        for (CamSeg c : cams) {
            if (t >= c.start && t <= c.end) {
                double dur = Math.max(0.05, c.end - c.start);
                double p = Math.max(0.0, Math.min(1.0, (t - c.start) / dur));
                double smoothP = p * p * (3.0 - 2.0 * p);
                double maxSc = Math.max(1.0, Math.min(1.35, c.intensity));
                if ("static".equals(c.effect)) return 1.0f;
                if ("punch-in".equals(c.effect)) {
                    double inT = Math.min(0.38, dur * 0.45);
                    double ease = inT > 0.0 ? Math.min(1.0, (t - c.start) / inT) : 1.0;
                    double tailT = Math.min(0.24, dur * 0.25);
                    double rem = Math.max(0.0, c.end - t);
                    double tail = (tailT > 0.0 && rem < tailT) ? (rem / tailT) * (rem / tailT) * (3.0 - 2.0 * (rem / tailT)) : 1.0;
                    return (float) (1.0 + (maxSc - 1.0) * (1.0 - Math.pow(1.0 - ease, 4)) * tail);
                }
                if ("punch-out".equals(c.effect)) {
                    double outSc = maxSc > 1.02 ? maxSc : 1.12;
                    double inT = Math.min(0.42, dur * 0.55);
                    double ease = inT > 0.0 ? Math.min(1.0, (t - c.start) / inT) : 1.0;
                    return (float) (outSc - (outSc - 1.0) * (1.0 - Math.pow(1.0 - ease, 4)));
                }
                if ("pull-out".equals(c.effect) || "zoom-out".equals(c.effect)) {
                    double outSc = maxSc > 1.02 ? maxSc : 1.12;
                    return (float) (outSc - (outSc - 1.0) * smoothP);
                }
                return (float) (1.0 + (maxSc - 1.0) * smoothP);
            }
        }
        return 1.0f;
    }

    private List<OverlaySeg> parseOverlays(String js) throws Exception {
        JSONArray arr = new JSONArray(js);
        List<OverlaySeg> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            OverlaySeg ov = new OverlaySeg();
            ov.start = o.optDouble("start", 0); ov.end = o.optDouble("end", 0);
            ov.path = o.optString("path", "");
            ov.midSrcT = o.optDouble("midSrcT", -1.0);
            ov.arLayout = o.optString("arLayout", "auto");
            ov.arDx = o.optDouble("arDx", 0.0);
            ov.arDy = o.optDouble("arDy", 0.0);
            ov.arZoom = o.optDouble("arZoom", 1.0);
            ov.arTrans = o.optBoolean("arTrans", false);
            ov.pipAlpha = o.optDouble("pipAlpha", 1.0);
            JSONObject po = o.optJSONObject("pipClip");
            if (po != null) {
                ClipSeg pc = new ClipSeg();
                pc.pipBoxScale = po.optDouble("pipBoxScale", 1.0);
                pc.pipInnerZoom = po.optDouble("pipInnerZoom", 1.0);
                pc.pipInnerX = po.optDouble("pipInnerX", 0.5);
                pc.pipInnerY = po.optDouble("pipInnerY", -1.0);
                pc.pipX = po.optDouble("pipX", -1.0);
                pc.pipY = po.optDouble("pipY", -1.0);
                pc.xPct = po.optDouble("xPct", 0.5);
                pc.yPct = po.optDouble("yPct", 0.5);
                pc.manualPos = po.optBoolean("manualPos", false);
                pc.manualPip = po.optBoolean("manualPip", false);
                pc.manualPipAt = po.optLong("manualPipAt", 0L);
                pc.pipBorderColor = po.optString("pipBorderColor", "");
                pc.pipBorderWidth = po.optDouble("pipBorderWidth", -1.0);
                pc.isCircle = po.optBoolean("isCircle", false);
                ov.pipClip = pc;
            }
            out.add(ov);
        }
        return out;
    }

    private List<BrollVidSeg> parseBrollVids(String js) throws Exception {
        JSONArray arr = new JSONArray(js);
        List<BrollVidSeg> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            BrollVidSeg b = new BrollVidSeg();
            b.start = o.optDouble("start", 0); b.end = o.optDouble("end", 0);
            b.speed = o.optDouble("speed", 1); b.inPoint = o.optDouble("inPoint", 0);
            b.path = o.optString("path", ""); b.layout = o.optString("layout", "fullscreen");
            b.transition = o.optString("transition", "fade"); b.opacity = o.optDouble("opacity", 1.0);
            b.fit = o.optString("fit", "cover");
            ClipSeg c = new ClipSeg();
            c.scale = o.optDouble("scale", 1.0); c.opacity = b.opacity;
            c.bright = o.optDouble("bright", 1.0); c.contrast = o.optDouble("contrast", 1.0);
            c.sat = o.optDouble("sat", 1.0); c.warm = o.optDouble("warm", 0.0); c.gray = o.optDouble("gray", 0.0);
            c.xPct = o.optDouble("xPct", 0.5); c.yPct = o.optDouble("yPct", 0.5);
            c.manualPos = o.optBoolean("manualPos", false);
            c.manualPip = o.optBoolean("manualPip", false);
            c.manualPipAt = o.optLong("manualPipAt", 0L);
            c.splitInnerX = o.optDouble("splitInnerX", -1.0); c.splitInnerY = o.optDouble("splitInnerY", -1.0);
            c.splitInnerZoom = o.optDouble("splitInnerZoom", 1.0);
            c.pipX = o.optDouble("pipX", -1.0); c.pipY = o.optDouble("pipY", -1.0);
            c.pipBoxScale = o.optDouble("pipBoxScale", 1.0); c.pipInnerZoom = o.optDouble("pipInnerZoom", 1.0);
            c.pipInnerX = o.optDouble("pipInnerX", 0.5); c.pipInnerY = o.optDouble("pipInnerY", -1.0);
            c.pipBorderColor = o.optString("pipBorderColor", ""); c.pipBorderWidth = o.optDouble("pipBorderWidth", -1.0);
            c.cropT = o.optDouble("cropT", 0); c.cropB = o.optDouble("cropB", 0);
            c.cropL = o.optDouble("cropL", 0); c.cropR = o.optDouble("cropR", 0);
            c.flipH = o.optBoolean("flipH", false); c.rotate = o.optDouble("rotate", 0);
            c.isCircle = o.optBoolean("isCircle", false);
            b.clip = c;
            out.add(b);
        }
        return out;
    }

    private ClipSeg findClipAt(List<ClipSeg> clips, double outT) {
        double acc = 0;
        for (ClipSeg c : clips) {
            double d = c.isGap ? Math.max(0.05, c.gapDur) : (c.end - c.start) / Math.max(0.25, c.speed);
            if (outT <= acc + d) return c;
            acc += d;
        }
        return clips.isEmpty() ? null : clips.get(clips.size() - 1);
    }

    private double mapOutToSrc(List<ClipSeg> clips, double outT) {
        double acc = 0;
        double lastSrcEnd = 0.0;
        for (ClipSeg c : clips) {
            if (c.isGap) {
                double d = Math.max(0.05, c.gapDur);
                if (outT <= acc + d) return Math.max(0.0, lastSrcEnd - 0.005);
                acc += d;
                continue;
            }
            double spd = Math.max(0.25, c.speed);
            double d = (c.end - c.start) / spd;
            if (outT <= acc + d) return Math.min(c.end - 0.005, c.start + (outT - acc) * spd);
            acc += d;
            lastSrcEnd = c.end;
        }
        if (clips.isEmpty()) return outT;
        return Math.max(0.0, lastSrcEnd - 0.005);
    }

    private List<BrollImgSeg> parseBrollImgs(String js) throws Exception {
        JSONArray arr = new JSONArray(js);
        List<BrollImgSeg> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.getJSONObject(i);
            BrollImgSeg b = new BrollImgSeg();
            b.start = o.optDouble("start", 0); b.end = o.optDouble("end", 1);
            b.opacity = o.optDouble("opacity", 1);
            b.path = o.optString("path", "");
            b.layout = o.optString("layout", "fullscreen");
            b.transition = o.optString("transition", "fade");
            b.motion = o.optString("motion", "zoom-in");
            ClipSeg c = new ClipSeg();
            c.scale = o.optDouble("scale", 1);
            c.opacity = b.opacity;
            c.bright = o.optDouble("bright", 1); c.contrast = o.optDouble("contrast", 1);
            c.sat = o.optDouble("sat", 1); c.warm = o.optDouble("warm", 0); c.gray = o.optDouble("gray", 0);
            c.cropT = o.optDouble("cropT", 0); c.cropB = o.optDouble("cropB", 0);
            c.cropL = o.optDouble("cropL", 0); c.cropR = o.optDouble("cropR", 0);
            c.flipH = o.optBoolean("flipH", false); c.rotate = o.optDouble("rotate", 0);
            c.pipBoxScale = o.optDouble("pipBoxScale", 1.0);
            c.pipInnerZoom = o.optDouble("pipInnerZoom", 1.0);
            c.pipInnerX = o.optDouble("pipInnerX", 0.5); c.pipInnerY = o.optDouble("pipInnerY", -1.0);
            c.pipBorderColor = o.optString("pipBorderColor", "#ffffff");
            c.pipBorderWidth = o.optDouble("pipBorderWidth", 2.5);
            c.xPct = o.optDouble("xPct", 0.5); c.yPct = o.optDouble("yPct", 0.5);
            c.manualPos = o.optBoolean("manualPos", false);
            c.manualPip = o.optBoolean("manualPip", false);
            c.manualPipAt = o.optLong("manualPipAt", 0L);
            c.splitInnerX = o.optDouble("splitInnerX", -1.0); c.splitInnerY = o.optDouble("splitInnerY", -1.0);
            c.splitInnerZoom = o.optDouble("splitInnerZoom", 1.0);
            c.pipX = o.optDouble("pipX", -1.0); c.pipY = o.optDouble("pipY", -1.0);
            c.isCircle = o.optBoolean("isCircle", false);
            b.clip = c;
            out.add(b);
        }
        return out;
    }

    private BrollImgSeg findBrollImgAt(List<BrollImgSeg> list, double t) {
        BrollImgSeg inside = null;
        for (BrollImgSeg b : list) {
            if (t >= b.start && t <= b.end) { inside = b; break; }
        }
        if (inside != null) {
            for (BrollImgSeg next : list) {
                if (next == inside) continue;
                double hNext = ("cut".equals(next.transition) || (next.end - next.start) < 1.0) ? 0.0 : Math.min(0.34, (next.end - next.start) * 0.28);
                if (hNext > 0.01 && Math.abs(inside.end - next.start) < 0.14 && (inside.end - inside.start) >= 1.0 && t >= next.start - hNext && t < next.start) {
                    return next;
                }
            }
            return inside;
        }
        for (BrollImgSeg b : list) {
            double h = ("cut".equals(b.transition) || (b.end - b.start) < 1.0) ? 0.0 : Math.min(0.34, (b.end - b.start) * 0.28);
            if (t >= b.start - h && t <= b.end + h) return b;
        }
        return null;
    }

    private int findOverlayIdxAt(List<OverlaySeg> list, double t, int hintIdx) {
        int n = list.size();
        if (n == 0) return -1;
        int start = Math.max(0, Math.min(hintIdx, n - 1));
        for (int i = start; i < n; i++) {
            OverlaySeg o = list.get(i);
            boolean hit = (i == n - 1) ? (t >= o.start && t <= o.end) : (t >= o.start && t < o.end);
            if (hit) return i;
            if (o.start > t) break;
        }
        for (int i = start - 1; i >= 0; i--) {
            OverlaySeg o = list.get(i);
            if (t >= o.start && t < o.end) return i;
            if (o.end < t) break;
        }
        for (int i = 0; i < n - 1; i++) {
            OverlaySeg a = list.get(i);
            OverlaySeg b = list.get(i + 1);
            if (t >= a.end && t < b.start && (b.start - a.end) <= 0.05) {
                return i;
            }
        }
        return -1;
    }

    private OverlaySeg findOverlayAt(List<OverlaySeg> list, double t) {
        int idx = findOverlayIdxAt(list, t, 0);
        return idx >= 0 ? list.get(idx) : null;
    }

    private BrollVidSeg findBrollVidAt(List<BrollVidSeg> list, double t) {
        BrollVidSeg inside = null;
        for (BrollVidSeg b : list) {
            if (t >= b.start && t <= b.end) { inside = b; break; }
        }
        if (inside != null) {
            for (BrollVidSeg next : list) {
                if (next == inside) continue;
                double hNext = ("cut".equals(next.transition) || (next.end - next.start) < 1.0) ? 0.0 : Math.min(0.34, (next.end - next.start) * 0.28);
                if (hNext > 0.01 && Math.abs(inside.end - next.start) < 0.14 && (inside.end - inside.start) >= 1.0 && t >= next.start - hNext && t < next.start) {
                    return next;
                }
            }
            return inside;
        }
        for (BrollVidSeg b : list) {
            double h = ("cut".equals(b.transition) || (b.end - b.start) < 1.0) ? 0.0 : Math.min(0.34, (b.end - b.start) * 0.28);
            if (t >= b.start - h && t <= b.end + h) return b;
        }
        return null;
    }

    @PluginMethod
    public void saveToGallery(PluginCall call) {
        String rawSrc = call.getString("srcPath");
        String reqName = call.getString("fileName", "executor_" + System.currentTimeMillis() + ".mp4");
        if (rawSrc == null || rawSrc.isEmpty()) {
            call.reject("Missing srcPath");
            return;
        }
        final String safeName = reqName.replaceAll("[^a-zA-Z0-9._-]", "_");
        executor.execute(() -> {
            try {
                String cleanPath = rawSrc.startsWith("file://") ? Uri.parse(rawSrc).getPath() : rawSrc;
                File srcFile = new File(cleanPath);
                if (!srcFile.exists() || srcFile.length() == 0) {
                    call.reject("Export file missing or empty");
                    return;
                }
                android.content.Context ctx = getContext();
                String displayPath = "Movies/ExecutorPro/" + safeName;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = ctx.getContentResolver();
                    long nowMs = System.currentTimeMillis();
                    long nowSec = nowMs / 1000L;
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Video.Media.DISPLAY_NAME, safeName);
                    cv.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                    cv.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/ExecutorPro");
                    cv.put(MediaStore.Video.Media.DATE_ADDED, nowSec);
                    cv.put(MediaStore.Video.Media.DATE_MODIFIED, nowSec);
                    cv.put(MediaStore.Video.Media.DATE_TAKEN, nowMs);
                    cv.put(MediaStore.Video.Media.IS_PENDING, 1);
                    Uri col = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    Uri itemUri = resolver.insert(col, cv);
                    if (itemUri == null) throw new RuntimeException("MediaStore insert returned null");
                    try (InputStream in = new FileInputStream(srcFile);
                         OutputStream out = resolver.openOutputStream(itemUri)) {
                        if (out == null) throw new RuntimeException("Unable to open MediaStore OutputStream");
                        byte[] buf = new byte[262144];
                        int n;
                        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                        out.flush();
                    }
                    ContentValues doneCv = new ContentValues();
                    doneCv.put(MediaStore.Video.Media.IS_PENDING, 0);
                    resolver.update(itemUri, doneCv, null, null);
                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("uri", itemUri.toString());
                    ret.put("displayPath", displayPath);
                    call.resolve(ret);
                } else {
                    File moviesDir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "ExecutorPro");
                    if (!moviesDir.exists()) moviesDir.mkdirs();
                    File dest = new File(moviesDir, safeName);
                    try (InputStream in = new FileInputStream(srcFile);
                         OutputStream out = new FileOutputStream(dest)) {
                        byte[] buf = new byte[262144];
                        int n;
                        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                        out.flush();
                    }
                    MediaScannerConnection.scanFile(ctx, new String[]{ dest.getAbsolutePath() }, new String[]{ "video/mp4" }, null);
                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("uri", Uri.fromFile(dest).toString());
                    ret.put("displayPath", displayPath);
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("saveToGallery failed: " + e.getMessage());
            }
        });
    }


    @PluginMethod
    public void extractVoicePeaks(PluginCall call) {
        final String arollPath = call.getString("arollPath");
        if (arollPath == null || arollPath.isEmpty()) {
            call.reject("Missing arollPath");
            return;
        }
        new Thread(() -> {
            MediaExtractor ex = null;
            MediaCodec dec = null;
            try {
                ex = new MediaExtractor();
                Context ctx = getContext();
                if (arollPath.startsWith("content://") || arollPath.startsWith("file://")) {
                    ex.setDataSource(ctx, Uri.parse(arollPath), null);
                } else {
                    ex.setDataSource(arollPath);
                }
                int aIdx = -1;
                MediaFormat aFmt = null;
                for (int i = 0; i < ex.getTrackCount(); i++) {
                    MediaFormat fmt = ex.getTrackFormat(i);
                    String mime = fmt.getString(MediaFormat.KEY_MIME);
                    if (mime != null && mime.startsWith("audio/")) {
                        aIdx = i;
                        aFmt = fmt;
                        break;
                    }
                }
                if (aIdx < 0 || aFmt == null) {
                    JSObject emptyRes = new JSObject();
                    emptyRes.put("winSec", 0.05);
                    emptyRes.put("rms", new JSArray());
                    emptyRes.put("onThresh", 0.015);
                    emptyRes.put("offThresh", 0.010);
                    emptyRes.put("peakMax", 0.25);
                    call.resolve(emptyRes);
                    return;
                }
                ex.selectTrack(aIdx);
                String mime = aFmt.getString(MediaFormat.KEY_MIME);
                int srcSr = aFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? aFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100;
                int srcCh = aFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? aFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 2;
                dec = MediaCodec.createDecoderByType(mime);
                dec.configure(aFmt, null, null, 0);
                dec.start();

                int winSamples = Math.max(128, (int) Math.round(srcSr * 0.05));
                double winSum = 0.0;
                int winCnt = 0;
                List<Double> rmsList = new ArrayList<>();
                List<Double> activeVals = new ArrayList<>();
                double peakMax = 0.01;

                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                boolean inDone = false, outDone = false;
                while (!outDone) {
                    if (!inDone) {
                        int inIdx = dec.dequeueInputBuffer(5000);
                        if (inIdx >= 0) {
                            ByteBuffer ib = dec.getInputBuffer(inIdx);
                            int sz = ex.readSampleData(ib, 0);
                            long ptsUs = ex.getSampleTime();
                            if (sz < 0) {
                                dec.queueInputBuffer(inIdx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inDone = true;
                            } else {
                                dec.queueInputBuffer(inIdx, 0, sz, ptsUs, 0);
                                ex.advance();
                            }
                        }
                    }
                    int outIdx = dec.dequeueOutputBuffer(info, 5000);
                    if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        MediaFormat of = dec.getOutputFormat();
                        if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                            srcSr = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                            winSamples = Math.max(128, (int) Math.round(srcSr * 0.05));
                        }
                        if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                            srcCh = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                        }
                    } else if (outIdx >= 0) {
                        if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
                        if (info.size > 0) {
                            ByteBuffer ob = dec.getOutputBuffer(outIdx);
                            ob.order(ByteOrder.LITTLE_ENDIAN);
                            int frameBytes = Math.max(2, srcCh * 2);
                            int nFrames = info.size / frameBytes;
                            for (int fi = 0; fi < nFrames; fi += 8) {
                                short s = ob.getShort(info.offset + fi * frameBytes);
                                double v = s / 32768.0;
                                winSum += v * v;
                                winCnt += 8;
                                if (winCnt >= winSamples) {
                                    double rms = Math.sqrt(winSum / Math.max(1, winCnt / 8));
                                    rmsList.add(rms);
                                    if (rms > 0.005) activeVals.add(rms);
                                    if (rms > peakMax) peakMax = rms;
                                    winSum = 0.0;
                                    winCnt = 0;
                                }
                            }
                        }
                        dec.releaseOutputBuffer(outIdx, false);
                    }
                }
                if (winCnt > 0) {
                    double rms = Math.sqrt(winSum / Math.max(1, winCnt / 8));
                    rmsList.add(rms);
                    if (rms > 0.005) activeVals.add(rms);
                    if (rms > peakMax) peakMax = rms;
                }
                double speechRef = 0.08;
                if (!activeVals.isEmpty()) {
                    java.util.Collections.sort(activeVals);
                    speechRef = activeVals.get(Math.min(activeVals.size() - 1, (int) Math.floor(activeVals.size() * 0.70)));
                }
                double onThresh = Math.max(0.008, Math.min(0.025, speechRef * 0.24));
                double offThresh = onThresh * 0.65;
                JSArray arr = new JSArray();
                for (double r : rmsList) arr.put(Math.round(r * 10000.0) / 10000.0);
                JSObject res = new JSObject();
                res.put("winSec", 0.05);
                res.put("rms", arr);
                res.put("onThresh", onThresh);
                res.put("offThresh", offThresh);
                res.put("peakMax", peakMax);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("extractVoicePeaks failed: " + e.getMessage(), e);
            } finally {
                if (dec != null) { try { dec.stop(); dec.release(); } catch (Exception ignored) {} }
                if (ex != null) { try { ex.release(); } catch (Exception ignored) {} }
            }
        }).start();
    }

    private static int softLimitPcm(double sample) {
        final double knee = 26214.0; // ~0.80 full-scale
        final double maxVal = 32760.0;
        double abs = Math.abs(sample);
        if (abs <= knee) return (int) Math.round(sample);
        double over = (abs - knee) / (maxVal - knee);
        double shaped = knee + (maxVal - knee) * Math.tanh(over);
        if (shaped > maxVal) shaped = maxVal;
        return (int) Math.round(sample < 0 ? -shaped : shaped);
    }

    private File extractArollPcm(Context ctx, String arollPath, List<ClipSeg> clips, double voiceVol, int targetSr) {
        MediaExtractor ex = null;
        MediaCodec dec = null;
        File tmpFile = null;
        BufferedOutputStream bos = null;
        try {
            ex = new MediaExtractor();
            if (arollPath.startsWith("content://") || arollPath.startsWith("file://")) {
                ex.setDataSource(ctx, Uri.parse(arollPath), null);
            } else {
                ex.setDataSource(arollPath);
            }
            int aIdx = -1;
            MediaFormat aFmt = null;
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat fmt = ex.getTrackFormat(i);
                String mime = fmt.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    aIdx = i;
                    aFmt = fmt;
                    break;
                }
            }
            if (aIdx < 0 || aFmt == null) return null;
            ex.selectTrack(aIdx);
            String mime = aFmt.getString(MediaFormat.KEY_MIME);
            int srcSr = aFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? aFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : targetSr;
            int srcCh = aFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? aFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 2;
            dec = MediaCodec.createDecoderByType(mime);
            dec.configure(aFmt, null, null, 0);
            dec.start();

            tmpFile = File.createTempFile("gpu_aroll_pcm_", ".tmp", ctx.getCacheDir());
            bos = new BufferedOutputStream(new FileOutputStream(tmpFile), 65536);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            byte[] outPair = new byte[4];

            byte[] zeroBuf = new byte[4096];
            // Merge contiguous identical-speed/volume non-gap clips so audio extracts in a single continuous pass (zero seek/flush drift)
            List<ClipSeg> audioClips = new ArrayList<>();
            for (ClipSeg rawC : clips) {
                if (!rawC.isGap && !audioClips.isEmpty()) {
                    ClipSeg prevC = audioClips.get(audioClips.size() - 1);
                    if (!prevC.isGap
                            && Math.abs(rawC.start - prevC.end) <= 0.04
                            && Math.abs(rawC.speed - prevC.speed) < 0.001
                            && Math.abs(rawC.volume - prevC.volume) < 0.001) {
                        ClipSeg mergedC = new ClipSeg();
                        mergedC.start = prevC.start;
                        mergedC.end = Math.max(prevC.end, rawC.end);
                        mergedC.speed = prevC.speed;
                        mergedC.volume = prevC.volume;
                        mergedC.isGap = false;
                        audioClips.set(audioClips.size() - 1, mergedC);
                        continue;
                    }
                }
                audioClips.add(rawC);
            }
            for (ClipSeg c : audioClips) {
                if (cancelled) break;
                if (c.isGap) {
                    long silenceBytes = Math.round(Math.max(0.05, c.gapDur) * (double) targetSr) * 4L;
                    while (silenceBytes > 0 && !cancelled) {
                        int chunk = (int) Math.min(zeroBuf.length, silenceBytes);
                        bos.write(zeroBuf, 0, chunk);
                        silenceBytes -= chunk;
                    }
                    continue;
                }
                double cStart = Math.max(0, c.start);
                double cEnd = Math.max(cStart, c.end);
                if (cEnd - cStart <= 0.02) continue;
                double spd = Math.max(0.25, Math.min(3.0, c.speed > 0 ? c.speed : 1.0));
                double gain = Math.max(0.0, Math.min(3.0, c.volume * voiceVol));

                ex.seekTo((long) (cStart * 1_000_000.0), MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                dec.flush();
                boolean inDone = false, outDone = false;
                double srcPos = 0.0;
                double stride = spd * (double) srcSr / (double) targetSr;

                int extTryAgain = 0;
                while (!outDone && !cancelled && extTryAgain < 600) {
                    if (!inDone) {
                        int inIdx = dec.dequeueInputBuffer(5000);
                        if (inIdx >= 0) {
                            ByteBuffer ib = dec.getInputBuffer(inIdx);
                            int sz = ex.readSampleData(ib, 0);
                            long ptsUs = ex.getSampleTime();
                            if (sz < 0 || ptsUs > (long) ((cEnd + 0.15) * 1_000_000.0)) {
                                dec.queueInputBuffer(inIdx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inDone = true;
                            } else {
                                dec.queueInputBuffer(inIdx, 0, sz, ptsUs, 0);
                                ex.advance();
                            }
                        }
                    }
                    int outIdx = dec.dequeueOutputBuffer(info, 5000);
                    if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        extTryAgain = 0;
                        MediaFormat of = dec.getOutputFormat();
                        if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                            srcSr = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                            stride = spd * (double) srcSr / (double) targetSr;
                        }
                        if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                            srcCh = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                        }
                    } else if (outIdx >= 0) {
                        extTryAgain = 0;
                        if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
                        if (info.size > 0) {
                            double bufStartSec = info.presentationTimeUs / 1_000_000.0;
                            int frameBytes = Math.max(2, srcCh * 2);
                            int nFrames = info.size / frameBytes;
                            double bufEndSec = bufStartSec + (nFrames / (double) Math.max(1, srcSr));
                            if (bufEndSec >= cStart && bufStartSec <= cEnd) {
                                ByteBuffer ob = dec.getOutputBuffer(outIdx);
                                ob.position(info.offset);
                                ob.order(ByteOrder.LITTLE_ENDIAN);
                                int firstF = bufStartSec < cStart ? Math.max(0, (int) Math.floor((cStart - bufStartSec) * srcSr)) : 0;
                                int lastF = bufEndSec > cEnd ? Math.min(nFrames, (int) Math.ceil((cEnd - bufStartSec) * srcSr)) : nFrames;
                                if (srcPos < firstF) srcPos = firstF;
                                int maxSafeOff = Math.min(ob.limit(), info.offset + info.size) - (srcCh >= 2 ? 4 : 2);
                                while (srcPos < lastF && !cancelled) {
                                    int fIdx = (int) Math.floor(srcPos);
                                    double frac = srcPos - fIdx;
                                    int byteOff = info.offset + fIdx * frameBytes;
                                    if (byteOff < info.offset || byteOff > maxSafeOff) break;
                                    short l0 = ob.getShort(byteOff);
                                    short r0 = (srcCh >= 2) ? ob.getShort(byteOff + 2) : l0;
                                    int nextOff = byteOff + frameBytes;
                                    short l1 = (nextOff <= maxSafeOff) ? ob.getShort(nextOff) : l0;
                                    short r1 = (nextOff <= maxSafeOff) ? ((srcCh >= 2) ? ob.getShort(nextOff + 2) : l1) : r0;
                                    double lInterp = l0 + (l1 - l0) * frac;
                                    double rInterp = r0 + (r1 - r0) * frac;
                                    int lv = softLimitPcm(lInterp * gain);
                                    int rv = softLimitPcm(rInterp * gain);
                                    outPair[0] = (byte) (lv & 0xFF);
                                    outPair[1] = (byte) ((lv >> 8) & 0xFF);
                                    outPair[2] = (byte) (rv & 0xFF);
                                    outPair[3] = (byte) ((rv >> 8) & 0xFF);
                                    bos.write(outPair);
                                    srcPos += stride;
                                }
                                srcPos -= nFrames;
                            }
                            if (bufStartSec > cEnd + 0.05) outDone = true;
                        }
                        dec.releaseOutputBuffer(outIdx, false);
                    } else {
                        extTryAgain++;
                    }
                }
            }
            bos.flush();
            return tmpFile;
        } catch (Exception e) {
            android.util.Log.e("GpuExport", "extractArollPcm failed: " + e.getMessage(), e);
            if (tmpFile != null && tmpFile.exists()) { try { tmpFile.delete(); } catch (Exception ignored) {} }
            return null;
        } finally {
            if (bos != null) { try { bos.close(); } catch (Exception ignored) {} }
            if (dec != null) { try { dec.stop(); dec.release(); } catch (Exception ignored) {} }
            if (ex != null) { try { ex.release(); } catch (Exception ignored) {} }
        }
    }


    /**
     * Zero-reencode stream-copy splitter for Gemini Free Tier upload parts (default <= 295s / 4:55).
     * Never modifies the original video; writes lightweight gemini_part_N.mp4 files to cache.
     */
    // ── Zero-Copy In-Process HTTP 206 Range Proxy for content:// / file:// Videos ──
    private static volatile java.net.ServerSocket sVidProxyServer = null;
    private static volatile int sVidProxyPort = 0;
    private static volatile String sVidProxyUri = "";
    private static volatile String sVidProxyMime = "video/mp4";
    private static final Object sVidProxyLock = new Object();

    @PluginMethod
    public void startVideoProxy(PluginCall call) {
        final String uriStr = call.getString("uri", "");
        if (uriStr == null || uriStr.trim().isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        try {
            final Context ctx = getContext().getApplicationContext();
            String mime = "video/mp4";
            try {
                if (uriStr.startsWith("content://")) {
                    String m = ctx.getContentResolver().getType(Uri.parse(uriStr));
                    if (m != null && !m.isEmpty()) mime = m;
                }
            } catch (Exception ignored) {}
            sVidProxyUri = uriStr.trim();
            sVidProxyMime = mime;

            synchronized (sVidProxyLock) {
                if (sVidProxyServer == null || sVidProxyServer.isClosed() || sVidProxyPort <= 0) {
                    sVidProxyServer = new java.net.ServerSocket(0, 16, java.net.InetAddress.getByName("127.0.0.1"));
                    sVidProxyPort = sVidProxyServer.getLocalPort();
                    final java.net.ServerSocket server = sVidProxyServer;
                    Thread acceptThread = new Thread(() -> {
                        while (!server.isClosed()) {
                            try {
                                final java.net.Socket sock = server.accept();
                                sock.setTcpNoDelay(true);
                                Thread worker = new Thread(() -> handleVideoProxyClient(ctx, sock), "vid-proxy-req");
                                worker.setDaemon(true);
                                worker.start();
                            } catch (Exception ignored) {
                                if (server.isClosed()) break;
                            }
                        }
                    }, "vid-proxy-accept");
                    acceptThread.setDaemon(true);
                    acceptThread.start();
                }
            }

            JSObject res = new JSObject();
            res.put("url", "http://127.0.0.1:" + sVidProxyPort + "/video.mp4?t=" + System.currentTimeMillis());
            res.put("port", sVidProxyPort);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("startVideoProxy failed: " + e.getMessage());
        }
    }

    private static void handleVideoProxyClient(Context ctx, java.net.Socket sock) {
        java.io.InputStream srcStream = null;
        android.content.res.AssetFileDescriptor afd = null;
        try {
            java.io.BufferedReader reader = new java.io.BufferedReader(
                new java.io.InputStreamReader(sock.getInputStream(), "US-ASCII"));
            String reqLine = reader.readLine();
            if (reqLine == null || reqLine.isEmpty()) return;
            boolean isHead = reqLine.startsWith("HEAD ");
            String rangeHeader = null;
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                if (line.length() > 6 && line.regionMatches(true, 0, "Range:", 0, 6)) {
                    rangeHeader = line.substring(6).trim();
                }
            }

            String target = sVidProxyUri;
            String mime = sVidProxyMime;
            long totalLen = -1L;
            if (target.startsWith("content://")) {
                afd = ctx.getContentResolver().openAssetFileDescriptor(Uri.parse(target), "r");
                if (afd == null) throw new Exception("Cannot open content URI");
                totalLen = afd.getLength();
                srcStream = afd.createInputStream();
            } else {
                String p = target.startsWith("file://") ? Uri.parse(target).getPath() : target;
                File f = new File(p);
                if (!f.exists()) throw new Exception("File not found");
                totalLen = f.length();
                srcStream = new java.io.FileInputStream(f);
            }

            if (totalLen <= 0L) {
                try { totalLen = srcStream.available(); } catch (Exception ignored) {}
            }

            long start = 0L;
            long end = totalLen > 0L ? (totalLen - 1L) : -1L;
            boolean partial = false;
            if (rangeHeader != null && rangeHeader.startsWith("bytes=") && totalLen > 0L) {
                String spec = rangeHeader.substring(6).split(",")[0].trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String sPart = spec.substring(0, dash).trim();
                    String ePart = spec.substring(dash + 1).trim();
                    if (!sPart.isEmpty()) start = Long.parseLong(sPart);
                    if (!ePart.isEmpty()) end = Long.parseLong(ePart);
                    if (end >= totalLen) end = totalLen - 1L;
                    if (start < 0L) start = 0L;
                    if (start <= end) partial = true;
                }
            }

            java.io.OutputStream out = sock.getOutputStream();
            StringBuilder hdr = new StringBuilder();
            if (partial) {
                long contentLen = (end - start) + 1L;
                hdr.append("HTTP/1.1 206 Partial Content\r\n");
                hdr.append("Content-Range: bytes ").append(start).append("-").append(end).append("/").append(totalLen).append("\r\n");
                hdr.append("Content-Length: ").append(contentLen).append("\r\n");
            } else {
                hdr.append("HTTP/1.1 200 OK\r\n");
                if (totalLen > 0L) hdr.append("Content-Length: ").append(totalLen).append("\r\n");
            }
            hdr.append("Content-Type: ").append(mime).append("\r\n");
            hdr.append("Accept-Ranges: bytes\r\n");
            hdr.append("Access-Control-Allow-Origin: *\r\n");
            hdr.append("Cache-Control: no-store\r\n");
            hdr.append("Connection: close\r\n\r\n");
            out.write(hdr.toString().getBytes("US-ASCII"));
            out.flush();

            if (!isHead) {
                if (start > 0L) {
                    long toSkip = start;
                    while (toSkip > 0L) {
                        long skipped = srcStream.skip(toSkip);
                        if (skipped <= 0L) {
                            if (srcStream.read() < 0) break;
                            toSkip -= 1L;
                        } else {
                            toSkip -= skipped;
                        }
                    }
                }
                long remaining = (partial && end >= start) ? ((end - start) + 1L) : Long.MAX_VALUE;
                byte[] buf = new byte[65536];
                while (remaining > 0L) {
                    int want = (int) Math.min(buf.length, remaining);
                    int n = srcStream.read(buf, 0, want);
                    if (n <= 0) break;
                    out.write(buf, 0, n);
                    if (remaining != Long.MAX_VALUE) remaining -= n;
                }
                out.flush();
            }
        } catch (Exception ignored) {
        } finally {
            if (srcStream != null) { try { srcStream.close(); } catch (Exception ignored) {} }
            if (afd != null) { try { afd.close(); } catch (Exception ignored) {} }
            try { sock.close(); } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void resolvePlayableVideo(PluginCall call) {
        final String uriStr = call.getString("uri", "");
        if (uriStr == null || uriStr.trim().isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        new Thread(() -> {
            try {
                Context ctx = getContext();
                if (uriStr.startsWith("file://")) {
                    File f = new File(Uri.parse(uriStr).getPath());
                    if (f.exists() && f.length() > 1024L) {
                        JSObject r = new JSObject();
                        r.put("uri", Uri.fromFile(f).toString());
                        r.put("path", f.getAbsolutePath());
                        call.resolve(r);
                        return;
                    }
                }
                if (uriStr.startsWith("content://")) {
                    Uri srcUri = Uri.parse(uriStr);
                    File cacheOut = new File(ctx.getCacheDir(), "reload_aroll_preview.mp4");
                    if (cacheOut.exists()) { try { cacheOut.delete(); } catch (Exception ignored) {} }
                    try (java.io.InputStream is = ctx.getContentResolver().openInputStream(srcUri);
                         java.io.BufferedOutputStream bos = new java.io.BufferedOutputStream(new java.io.FileOutputStream(cacheOut), 65536)) {
                        if (is == null) {
                            call.reject("Cannot open content URI");
                            return;
                        }
                        byte[] cp = new byte[65536];
                        int n;
                        while ((n = is.read(cp)) > 0) bos.write(cp, 0, n);
                        bos.flush();
                    }
                    if (cacheOut.exists() && cacheOut.length() > 1024L) {
                        JSObject r = new JSObject();
                        r.put("uri", Uri.fromFile(cacheOut).toString());
                        r.put("path", cacheOut.getAbsolutePath());
                        call.resolve(r);
                        return;
                    }
                }
                call.reject("Video URI unreadable");
            } catch (Exception e) {
                call.reject("resolvePlayableVideo failed: " + e.getMessage());
            }
        }, "resolve-playable-video").start();
    }

    @PluginMethod
    public void splitVideoForUpload(PluginCall call) {
        final String videoUriStr = call.getString("videoUri", call.getString("inputPath", ""));
        final double maxPartSec = Math.max(30.0, call.getDouble("maxPartSec", 295.0));
        if (videoUriStr == null || videoUriStr.trim().isEmpty()) {
            call.reject("Missing videoUri");
            return;
        }
        new Thread(() -> {
            MediaMetadataRetriever mmr = null;
            try {
                Context ctx = getContext();
                Uri srcUri = Uri.parse(videoUriStr);
                boolean isContent = "content".equalsIgnoreCase(srcUri.getScheme());
                String cleanPath = videoUriStr.startsWith("file://") ? srcUri.getPath() : videoUriStr;

                mmr = new MediaMetadataRetriever();
                if (isContent) mmr.setDataSource(ctx, srcUri);
                else mmr.setDataSource(cleanPath);
                String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                String rotStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);
                long totalUs = (durStr != null ? Long.parseLong(durStr) : 0L) * 1000L;
                int rotDeg = rotStr != null ? Integer.parseInt(rotStr) : 0;
                if (totalUs <= 0L) {
                    call.reject("Unable to read video duration");
                    return;
                }

                long maxPartUs = (long) (maxPartSec * 1_000_000.0);
                JSArray partsArr = new JSArray();
                java.nio.ByteBuffer buf = java.nio.ByteBuffer.allocate(1024 * 1024);
                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

                final long batchTs = System.currentTimeMillis();
                int partIdx = 0;
                int gallerySavedCount = 0;
                long cursorUs = 0L;
                boolean reachedEof = false;
                while (!reachedEof && cursorUs < totalUs - 250_000L) {
                    long partEndUs = Math.min(totalUs, cursorUs + maxPartUs);
                    long nextCursorUs = -1L;
                    java.io.File outFile = new java.io.File(ctx.getCacheDir(), "gemini_part_" + (partIdx + 1) + ".mp4");
                    if (outFile.exists()) { try { outFile.delete(); } catch (Exception ignored) {} }

                    MediaExtractor vEx = new MediaExtractor();
                    MediaExtractor aEx = new MediaExtractor();
                    MediaMuxer muxer = null;
                    try {
                        if (isContent) {
                            vEx.setDataSource(ctx, srcUri, null);
                            aEx.setDataSource(ctx, srcUri, null);
                        } else {
                            vEx.setDataSource(cleanPath);
                            aEx.setDataSource(cleanPath);
                        }
                        int vSrcTrack = -1, aSrcTrack = -1;
                        for (int ti = 0; ti < vEx.getTrackCount(); ti++) {
                            MediaFormat fmt = vEx.getTrackFormat(ti);
                            String mime = fmt.getString(MediaFormat.KEY_MIME);
                            if (mime != null && mime.startsWith("video/") && vSrcTrack < 0) vSrcTrack = ti;
                            else if (mime != null && mime.startsWith("audio/") && aSrcTrack < 0) aSrcTrack = ti;
                        }
                        if (vSrcTrack < 0) {
                            call.reject("No video track found");
                            return;
                        }

                        muxer = new MediaMuxer(outFile.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
                        if (rotDeg != 0) muxer.setOrientationHint(rotDeg);
                        int vMuxTrack = muxer.addTrack(vEx.getTrackFormat(vSrcTrack));
                        int aMuxTrack = aSrcTrack >= 0 ? muxer.addTrack(aEx.getTrackFormat(aSrcTrack)) : -1;
                        muxer.start();

                        vEx.selectTrack(vSrcTrack);
                        vEx.seekTo(cursorUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                        long actualStartUs = vEx.getSampleTime();
                        if (actualStartUs < 0) actualStartUs = cursorUs;
                        long actualEndUs = actualStartUs;

                        while (true) {
                            buf.clear();
                            int sz = vEx.readSampleData(buf, 0);
                            if (sz < 0) { reachedEof = true; break; }
                            long sampleTime = vEx.getSampleTime();
                            if (partEndUs < totalUs - 500_000L && sampleTime >= partEndUs && (vEx.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0) {
                                nextCursorUs = sampleTime;
                                break;
                            }
                            if (partEndUs < totalUs - 500_000L && sampleTime > partEndUs + 4_000_000L) {
                                nextCursorUs = sampleTime;
                                break;
                            }
                            info.offset = 0;
                            info.size = sz;
                            info.presentationTimeUs = Math.max(0L, sampleTime - actualStartUs);
                            int sFlags = vEx.getSampleFlags();
                            info.flags = ((sFlags & MediaExtractor.SAMPLE_FLAG_SYNC) != 0) ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                            muxer.writeSampleData(vMuxTrack, buf, info);
                            if (sampleTime > actualEndUs) actualEndUs = sampleTime;
                            vEx.advance();
                        }

                        if (aMuxTrack >= 0 && aSrcTrack >= 0) {
                            aEx.selectTrack(aSrcTrack);
                            aEx.seekTo(actualStartUs, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                            while (true) {
                                buf.clear();
                                int sz = aEx.readSampleData(buf, 0);
                                if (sz < 0) break;
                                long sampleTime = aEx.getSampleTime();
                                if (sampleTime < actualStartUs - 20_000L) { aEx.advance(); continue; }
                                if (sampleTime > actualEndUs + 50_000L) break;
                                info.offset = 0;
                                info.size = sz;
                                info.presentationTimeUs = Math.max(0L, sampleTime - actualStartUs);
                                info.flags = 0;
                                muxer.writeSampleData(aMuxTrack, buf, info);
                                aEx.advance();
                            }
                        }

                        muxer.stop();
                        muxer.release();
                        muxer = null;

                        // Immediately publish split part to Recent Gallery (scoped storage safe, no permission popup)
                        String galleryUriStr = Uri.fromFile(outFile).toString();
                        long partSizeBytes = outFile.length();
                        try {
                            long nowMs = System.currentTimeMillis();
                            long nowSec = nowMs / 1000L;
                            String dispName = "ExecutorSplit_" + batchTs + "_Part" + String.format(java.util.Locale.US, "%02d", (partIdx + 1)) + ".mp4";
                            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                                ContentResolver resolver = ctx.getContentResolver();
                                ContentValues cv = new ContentValues();
                                cv.put(MediaStore.Video.Media.DISPLAY_NAME, dispName);
                                cv.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
                                cv.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/ExecutorPro");
                                cv.put(MediaStore.Video.Media.DATE_ADDED, nowSec);
                                cv.put(MediaStore.Video.Media.DATE_MODIFIED, nowSec);
                                cv.put(MediaStore.Video.Media.DATE_TAKEN, nowMs);
                                cv.put(MediaStore.Video.Media.IS_PENDING, 1);
                                Uri col = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                                Uri itemUri = resolver.insert(col, cv);
                                if (itemUri != null) {
                                    try (java.io.InputStream is = new java.io.FileInputStream(outFile);
                                         java.io.OutputStream os = resolver.openOutputStream(itemUri)) {
                                        if (os != null) {
                                            byte[] cp = new byte[65536];
                                            int n;
                                            while ((n = is.read(cp)) > 0) os.write(cp, 0, n);
                                            os.flush();
                                        }
                                    }
                                    long pubMs = System.currentTimeMillis();
                                    long pubSec = pubMs / 1000L;
                                    ContentValues doneCv = new ContentValues();
                                    doneCv.put(MediaStore.Video.Media.IS_PENDING, 0);
                                    doneCv.put(MediaStore.Video.Media.DATE_ADDED, pubSec);
                                    doneCv.put(MediaStore.Video.Media.DATE_MODIFIED, pubSec);
                                    doneCv.put(MediaStore.Video.Media.DATE_TAKEN, pubMs);
                                    resolver.update(itemUri, doneCv, null, null);
                                    try { resolver.notifyChange(itemUri, null); } catch (Exception ignored) {}
                                    try {
                                        java.io.File pubScan = new java.io.File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "ExecutorPro/" + dispName);
                                        if (pubScan.exists()) {
                                            android.media.MediaScannerConnection.scanFile(ctx, new String[]{pubScan.getAbsolutePath()}, new String[]{"video/mp4"}, null);
                                        }
                                    } catch (Exception ignored) {}
                                    galleryUriStr = itemUri.toString();
                                    gallerySavedCount++;
                                    try { outFile.delete(); } catch (Exception ignored) {}
                                }
                            } else {
                                java.io.File pubDir = new java.io.File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "ExecutorPro");
                                if (!pubDir.exists()) pubDir.mkdirs();
                                java.io.File pubFile = new java.io.File(pubDir, dispName);
                                try (java.io.InputStream is = new java.io.FileInputStream(outFile);
                                     java.io.OutputStream os = new java.io.FileOutputStream(pubFile)) {
                                    byte[] cp = new byte[65536];
                                    int n;
                                    while ((n = is.read(cp)) > 0) os.write(cp, 0, n);
                                    os.flush();
                                }
                                android.media.MediaScannerConnection.scanFile(ctx, new String[]{pubFile.getAbsolutePath()}, new String[]{"video/mp4"}, null);
                                galleryUriStr = Uri.fromFile(pubFile).toString();
                                gallerySavedCount++;
                                try { outFile.delete(); } catch (Exception ignored) {}
                            }
                        } catch (Exception gEx) {
                            android.util.Log.e("GpuExport", "splitPart gallery publish failed: " + gEx.getMessage(), gEx);
                        }

                        JSObject pObj = new JSObject();
                        pObj.put("index", partIdx + 1);
                        pObj.put("startSec", Math.round((actualStartUs / 1000.0)) / 1000.0);
                        pObj.put("endSec", Math.round((Math.min(totalUs, actualEndUs) / 1000.0)) / 1000.0);
                        pObj.put("path", outFile.getAbsolutePath());
                        pObj.put("uri", galleryUriStr);
                        pObj.put("galleryUri", galleryUriStr);
                        pObj.put("sizeBytes", partSizeBytes);
                        partsArr.put(pObj);

                        if (reachedEof || actualEndUs >= totalUs - 250_000L) break;
                        long candidate = (nextCursorUs > actualStartUs + 100_000L) ? nextCursorUs : (actualEndUs + 33_333L);
                        if (candidate <= cursorUs + 100_000L) candidate = actualEndUs + 33_333L;
                        cursorUs = candidate;
                        partIdx++;
                    } finally {
                        if (muxer != null) { try { muxer.stop(); } catch (Exception ignored) {} try { muxer.release(); } catch (Exception ignored) {} }
                        try { vEx.release(); } catch (Exception ignored) {}
                        try { aEx.release(); } catch (Exception ignored) {}
                    }
                }

                JSObject res = new JSObject();
                res.put("parts", partsArr);
                res.put("gallerySaved", gallerySavedCount);
                res.put("savedFolder", "Movies/ExecutorPro");
                res.put("totalDurationSec", totalUs / 1_000_000.0);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Split failed: " + e.getMessage());
            } finally {
                if (mmr != null) { try { mmr.release(); } catch (Exception ignored) {} }
            }
        }).start();
    }


    /**
     * Phase 1: 1-Pass Offline Full-Quality Alpha Matte Generator (aroll_matte.mp4).
     * Runs ML Kit Selfie Segmentation in STREAM_MODE on EVERY frame (zero frame-skipping),
     * applies temporal smoothing (prev*0.28 + cur*0.72), auto-samples the single-color wall RGB
     * from mask < 0.08 corners, and encodes a compact H.264 grayscale matte video.
     */
    private File ensureRvmModelFile() {
        try {
            File out = new File(getContext().getFilesDir(), "rvm_mobilenetv3_fp32.onnx");
            if (out.exists() && out.length() > 10_000_000L) return out;
            try (java.io.InputStream is = getContext().getAssets().open("models/rvm_mobilenetv3_fp32.onnx");
                 java.io.FileOutputStream os = new java.io.FileOutputStream(out)) {
                byte[] buf = new byte[65536];
                int r;
                while ((r = is.read(buf)) > 0) os.write(buf, 0, r);
            }
            return (out.exists() && out.length() > 10_000_000L) ? out : null;
        } catch (Exception e) {
            android.util.Log.w("GpuExportPlugin", "RVM asset unavailable: " + e.getMessage());
            return null;
        }
    }

    private static void yuv420ToScaledRgbChw(Image img, int rot, int dstW, int dstH, float[] chwOut, int[] sampleRgbOut, boolean collectRgb) {
        int srcW = img.getWidth();
        int srcH = img.getHeight();
        Image.Plane[] planes = img.getPlanes();
        ByteBuffer yBuf = planes[0].getBuffer();
        ByteBuffer uBuf = planes[1].getBuffer();
        ByteBuffer vBuf = planes[2].getBuffer();
        int yRowStride = planes[0].getRowStride();
        int yPixStride = planes[0].getPixelStride();
        int uRowStride = planes[1].getRowStride();
        int uPixStride = planes[1].getPixelStride();
        int vRowStride = planes[2].getRowStride();
        int vPixStride = planes[2].getPixelStride();
        int planeSz = dstW * dstH;
        boolean swap = (rot == 90 || rot == 270);
        int effW = swap ? srcH : srcW;
        int effH = swap ? srcW : srcH;

        for (int dy = 0; dy < dstH; dy++) {
            int ey = Math.min(effH - 1, (dy * effH) / dstH);
            int dstRow = dy * dstW;
            for (int dx = 0; dx < dstW; dx++) {
                int ex = Math.min(effW - 1, (dx * effW) / dstW);
                int sx, sy;
                if (rot == 90) { sx = ey; sy = srcH - 1 - ex; }
                else if (rot == 270) { sx = srcW - 1 - ey; sy = ex; }
                else if (rot == 180) { sx = srcW - 1 - ex; sy = srcH - 1 - ey; }
                else { sx = ex; sy = ey; }

                int yVal = (yBuf.get(sy * yRowStride + sx * yPixStride) & 0xFF);
                int cx = sx >> 1;
                int cy = sy >> 1;
                int uVal = (uBuf.get(cy * uRowStride + cx * uPixStride) & 0xFF) - 128;
                int vVal = (vBuf.get(cy * vRowStride + cx * vPixStride) & 0xFF) - 128;

                int r = yVal + ((359 * vVal) >> 8);
                int g = yVal - ((88 * uVal + 183 * vVal) >> 8);
                int b = yVal + ((454 * uVal) >> 8);
                if (r < 0) r = 0; else if (r > 255) r = 255;
                if (g < 0) g = 0; else if (g > 255) g = 255;
                if (b < 0) b = 0; else if (b > 255) b = 255;

                int idx = dstRow + dx;
                chwOut[idx] = r * (1f / 255f);
                chwOut[planeSz + idx] = g * (1f / 255f);
                chwOut[planeSz * 2 + idx] = b * (1f / 255f);
                if (collectRgb) {
                    sampleRgbOut[idx] = (r << 16) | (g << 8) | b;
                }
            }
        }
    }

    @PluginMethod
    public void generateArollMatte(PluginCall call) {
        final String videoPath = call.getString("videoPath", "");
        if (videoPath == null || videoPath.trim().isEmpty()) {
            call.reject("Missing videoPath");
            return;
        }
        final int targetFps = Math.max(15, Math.min(60, call.getInt("fps", 30)));
        final int maxSide = Math.max(256, Math.min(720, call.getInt("maxSide", 512)));
        final String reqOut = call.getString("outPath", "");
        final long myRunId = activeRunId.incrementAndGet();
        cancelled = false;

        executor.execute(() -> {
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            MediaExtractor extractor = new MediaExtractor();
            MediaCodec dec = null;
            MediaCodec enc = null;
            MediaMuxer muxer = null;
            OrtEnvironment ortEnv = null;
            OrtSession ortSess = null;
            Segmenter mlkitSeg = null;
            boolean muxStarted = false;
            int trackIdx = -1;
            File outFile = (reqOut != null && !reqOut.trim().isEmpty())
                ? new File(reqOut.trim())
                : new File(getContext().getCacheDir(), "aroll_matte.mp4");
            if (outFile.exists()) { try { outFile.delete(); } catch (Exception ignored) {} }

            try {
                if (videoPath.startsWith("content://")) {
                    Uri u = Uri.parse(videoPath);
                    mmr.setDataSource(getContext(), u);
                    extractor.setDataSource(getContext(), u, null);
                } else {
                    String fp = videoPath.replaceFirst("^file://", "");
                    mmr.setDataSource(fp);
                    extractor.setDataSource(fp);
                }
                long durMs = 0L;
                try { durMs = Long.parseLong(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)); } catch (Exception ignored) {}
                int srcW = 1280, srcH = 720;
                try { srcW = Integer.parseInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)); } catch (Exception ignored) {}
                try { srcH = Integer.parseInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)); } catch (Exception ignored) {}
                int rot = 0;
                try { rot = Integer.parseInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)); } catch (Exception ignored) {}
                int effW = (rot == 90 || rot == 270) ? srcH : srcW;
                int effH = (rot == 90 || rot == 270) ? srcW : srcH;
                if (durMs <= 0) throw new Exception("Invalid A-Roll duration");

                float scale = (float) maxSide / (float) Math.max(1, Math.max(effW, effH));
                if (scale > 1f) scale = 1f;
                int mw = Math.max(64, Math.round(effW * scale)) & ~1;
                int mh = Math.max(64, Math.round(effH * scale)) & ~1;
                int totalFrames = Math.max(1, (int) Math.floor((durMs / 1000.0) * targetFps));
                long stepUs = 1_000_000L / targetFps;

                // Select video track for sequential hardware decoding (8x-10x faster than mmr.getFrameAtTime!)
                int vTrack = -1;
                MediaFormat inFmt = null;
                for (int ti = 0; ti < extractor.getTrackCount(); ti++) {
                    MediaFormat tf = extractor.getTrackFormat(ti);
                    String mime = tf.getString(MediaFormat.KEY_MIME);
                    if (mime != null && mime.startsWith("video/")) {
                        vTrack = ti;
                        inFmt = tf;
                        break;
                    }
                }
                if (vTrack < 0 || inFmt == null) throw new Exception("No video track found in A-Roll");
                extractor.selectTrack(vTrack);
                String inMime = inFmt.getString(MediaFormat.KEY_MIME);
                inFmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
                dec = MediaCodec.createDecoderByType(inMime);
                dec.configure(inFmt, null, null, 0);
                dec.start();

                // Try RVM ONNX first (hair-strand alpha, uneven lighting & shadow safe!)
                File rvmFile = ensureRvmModelFile();
                boolean useRvm = false;
                if (rvmFile != null) {
                    try {
                        ortEnv = OrtEnvironment.getEnvironment();
                        OrtSession.SessionOptions sOpts = new OrtSession.SessionOptions();
                        sOpts.setIntraOpNumThreads(Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors())));
                        sOpts.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
                        ortSess = ortEnv.createSession(rvmFile.getAbsolutePath(), sOpts);
                        useRvm = true;
                        android.util.Log.i("GpuExportPlugin", "Studio BG engine: RVM ONNX (" + rvmFile.length() + " bytes)");
                    } catch (Exception oe) {
                        android.util.Log.w("GpuExportPlugin", "RVM init failed, falling back to ML Kit: " + oe.getMessage());
                        if (ortSess != null) { try { ortSess.close(); } catch (Exception ignored) {} ortSess = null; }
                    }
                }
                if (!useRvm) {
                    SelfieSegmenterOptions opts = new SelfieSegmenterOptions.Builder()
                        .setDetectorMode(SelfieSegmenterOptions.STREAM_MODE)
                        .build();
                    mlkitSeg = Segmentation.getClient(opts);
                }

                // Encoder setup (preserves encoder's real PTS!)
                MediaFormat outFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, mw, mh);
                outFmt.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                outFmt.setInteger(MediaFormat.KEY_BIT_RATE, Math.max(600_000, mw * mh * 3));
                outFmt.setInteger(MediaFormat.KEY_FRAME_RATE, targetFps);
                outFmt.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) { try { outFmt.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0); } catch (Exception ignored) {} }

                enc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
                enc.configure(outFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                Surface inputSurface = enc.createInputSurface();
                enc.start();

                muxer = new MediaMuxer(outFile.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
                MediaCodec.BufferInfo decBi = new MediaCodec.BufferInfo();
                MediaCodec.BufferInfo encBi = new MediaCodec.BufferInfo();

                int totalPx = mw * mh;
                float[] chwBuf = new float[totalPx * 3];
                int[] sampleRgb = new int[totalPx];
                int[] outPx = new int[totalPx];
                float[] prevMask = new float[totalPx];
                boolean hasPrev = false;
                Bitmap matteBmp = Bitmap.createBitmap(mw, mh, Bitmap.Config.ARGB_8888);
                Rect dstRect = new Rect(0, 0, mw, mh);

                // RVM recurrent states (initialized to [1,1,1,1] zeros)
                float[][] rState = new float[][]{new float[]{0f}, new float[]{0f}, new float[]{0f}, new float[]{0f}};
                long[][] rShape = new long[][]{new long[]{1,1,1,1}, new long[]{1,1,1,1}, new long[]{1,1,1,1}, new long[]{1,1,1,1}};
                float dsRatio = 0.25f;

                double wallR = 0, wallG = 0, wallB = 0;
                long wallCount = 0;
                boolean sawInEos = false;
                boolean sawOutEos = false;
                long nextTargetUs = 0L;
                int writtenFrames = 0;
                long firstPtsUs = -1L;
                long lastMuxPtsUs = -1L;
                java.util.ArrayDeque<Long> ptsQueue = new java.util.ArrayDeque<>();

                while (!sawOutEos && !cancelled && activeRunId.get() == myRunId) {
                    if (!sawInEos) {
                        int inIdx = dec.dequeueInputBuffer(10_000L);
                        if (inIdx >= 0) {
                            ByteBuffer ib = dec.getInputBuffer(inIdx);
                            int sz = extractor.readSampleData(ib, 0);
                            if (sz < 0) {
                                dec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                sawInEos = true;
                            } else {
                                dec.queueInputBuffer(inIdx, 0, sz, extractor.getSampleTime(), 0);
                                extractor.advance();
                            }
                        }
                    }

                    int outIdx = dec.dequeueOutputBuffer(decBi, 10_000L);
                    if (outIdx == MediaCodec.INFO_TRY_AGAIN_LATER) continue;
                    if (outIdx < 0) continue;

                    if ((decBi.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) sawOutEos = true;
                    long fPtsUs = decBi.presentationTimeUs;
                    boolean processThis = (decBi.size > 0 && fPtsUs >= nextTargetUs - (stepUs / 3));

                    if (!processThis) {
                        dec.releaseOutputBuffer(outIdx, false);
                        continue;
                    }

                    Image yuvImg = dec.getOutputImage(outIdx);
                    if (yuvImg == null) {
                        dec.releaseOutputBuffer(outIdx, false);
                        continue;
                    }

                    boolean needWallSample = (writtenFrames < 15 || writtenFrames % 30 == 0);
                    yuv420ToScaledRgbChw(yuvImg, rot, mw, mh, chwBuf, sampleRgb, needWallSample || !useRvm);
                    yuvImg.close();
                    dec.releaseOutputBuffer(outIdx, false);

                    // Advance target timestamp cleanly for 30fps matte output
                    while (nextTargetUs <= fPtsUs + (stepUs / 3)) nextTargetUs += stepUs;

                    if (useRvm && ortEnv != null && ortSess != null) {
                        OnnxTensor srcT = OnnxTensor.createTensor(ortEnv, FloatBuffer.wrap(chwBuf), new long[]{1, 3, mh, mw});
                        OnnxTensor r1T = OnnxTensor.createTensor(ortEnv, FloatBuffer.wrap(rState[0]), rShape[0]);
                        OnnxTensor r2T = OnnxTensor.createTensor(ortEnv, FloatBuffer.wrap(rState[1]), rShape[1]);
                        OnnxTensor r3T = OnnxTensor.createTensor(ortEnv, FloatBuffer.wrap(rState[2]), rShape[2]);
                        OnnxTensor r4T = OnnxTensor.createTensor(ortEnv, FloatBuffer.wrap(rState[3]), rShape[3]);
                        OnnxTensor dsT = OnnxTensor.createTensor(ortEnv, FloatBuffer.wrap(new float[]{dsRatio}), new long[]{1});
                        Map<String, OnnxTensor> inputs = new HashMap<>();
                        inputs.put("src", srcT);
                        inputs.put("r1i", r1T);
                        inputs.put("r2i", r2T);
                        inputs.put("r3i", r3T);
                        inputs.put("r4i", r4T);
                        inputs.put("downsample_ratio", dsT);

                        OrtSession.Result res = ortSess.run(inputs);
                        try {
                            OnnxTensor phaT = (OnnxTensor) res.get(1);
                            FloatBuffer pBuf = phaT.getFloatBuffer();
                            for (int idx = 0; idx < totalPx; idx++) {
                                float a = pBuf.get(idx);
                                if (a < 0f) a = 0f; else if (a > 1f) a = 1f;
                                int g = Math.round(a * 255f);
                                outPx[idx] = 0xFF000000 | (g << 16) | (g << 8) | g;
                                if (needWallSample && a < 0.04f) {
                                    int y = idx / mw;
                                    int x = idx - y * mw;
                                    if (y < (mh / 2) && (x < mw / 5 || x > (mw * 4) / 5)) {
                                        int c = sampleRgb[idx];
                                        wallR += (c >> 16) & 0xFF;
                                        wallG += (c >> 8) & 0xFF;
                                        wallB += c & 0xFF;
                                        wallCount++;
                                    }
                                }
                            }
                            for (int ri = 0; ri < 4; ri++) {
                                OnnxTensor rOut = (OnnxTensor) res.get(2 + ri);
                                rShape[ri] = rOut.getInfo().getShape();
                                FloatBuffer rb = rOut.getFloatBuffer();
                                int rLen = rb.remaining();
                                if (rState[ri].length != rLen) rState[ri] = new float[rLen];
                                rb.get(rState[ri]);
                            }
                        } finally {
                            res.close();
                            srcT.close(); r1T.close(); r2T.close(); r3T.close(); r4T.close(); dsT.close();
                        }
                    } else if (mlkitSeg != null) {
                        Bitmap tmpBmp = Bitmap.createBitmap(sampleRgb, mw, mh, Bitmap.Config.ARGB_8888);
                        InputImage img = InputImage.fromBitmap(tmpBmp, 0);
                        SegmentationMask mask = Tasks.await(mlkitSeg.process(img));
                        tmpBmp.recycle();
                        ByteBuffer mBuf = mask.getBuffer();
                        int maskW = mask.getWidth();
                        int maskH = mask.getHeight();
                        mBuf.rewind();
                        for (int y = 0; y < mh; y++) {
                            float fy = (y * (maskH - 1f)) / Math.max(1, mh - 1);
                            int y0 = (int) fy;
                            int y1 = Math.min(maskH - 1, y0 + 1);
                            float wy = fy - y0;
                            int rowOff = y * mw;
                            for (int x = 0; x < mw; x++) {
                                float fx = (x * (maskW - 1f)) / Math.max(1, mw - 1);
                                int x0 = (int) fx;
                                int x1 = Math.min(maskW - 1, x0 + 1);
                                float wx = fx - x0;
                                float c00 = mBuf.getFloat((y0 * maskW + x0) * 4);
                                float c10 = mBuf.getFloat((y0 * maskW + x1) * 4);
                                float c01 = mBuf.getFloat((y1 * maskW + x0) * 4);
                                float c11 = mBuf.getFloat((y1 * maskW + x1) * 4);
                                float rawConf = (c00 * (1f - wx) + c10 * wx) * (1f - wy) + (c01 * (1f - wx) + c11 * wx) * wy;
                                if (rawConf < 0f) rawConf = 0f; else if (rawConf > 1f) rawConf = 1f;
                                int idx = rowOff + x;
                                float sm = hasPrev && Math.abs(rawConf - prevMask[idx]) < 0.30f ? (prevMask[idx] * 0.22f + rawConf * 0.78f) : rawConf;
                                prevMask[idx] = sm;
                                int g = Math.round(sm * 255f);
                                outPx[idx] = 0xFF000000 | (g << 16) | (g << 8) | g;
                                if (needWallSample && sm < 0.06f && y < (mh / 3) && (x < mw / 5 || x > (mw * 4) / 5)) {
                                    int c = sampleRgb[idx];
                                    wallR += (c >> 16) & 0xFF;
                                    wallG += (c >> 8) & 0xFF;
                                    wallB += c & 0xFF;
                                    wallCount++;
                                }
                            }
                        }
                        hasPrev = true;
                    }

                    matteBmp.setPixels(outPx, 0, mw, 0, 0, mw, mh);
                    Canvas cv = inputSurface.lockCanvas(null);
                    if (firstPtsUs < 0L) firstPtsUs = fPtsUs;
                    long normPtsUs = Math.max(0L, fPtsUs - firstPtsUs);
                    if (cv != null) {
                        cv.drawBitmap(matteBmp, null, dstRect, null);
                        inputSurface.unlockCanvasAndPost(cv);
                        ptsQueue.addLast(normPtsUs);
                    }
                    writtenFrames++;

                    // Drain encoder buffers preserving real PTS
                    while (true) {
                        int eo = enc.dequeueOutputBuffer(encBi, 0);
                        if (eo == MediaCodec.INFO_TRY_AGAIN_LATER) break;
                        if (eo == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            if (muxStarted) break;
                            trackIdx = muxer.addTrack(enc.getOutputFormat());
                            muxer.start();
                            muxStarted = true;
                        } else if (eo >= 0) {
                            ByteBuffer ob = enc.getOutputBuffer(eo);
                            if ((encBi.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) encBi.size = 0;
                            if (encBi.size > 0 && muxStarted && ob != null) {
                                ob.position(encBi.offset);
                                ob.limit(encBi.offset + encBi.size);
                                Long _qp = ptsQueue.pollFirst();
                                long _mp = (_qp != null) ? _qp : (lastMuxPtsUs >= 0L ? lastMuxPtsUs + stepUs : 0L);
                                if (_mp <= lastMuxPtsUs) _mp = lastMuxPtsUs + 1L;
                                lastMuxPtsUs = _mp;
                                encBi.presentationTimeUs = _mp;
                                muxer.writeSampleData(trackIdx, ob, encBi);
                            }
                            enc.releaseOutputBuffer(eo, false);
                        }
                    }

                    if (writtenFrames % 5 == 0 || writtenFrames == totalFrames) {
                        JSObject ev = new JSObject();
                        ev.put("done", Math.min(writtenFrames, totalFrames));
                        ev.put("total", totalFrames);
                        ev.put("pct", Math.min(99, Math.round((writtenFrames * 100f) / Math.max(1, totalFrames))));
                        ev.put("engine", useRvm ? "RVM" : "MLKit");
                        notifyListeners("matteProgress", ev);
                    }
                }

                matteBmp.recycle();

                if (!cancelled && activeRunId.get() == myRunId) {
                    enc.signalEndOfInputStream();
                    long drainDeadline = System.currentTimeMillis() + 5000L;
                    while (System.currentTimeMillis() < drainDeadline) {
                        int eo = enc.dequeueOutputBuffer(encBi, 10_000L);
                        if (eo == MediaCodec.INFO_TRY_AGAIN_LATER) continue;
                        if (eo == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                            if (!muxStarted) {
                                trackIdx = muxer.addTrack(enc.getOutputFormat());
                                muxer.start();
                                muxStarted = true;
                            }
                        } else if (eo >= 0) {
                            ByteBuffer ob = enc.getOutputBuffer(eo);
                            if ((encBi.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) encBi.size = 0;
                            if (encBi.size > 0 && muxStarted && ob != null) {
                                ob.position(encBi.offset);
                                ob.limit(encBi.offset + encBi.size);
                                Long _qp = ptsQueue.pollFirst();
                                long _mp = (_qp != null) ? _qp : (lastMuxPtsUs >= 0L ? lastMuxPtsUs + stepUs : 0L);
                                if (_mp <= lastMuxPtsUs) _mp = lastMuxPtsUs + 1L;
                                lastMuxPtsUs = _mp;
                                encBi.presentationTimeUs = _mp;
                                muxer.writeSampleData(trackIdx, ob, encBi);
                            }
                            enc.releaseOutputBuffer(eo, false);
                            if ((encBi.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
                        }
                    }
                }

                if (cancelled || activeRunId.get() != myRunId) {
                    if (outFile.exists()) outFile.delete();
                    call.reject("Matte generation cancelled");
                    return;
                }

                JSArray wallArr = new JSArray();
                if (wallCount > 0) {
                    wallArr.put(Math.round((wallR / wallCount) * 1000.0 / 255.0) / 1000.0);
                    wallArr.put(Math.round((wallG / wallCount) * 1000.0 / 255.0) / 1000.0);
                    wallArr.put(Math.round((wallB / wallCount) * 1000.0 / 255.0) / 1000.0);
                } else {
                    wallArr.put(0.9); wallArr.put(0.9); wallArr.put(0.9);
                }

                JSObject res = new JSObject();
                res.put("path", outFile.getAbsolutePath());
                res.put("uri", Uri.fromFile(outFile).toString());
                res.put("width", mw);
                res.put("height", mh);
                res.put("frames", writtenFrames);
                res.put("engine", useRvm ? "RVM" : "MLKit");
                res.put("wallRgb", wallArr);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("generateArollMatte failed: " + e.getMessage());
            } finally {
                if (ortSess != null) { try { ortSess.close(); } catch (Exception ignored) {} }
                if (mlkitSeg != null) { try { mlkitSeg.close(); } catch (Exception ignored) {} }
                if (dec != null) { try { dec.stop(); dec.release(); } catch (Exception ignored) {} }
                if (enc != null) { try { enc.stop(); enc.release(); } catch (Exception ignored) {} }
                if (muxer != null) { try { if (muxStarted) muxer.stop(); muxer.release(); } catch (Exception ignored) {} }
                try { extractor.release(); } catch (Exception ignored) {}
                try { mmr.release(); } catch (Exception ignored) {}
            }
        });
    }

}
