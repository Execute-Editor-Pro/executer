      (function () {
        const IDX_KEY = "executorAssetIndex_v2";
        const _memAssets = new Map();

        function isCapNative() {
          try {
            return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
          } catch { return false; }
        }
        function getFs() {
          return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
        }
        function safeName(s, fallback) {
          const clean = String(s || fallback || "asset").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
          return clean || (fallback || "asset");
        }
        function loadIndex() {
          try { const o = JSON.parse(localStorage.getItem(IDX_KEY) || "{}"); return (o && typeof o === "object") ? o : {}; } catch { return {}; }
        }
        function saveIndex(obj) {
          try { localStorage.setItem(IDX_KEY, JSON.stringify(obj || {})); } catch {}
        }
        function u8ToB64(u8) {
          const CHUNK = 0x8000;
          let out = "";
          for (let i = 0; i < u8.length; i += CHUNK) {
            out += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + CHUNK, u8.length)));
          }
          return btoa(out);
        }
        function b64ToBlob(b64, mime) {
          const bin = atob(b64);
          const u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          return new Blob([u8], { type: mime || "application/octet-stream" });
        }

        async function put(id, blob, meta) {
          try {
            const key = String(id || "");
            if (!key || !blob) return false;
            const m = meta || {};
            const mime = blob.type || m.mime || "application/octet-stream";
            _memAssets.set(key, { id: key, blob, meta: m, savedAt: Date.now() });
            const fs = getFs();
            if (isCapNative() && fs) {
              const ext = (mime.includes("png") ? ".png" : mime.includes("jpeg") ? ".jpg" : mime.includes("webp") ? ".webp" : mime.includes("mpeg") ? ".mp3" : mime.includes("wav") ? ".wav" : mime.includes("ogg") ? ".ogg" : "");
              const rel = `ExecutorPro/Assets/${safeName(key, "asset")}${key.includes(".") ? "" : ext}`;
              const ab = await blob.arrayBuffer();
              await fs.writeFile({ path: rel, data: u8ToB64(new Uint8Array(ab)), directory: "DOCUMENTS", recursive: true });
              const idx = loadIndex();
              idx[key] = { id: key, rel, mime, meta: m, savedAt: Date.now() };
              saveIndex(idx);
            } else {
              const idx = loadIndex();
              idx[key] = { id: key, mime, meta: m, savedAt: Date.now() };
              saveIndex(idx);
            }
            return true;
          } catch (e) {
            console.warn("AssetStore put failed:", e);
            return false;
          }
        }

        async function getAll() {
          try {
            const idx = loadIndex();
            const keys = Object.keys(idx);
            if (!keys.length) return Array.from(_memAssets.values());
            const fs = getFs();
            const out = [];
            for (const key of keys) {
              const entry = idx[key];
              if (!entry) continue;
              if (_memAssets.has(key)) {
                out.push(_memAssets.get(key));
                continue;
              }
              if (isCapNative() && fs && entry.rel) {
                try {
                  const r = await fs.readFile({ path: entry.rel, directory: "DOCUMENTS" });
                  if (r && r.data) {
                    const rec = { id: key, blob: b64ToBlob(r.data, entry.mime), meta: entry.meta || {}, rel: entry.rel, savedAt: entry.savedAt || 0 };
                    _memAssets.set(key, rec);
                    out.push(rec);
                  }
                } catch {}
              }
            }
            return out;
          } catch { return Array.from(_memAssets.values()); }
        }

        async function clearAll() {
          try {
            const idx = loadIndex();
            const fs = getFs();
            if (isCapNative() && fs) {
              for (const k of Object.keys(idx)) {
                if (idx[k] && idx[k].rel) {
                  try { await fs.deleteFile({ path: idx[k].rel, directory: "DOCUMENTS" }); } catch {}
                }
              }
            }
            _memAssets.clear();
            saveIndex({});
            return true;
          } catch { return false; }
        }

        async function restoreAllAssets() {
          const items = await getAll();
          if (!items.length) return;
          let restoredAnim = 0, restoredSfx = 0;
          for (const rec of items) {
            if (!rec || !rec.blob || !rec.meta) continue;
            if (rec.meta.kind === "anim") {
              try {
                const url = URL.createObjectURL(rec.blob);
                const im = new Image();
                im.onload = () => {
                  if (window.DynamicEngine && window.DynamicEngine.registerAsset) {
                    if (rec.meta.slotId) window.DynamicEngine.registerAsset(rec.meta.slotId, im);
                    if (rec.meta.key) window.DynamicEngine.registerAsset(rec.meta.key, im);
                  }
                };
                im.src = url;
                restoredAnim++;
              } catch {}
            } else if (rec.meta.kind === "sfx" && rec.meta.key) {
              try {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (AC) {
                  const ctx = new AC();
                  const ab = await rec.blob.arrayBuffer();
                  const buf = await ctx.decodeAudioData(ab.slice(0));
                  if (typeof window.__applyRestoredSfxBuffer === "function") {
                    window.__applyRestoredSfxBuffer(rec.meta.key, buf);
                  }
                  try { ctx.close(); } catch {}
                  restoredSfx++;
                }
              } catch {}
            }
          }
          if (restoredAnim || restoredSfx) {
            console.log(`Native AssetStore restored: ${restoredAnim} anim images, ${restoredSfx} SFX`);
          }
        }

        window.ExecutorAssetDB = { put, getAll, clearAll, restoreAllAssets };
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(restoreAllAssets, 650));
        else setTimeout(restoreAllAssets, 650);
      })();
