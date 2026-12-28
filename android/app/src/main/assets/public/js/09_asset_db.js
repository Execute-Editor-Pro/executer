
      (function () {
        const DB_NAME = "ExecutorAssetDB";
        const STORE = "assets";

        function openDb() {
          return new Promise((resolve, reject) => {
            try {
              const req = indexedDB.open(DB_NAME, 1);
              req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
              };
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => reject(req.error);
            } catch (e) { reject(e); }
          });
        }

        async function put(id, blob, meta) {
          try {
            const db = await openDb();
            return new Promise((resolve) => {
              const tx = db.transaction(STORE, "readwrite");
              tx.objectStore(STORE).put({ id: String(id), blob, meta: meta || {}, savedAt: Date.now() });
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => resolve(false);
            });
          } catch { return false; }
        }

        async function getAll() {
          try {
            const db = await openDb();
            return new Promise((resolve) => {
              const tx = db.transaction(STORE, "readonly");
              const req = tx.objectStore(STORE).getAll();
              req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
              req.onerror = () => resolve([]);
            });
          } catch { return []; }
        }

        async function clearAll() {
          try {
            const db = await openDb();
            return new Promise((resolve) => {
              const tx = db.transaction(STORE, "readwrite");
              tx.objectStore(STORE).clear();
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => resolve(false);
            });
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
                if (AC && rec.blob.size <= 5 * 1024 * 1024) {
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
          if ((restoredAnim || restoredSfx) && typeof showToast === "function") {
            console.log(`ExecutorAssetDB restored: ${restoredAnim} anim images, ${restoredSfx} SFX`);
          }
        }

        window.ExecutorAssetDB = { put, getAll, clearAll, restoreAllAssets };
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(restoreAllAssets, 650));
        else setTimeout(restoreAllAssets, 650);
      })();
    