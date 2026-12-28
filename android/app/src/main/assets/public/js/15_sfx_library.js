
      (function () {
        const DB_NAME = "ExecutorSfxLibraryDB";
        const STORE = "sfxItems";
        const PREFS_KEY = "executorAudioEnginePrefsV1";
        let _db = null;
        let _ctx = null;
        let _userItems = [];
        let _bundledItems = [];
        const _decodedCache = new Map();

        function getCtx() {
          if (!_ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) _ctx = new AC();
          }
          if (_ctx && _ctx.state === "suspended") { try { _ctx.resume(); } catch {} }
          return _ctx;
        }

        function loadPrefs() {
          try {
            const p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
            return {
              autoDuck: p.autoDuck !== false,
              duckDb: Number.isFinite(Number(p.duckDb)) ? Math.max(4, Math.min(20, Number(p.duckDb))) : 12
            };
          } catch {
            return { autoDuck: true, duckDb: 12 };
          }
        }
        function savePrefs(p) {
          try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch {}
        }

        // ---- Procedural WebAudio Synth Fallback (0 KB, 100% offline) ----
        const SfxSynth = {
          IDS: ["whoosh", "sub_hit", "riser", "pop", "ui_click", "shutter", "paper_flip", "glitch_tick", "ding_soft"],
          play(id, opts) {
            const ctx = getCtx();
            if (!ctx) return false;
            const now = ctx.currentTime;
            const vol = Math.max(0.02, Math.min(1.0, (opts && Number(opts.volume)) || 0.7));
            const pitch = Math.max(0.5, Math.min(2.0, (opts && Number(opts.pitch)) || 1.0));
            const master = ctx.createGain();
            master.gain.value = vol;
            if (typeof ctx.createStereoPanner === "function" && opts && Number.isFinite(Number(opts.pan))) {
              const panner = ctx.createStereoPanner();
              panner.pan.value = Math.max(-1, Math.min(1, Number(opts.pan)));
              master.connect(panner); panner.connect(ctx.destination);
            } else {
              master.connect(ctx.destination);
            }

            const makeNoise = (durSec) => {
              const len = Math.max(1, Math.floor(ctx.sampleRate * durSec));
              const buf = ctx.createBuffer(1, len, ctx.sampleRate);
              const ch = buf.getChannelData(0);
              for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
              const src = ctx.createBufferSource();
              src.buffer = buf;
              return src;
            };

            const key = String(id || "pop").toLowerCase();
            if (key === "whoosh" || key === "swish") {
              const n = makeNoise(0.45);
              const f = ctx.createBiquadFilter();
              f.type = "bandpass"; f.Q.value = 1.6;
              f.frequency.setValueAtTime(220 * pitch, now);
              f.frequency.exponentialRampToValueAtTime(2100 * pitch, now + 0.19);
              f.frequency.exponentialRampToValueAtTime(280 * pitch, now + 0.42);
              const g = ctx.createGain();
              g.gain.setValueAtTime(0.001, now);
              g.gain.linearRampToValueAtTime(0.75, now + 0.18);
              g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
              n.connect(f); f.connect(g); g.connect(master);
              n.start(now); n.stop(now + 0.45);
            } else if (key === "sub_hit" || key === "boom" || key === "hit") {
              const o = ctx.createOscillator();
              o.type = "sine";
              o.frequency.setValueAtTime(115 * pitch, now);
              o.frequency.exponentialRampToValueAtTime(34 * pitch, now + 0.45);
              const g = ctx.createGain();
              g.gain.setValueAtTime(0.95, now);
              g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
              o.connect(g); g.connect(master);
              o.start(now); o.stop(now + 0.56);
            } else if (key === "riser") {
              const n = makeNoise(1.25);
              const f = ctx.createBiquadFilter();
              f.type = "bandpass"; f.Q.value = 2.5;
              f.frequency.setValueAtTime(180 * pitch, now);
              f.frequency.exponentialRampToValueAtTime(4200 * pitch, now + 1.2);
              const g = ctx.createGain();
              g.gain.setValueAtTime(0.001, now);
              g.gain.exponentialRampToValueAtTime(0.85, now + 1.15);
              g.gain.exponentialRampToValueAtTime(0.001, now + 1.24);
              n.connect(f); f.connect(g); g.connect(master);
              n.start(now); n.stop(now + 1.25);
            } else if (key === "shutter" || key === "paper_flip" || key === "glitch_tick") {
              const dur = key === "paper_flip" ? 0.22 : (key === "shutter" ? 0.11 : 0.08);
              const n = makeNoise(dur);
              const f = ctx.createBiquadFilter();
              f.type = "highpass";
              f.frequency.value = (key === "glitch_tick" ? 2800 : (key === "shutter" ? 1600 : 900)) * pitch;
              const g = ctx.createGain();
              g.gain.setValueAtTime(0.7, now);
              g.gain.exponentialRampToValueAtTime(0.001, now + dur);
              n.connect(f); f.connect(g); g.connect(master);
              n.start(now); n.stop(now + dur);
            } else if (key === "ding_soft") {
              const o = ctx.createOscillator();
              o.type = "triangle";
              o.frequency.setValueAtTime(1046 * pitch, now);
              const g = ctx.createGain();
              g.gain.setValueAtTime(0.45, now);
              g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
              o.connect(g); g.connect(master);
              o.start(now); o.stop(now + 0.56);
            } else {
              // pop / ui_click
              const isClick = key === "ui_click";
              const o = ctx.createOscillator();
              o.type = "sine";
              o.frequency.setValueAtTime((isClick ? 1200 : 480) * pitch, now);
              o.frequency.exponentialRampToValueAtTime((isClick ? 300 : 140) * pitch, now + (isClick ? 0.045 : 0.095));
              const g = ctx.createGain();
              g.gain.setValueAtTime(0.65, now);
              g.gain.exponentialRampToValueAtTime(0.001, now + (isClick ? 0.05 : 0.11));
              o.connect(g); g.connect(master);
              o.start(now); o.stop(now + 0.12);
            }
            return true;
          }
        };
        window.SfxSynth = SfxSynth;

        // ---- Permanent Native Storage Real SFX Library (Zero IndexedDB) ----
        const SFX_IDX_KEY = "executorSfxIndex_v2";
        const _sfxMemBlobs = new Map();
        function _isNativeSfx() {
          try { return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform()); } catch { return false; }
        }
        function _getSfxFs() {
          return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
        }
        function _safeSfxName(s) {
          return String(s || "sfx").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "sfx";
        }
        function _loadSfxIdx() {
          try { const a = JSON.parse(localStorage.getItem(SFX_IDX_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
        }
        function _saveSfxIdx(arr) {
          try { localStorage.setItem(SFX_IDX_KEY, JSON.stringify(arr || [])); } catch {}
        }
        function _u8ToB64Sfx(u8) {
          const CHUNK = 0x8000; let out = "";
          for (let i = 0; i < u8.length; i += CHUNK) out += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + CHUNK, u8.length)));
          return btoa(out);
        }
        function _b64ToBlobSfx(b64, mime) {
          const bin = atob(b64); const u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          return new Blob([u8], { type: mime || "audio/mpeg" });
        }

        async function loadAllUserItems() {
          try {
            const list = _loadSfxIdx();
            const fs = _getSfxFs();
            const out = [];
            for (const meta of list) {
              if (!meta || !meta.id) continue;
              let blob = _sfxMemBlobs.get(meta.id) || null;
              if (!blob && _isNativeSfx() && fs && meta.rel) {
                try {
                  const r = await fs.readFile({ path: meta.rel, directory: "DOCUMENTS" });
                  if (r && r.data) {
                    blob = _b64ToBlobSfx(r.data, meta.mime);
                    _sfxMemBlobs.set(meta.id, blob);
                  }
                } catch {}
              }
              out.push(Object.assign({}, meta, blob ? { blob } : {}));
            }
            _userItems = out;
            return _userItems;
          } catch {
            return [];
          }
        }

        async function loadBundledCatalog() {
          try {
            const res = await fetch("assets/sfx/sfx_catalog.json", { cache: "no-store" });
            if (!res.ok) return [];
            const data = await res.json();
            const arr = Array.isArray(data) ? data : (Array.isArray(data.items) ? data.items : []);
            _bundledItems = arr.filter((x) => x && x.file).map((x, idx) => ({
              id: x.id || `bundled_${idx}`,
              name: x.name || x.file,
              category: x.category || "Other",
              url: x.file.startsWith("assets/") ? x.file : `assets/sfx/${x.file}`,
              durationSec: Number(x.durationSec) || 0,
              source: "bundled"
            }));
          } catch {
            _bundledItems = [];
          }
          return _bundledItems;
        }

        async function saveUserItem(rec) {
          if (!rec || !rec.id) return false;
          const meta = {
            id: rec.id,
            name: rec.name || rec.id,
            category: rec.category || "Other",
            durationSec: Number(rec.durationSec) || 0,
            peakOffsetSec: Number(rec.peakOffsetSec) || 0,
            source: rec.source || "user",
            mime: (rec.blob && rec.blob.type) || rec.mime || "audio/mpeg",
            uri: rec.uri || "",
            rel: rec.rel || ""
          };
          if (rec.blob) {
            _sfxMemBlobs.set(rec.id, rec.blob);
            const fs = _getSfxFs();
            if (_isNativeSfx() && fs) {
              const ext = meta.mime.includes("wav") ? ".wav" : meta.mime.includes("ogg") ? ".ogg" : ".mp3";
              const rel = `ExecutorPro/SFX/${_safeSfxName(rec.id)}${ext}`;
              const ab = await rec.blob.arrayBuffer();
              await fs.writeFile({ path: rel, data: _u8ToB64Sfx(new Uint8Array(ab)), directory: "DOCUMENTS", recursive: true });
              meta.rel = rel;
            }
          }
          const idx = _loadSfxIdx().filter((x) => x && x.id !== rec.id);
          idx.unshift(meta);
          _saveSfxIdx(idx);
          return true;
        }

        async function deleteUserItem(id) {
          const idx = _loadSfxIdx();
          const hit = idx.find((x) => x && x.id === id);
          if (hit && hit.rel && _isNativeSfx()) {
            const fs = _getSfxFs();
            if (fs) { try { await fs.deleteFile({ path: hit.rel, directory: "DOCUMENTS" }); } catch {} }
          }
          _saveSfxIdx(idx.filter((x) => x && x.id !== id));
          _sfxMemBlobs.delete(id);
          _decodedCache.delete(id);
          return true;
        }

        async function analyzeBlob(blob) {
          try {
            const ctx = getCtx();
            if (!ctx) return { durationSec: 0, peakOffsetSec: 0 };
            const ab = await blob.arrayBuffer();
            const buf = await ctx.decodeAudioData(ab.slice(0));
            const ch = buf.getChannelData(0);
            let maxAbs = 0, peakIdx = 0;
            const step = Math.max(1, Math.floor(ch.length / 4000));
            for (let i = 0; i < ch.length; i += step) {
              const a = Math.abs(ch[i]);
              if (a > maxAbs) { maxAbs = a; peakIdx = i; }
            }
            return {
              durationSec: Number(buf.duration.toFixed(2)),
              peakOffsetSec: Number((peakIdx / buf.sampleRate).toFixed(2))
            };
          } catch {
            return { durationSec: 0, peakOffsetSec: 0 };
          }
        }

        async function playItem(item, opts) {
          if (!item) return false;
          const ctx = getCtx();
          if (!ctx) return false;
          try {
            let buf = _decodedCache.get(item.id);
            if (!buf) {
              let ab = null;
              if (item.blob) ab = await item.blob.arrayBuffer();
              else if (item.url) {
                const r = await fetch(item.url);
                if (r.ok) ab = await r.arrayBuffer();
              }
              if (!ab) return false;
              buf = await ctx.decodeAudioData(ab.slice(0));
              _decodedCache.set(item.id, buf);
            }
            const src = ctx.createBufferSource();
            src.buffer = buf;
            if (opts && Number.isFinite(Number(opts.pitch))) src.playbackRate.value = Math.max(0.5, Math.min(2.0, Number(opts.pitch)));
            const g = ctx.createGain();
            g.gain.value = (opts && Number.isFinite(Number(opts.volume))) ? Math.max(0, Math.min(1.5, Number(opts.volume))) : 0.85;
            src.connect(g);
            if (typeof ctx.createStereoPanner === "function" && opts && Number.isFinite(Number(opts.pan))) {
              const panner = ctx.createStereoPanner();
              panner.pan.value = Math.max(-1, Math.min(1, Number(opts.pan)));
              g.connect(panner); panner.connect(ctx.destination);
            } else {
              g.connect(ctx.destination);
            }
            src.start(0);
            return true;
          } catch {
            return false;
          }
        }

        function allItems() { return _userItems.concat(_bundledItems); }

        const ExecutorSfxLib = {
          getAll: allItems,
          getPrefs: loadPrefs,
          resolveBest(cue) {
            const list = allItems();
            const q = String((cue && (cue.sfxId || cue.name || cue.label || cue.type || "")) || "").toLowerCase().trim();
            const cat = String((cue && cue.category) || "").toLowerCase().trim();
            if (list.length) {
              let hit = list.find((x) => x.id.toLowerCase() === q || x.name.toLowerCase() === q);
              if (hit) return { kind: "real", item: hit };
              if (q) {
                hit = list.find((x) => x.name.toLowerCase().includes(q) || q.includes(x.category.toLowerCase()));
                if (hit) return { kind: "real", item: hit };
              }
              if (cat) {
                hit = list.find((x) => x.category.toLowerCase() === cat);
                if (hit) return { kind: "real", item: hit };
              }
            }
            return { kind: "synth", synthId: (cue && cue.synthId) || (q.includes("boom") || q.includes("hit") ? "sub_hit" : (q.includes("rise") ? "riser" : (q.includes("paper") ? "paper_flip" : (q.includes("shut") ? "shutter" : (q.includes("click") ? "ui_click" : (q.includes("glitch") ? "glitch_tick" : (q.includes("ding") ? "ding_soft" : "whoosh"))))))) };
          },
          async playCue(cue, opts) {
            const r = this.resolveBest(cue);
            if (r.kind === "real") {
              const ok = await playItem(r.item, opts);
              if (ok) return true;
            }
            return SfxSynth.play(r.synthId || "whoosh", opts);
          },
          buildPromptBlock() {
            const list = allItems();
            const header = "\n\n### HYBRID SOUND DESIGN CONTRACT (AUTHORITATIVE — OVERRIDES LEGACY RULE #5 SFX NAMES)\n";
            if (!list.length) {
              return header + `- **Synth Fallback IDs:** Use \`"synthId"\` (\`whoosh\`, \`sub_hit\`, \`riser\`, \`pop\`, \`ui_click\`, \`shutter\`, \`paper_flip\`, \`glitch_tick\`, \`ding_soft\`), optional \`"pan": -1..1\`, \`"pitch": 0.8..1.2\`, and \`"musicEffects"\` (\`lowpass_muffle\`, \`duck_deep\`, \`silence_drop\`).`;
            }
            const lines = list.slice(0, 60).map((x) => `- \`${x.id}\` ("${x.name}" · ${x.category}${x.durationSec ? ` · ${x.durationSec}s` : ""})`);
            return header + `- **PREFER THESE SAVED REAL SFX FIRST** (match exact \`id\` or \`category\`):
${lines.join("\n")}
- Fallback to \`"synthId"\` (\`whoosh\`, \`sub_hit\`, \`riser\`, \`pop\`, \`ui_click\`, \`shutter\`, \`paper_flip\`, \`glitch_tick\`, \`ding_soft\`) only if none match.`;
          }
        };
        window.ExecutorSfxLib = ExecutorSfxLib;

        function renderUi() {
          const all = allItems();
          const badge = document.getElementById("sfxLibCountBadge");
          if (badge) badge.textContent = `${_userItems.length} saved${_bundledItems.length ? ` + ${_bundledItems.length} bundled` : ""}`;
          const stTxt = document.getElementById("sfxLibStatusText");
          if (stTxt) stTxt.textContent = `${_userItems.length} user · ${_bundledItems.length} bundled (assets/sfx)`;

          const prefs = loadPrefs();
          const duckChk = document.getElementById("sfxAutoDuckChk");
          const duckSl = document.getElementById("sfxAutoDuckSlider");
          const duckVal = document.getElementById("sfxAutoDuckVal");
          if (duckChk) duckChk.checked = prefs.autoDuck;
          if (duckSl) duckSl.value = String(prefs.duckDb);
          if (duckVal) duckVal.textContent = `-${prefs.duckDb} dB`;

          const listEl = document.getElementById("sfxLibList");
          if (!listEl) return;
          const filterCat = (document.getElementById("sfxFilterCatSel") || {}).value || "ALL";
          const shown = filterCat === "ALL" ? all : all.filter((x) => x.category === filterCat);
          listEl.innerHTML = "";
          if (!shown.length) {
            listEl.innerHTML = `<div style="padding:18px;text-align:center;color:#94a3b8;font-size:11.5px;border:1px dashed rgba(255,255,255,0.16);border-radius:10px;">Abhi koi real SFX saved nahi hai. Upar <strong>+ Import Real SFX</strong> se .mp3/.wav/.ogg add karein — ya niche synthetic fallback try karein.</div>`;
            return;
          }
          shown.forEach((it) => {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.1);font-size:11px;";
            row.innerHTML = `<div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1;">
                <span style="padding:2px 6px;border-radius:99px;font-size:9.5px;background:rgba(56,189,248,0.18);color:#7dd3fc;flex-shrink:0;">${it.category}</span>
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#f1f5f9;font-weight:600;">${it.name}</span>
                <span style="font-size:9.5px;color:#94a3b8;flex-shrink:0;">${it.durationSec ? it.durationSec + "s" : ""}${it.source === "bundled" ? " · APK" : ""}</span>
              </div>
              <div style="display:flex;gap:4px;flex-shrink:0;">
                <button class="btn sfx-lib-play" data-id="${it.id}" type="button" style="padding:2px 7px;font-size:10.5px;">▶</button>
                ${it.source === "user" ? `<button class="btn sfx-lib-del" data-id="${it.id}" type="button" style="padding:2px 7px;font-size:10.5px;color:#fca5a5;">×</button>` : ""}
              </div>`;
            listEl.appendChild(row);
          });
        }

        document.addEventListener("click", async (ev) => {
          const openBtn = ev.target && ev.target.closest ? ev.target.closest("#openSfxLibBtn") : null;
          if (openBtn) {
            const win = document.getElementById("winSfxLibrary");
            if (win) win.classList.add("open");
            renderUi();
            return;
          }
          const impBtn = ev.target && ev.target.closest ? ev.target.closest("#sfxImportBtn") : null;
          if (impBtn) {
            const inp = document.getElementById("sfxImportFileInp");
            if (inp) inp.click();
            return;
          }
          const synthBtn = ev.target && ev.target.closest ? ev.target.closest(".sfx-synth-test") : null;
          if (synthBtn) {
            SfxSynth.play(synthBtn.getAttribute("data-synth"), { volume: 0.8 });
            return;
          }
          const playBtn = ev.target && ev.target.closest ? ev.target.closest(".sfx-lib-play") : null;
          if (playBtn) {
            const id = playBtn.getAttribute("data-id");
            const it = allItems().find((x) => x.id === id);
            if (it) await playItem(it, { volume: 0.9 });
            return;
          }
          const delBtn = ev.target && ev.target.closest ? ev.target.closest(".sfx-lib-del") : null;
          if (delBtn) {
            const id = delBtn.getAttribute("data-id");
            await deleteUserItem(id);
            _userItems = _userItems.filter((x) => x.id !== id);
            renderUi();
          }
        });

        document.addEventListener("change", async (ev) => {
          if (ev.target && ev.target.id === "sfxImportFileInp") {
            const files = Array.from(ev.target.files || []);
            const cat = (document.getElementById("sfxImportCatSel") || {}).value || "Other";
            for (const f of files) {
              const cleanName = f.name.replace(/\.[^.]+$/, "").trim() || "SFX";
              const meta = await analyzeBlob(f);
              const rec = {
                id: "sfx_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
                name: cleanName,
                category: cat,
                blob: f,
                durationSec: meta.durationSec,
                peakOffsetSec: meta.peakOffsetSec,
                source: "user"
              };
              await saveUserItem(rec);
              _userItems.push(rec);
            }
            ev.target.value = "";
            renderUi();
            if (window.__editorRefBridge) window.__editorRefBridge.notify(`Imported ${files.length} real SFX permanently!`, "ok");
            return;
          }
          if (ev.target && ev.target.id === "sfxFilterCatSel") renderUi();
          if (ev.target && ev.target.id === "sfxAutoDuckChk") {
            const p = loadPrefs(); p.autoDuck = Boolean(ev.target.checked); savePrefs(p); renderUi();
          }
        });

        document.addEventListener("input", (ev) => {
          if (ev.target && ev.target.id === "sfxAutoDuckSlider") {
            const p = loadPrefs(); p.duckDb = Number(ev.target.value) || 12; savePrefs(p);
            const dv = document.getElementById("sfxAutoDuckVal");
            if (dv) dv.textContent = `-${p.duckDb} dB`;
          }
        });

        Promise.all([loadAllUserItems(), loadBundledCatalog()]).then(renderUi);
      })();
    