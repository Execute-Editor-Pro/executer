
      (function () {
        const PARTS_STORAGE_KEY = "executor_json_parts_v2";
        const $id = (id) => document.getElementById(id);

        function loadParts() {
          try {
            const raw = localStorage.getItem(PARTS_STORAGE_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
          } catch (e) {
            return [];
          }
        }

        function saveParts(parts) {
          try {
            localStorage.setItem(PARTS_STORAGE_KEY, JSON.stringify(parts));
            return true;
          } catch (e) {
            if (typeof showToast === "function") showToast("⚠️ Storage full — purane parts clear karein");
            return false;
          }
        }

        function unwrapStyleObj(rawObj) {
          if (rawObj && typeof rawObj === "object" && Array.isArray(rawObj.styles) && rawObj.styles.length && typeof rawObj.styles[0] === "object") {
            return Object.assign({}, rawObj.styles[0], {
              partIndex: rawObj.partIndex != null ? rawObj.partIndex : rawObj.styles[0].partIndex,
              chunkIndex: rawObj.chunkIndex != null ? rawObj.chunkIndex : rawObj.styles[0].chunkIndex,
              totalChunks: rawObj.totalChunks != null ? rawObj.totalChunks : rawObj.styles[0].totalChunks,
            });
          }
          return rawObj;
        }

        function extractJsonObj(rawText) {
          const t = String(rawText || "").trim();
          const m = t.match(/\{[\s\S]*\}/);
          if (!m) throw new Error("No JSON object found in textarea");
          let s = m[0];
          // Auto-close missing ] / } if mobile copy dropped final brace
          const stack = [];
          let inStr = false, esc = false;
          for (let i = 0; i < s.length; i++) {
            const ch = s[i];
            if (inStr) {
              if (esc) esc = false;
              else if (ch === "\\") esc = true;
              else if (ch === '"') inStr = false;
            } else {
              if (ch === '"') inStr = true;
              else if (ch === "{") stack.push("}");
              else if (ch === "[") stack.push("]");
              else if ((ch === "}" || ch === "]") && stack.length && stack[stack.length - 1] === ch) stack.pop();
            }
          }
          if (stack.length) s += stack.reverse().join("");
          return JSON.parse(s);
        }

        function calcFingerprint(obj) {
          try {
            const u = unwrapStyleObj(obj || {});
            const br = Array.isArray(u.broll) ? u.broll.map((x) => `${x && x.start}:${x && x.end}:${x && (x.id || x.query || "")}`).join(",") : "";
            const pp = Array.isArray(u.popups) ? u.popups.map((x) => `${x && x.start}:${x && x.end}:${x && (x.text || x.title || "")}`).join(",") : "";
            const gx = Array.isArray(u.dynamicGfx) ? u.dynamicGfx.map((x) => `${x && x.start}:${x && x.end}:${x && (x.technique || x.id || "")}`).join(",") : "";
            const sx = Array.isArray(u.sfx) ? u.sfx.map((x) => `${x && (x.start != null ? x.start : x.time)}:${x && (x.type || x.id || "")}`).join(",") : "";
            return `${Number(u.partIndex) || ""}|${Number(u.chunkIndex) || ""}|${br}|${pp}|${gx}|${sx}`;
          } catch (e) {
            return "";
          }
        }

        function getOrderedEntries(parts) {
          return parts.map((p, origIdx) => ({ entry: p, origIdx })).sort((a, b) => {
            const pa = Number(a.entry && a.entry.partIndex) || 0;
            const pb = Number(b.entry && b.entry.partIndex) || 0;
            if (pa !== pb) return pa - pb;
            const ca = Number(a.entry && a.entry.chunkIndex) || 0;
            const cb = Number(b.entry && b.entry.chunkIndex) || 0;
            if (ca && cb && ca !== cb) return ca - cb;
            const sa = Number(a.entry && a.entry.seq) || (a.origIdx + 1);
            const sb = Number(b.entry && b.entry.seq) || (b.origIdx + 1);
            if (sa !== sb) return sa - sb;
            return (Number(a.entry && a.entry.savedAt) || 0) - (Number(b.entry && b.entry.savedAt) || 0);
          });
        }

        function summarizePart(rawObj, fallbackIdx) {
          const obj = unwrapStyleObj(rawObj || {});
          const br = Array.isArray(obj.broll) ? obj.broll.length : 0;
          const pp = Array.isArray(obj.popups) ? obj.popups.length : 0;
          const gx = Array.isArray(obj.dynamicGfx) ? obj.dynamicGfx.length : 0;
          const sx = Array.isArray(obj.sfx) ? obj.sfx.length : 0;
          const times = [];
          ["broll", "popups", "arollClips", "dynamicGfx"].forEach((k) => {
            if (!Array.isArray(obj[k])) return;
            obj[k].forEach((it) => {
              if (it && Number.isFinite(Number(it.start))) times.push(Number(it.start));
              if (it && Number.isFinite(Number(it.end))) times.push(Number(it.end));
            });
          });
          const span = times.length ? `${Math.min(...times).toFixed(1)}s–${Math.max(...times).toFixed(1)}s` : "—";
          const pNum = Number(obj.partIndex) || (fallbackIdx + 1);
          const cNum = Number(obj.chunkIndex) || 0;
          return { pNum, cNum, br, pp, gx, sx, span };
        }

        function renderQueue() {
          const lbl = $id("jsonPartsQueueLabel");
          const list = $id("jsonPartsQueueList");
          if (!lbl || !list) return;
          const parts = loadParts();
          lbl.textContent = `Saved Parts: ${parts.length} (auto-saved on phone)`;
          list.innerHTML = "";
          if (!parts.length) {
            list.innerHTML = '<span style="font-size:10px;opacity:0.65;white-space:normal;">Paste Part 1 JSON → "+ Save Part" dabayein. Har chunk/part alag-alag save hoga (ek hi row me Part 1, Part 2, Part 3...).</span>';
            return;
          }
          const ordered = getOrderedEntries(parts);
          const partCounts = {};
          ordered.forEach(({ entry, origIdx }) => {
            const info = summarizePart(entry.data || {}, origIdx);
            const pKey = Number(entry.partIndex) || info.pNum;
            partCounts[pKey] = (partCounts[pKey] || 0) + 1;
          });
          const partSeen = {};
          ordered.forEach(({ entry, origIdx }) => {
            const info = summarizePart(entry.data || {}, origIdx);
            const pKey = Number(entry.partIndex) || info.pNum;
            partSeen[pKey] = (partSeen[pKey] || 0) + 1;
            const labelText = partCounts[pKey] > 1
              ? `Part ${pKey}·${Number(entry.chunkIndex) || partSeen[pKey]}`
              : `Part ${pKey}`;
            const chip = document.createElement("div");
            chip.style.cssText = "flex:0 0 auto;white-space:nowrap;display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:8px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.35);font-size:10px;";
            chip.innerHTML = `<span style="color:#fff;font-weight:700;">${labelText}</span><span style="opacity:0.8;">${info.span} • B${info.br}/T${info.pp}/G${info.gx}</span>`;
            const del = document.createElement("button");
            del.type = "button";
            del.textContent = "×";
            del.title = `Remove ${labelText}`;
            del.style.cssText = "border:0;background:transparent;color:#fca5a5;font-weight:700;cursor:pointer;padding:0 2px;font-size:12px;line-height:1;";
            del.addEventListener("click", () => {
              const next = loadParts();
              next.splice(origIdx, 1);
              saveParts(next);
              renderQueue();
            });
            chip.appendChild(del);
            list.appendChild(chip);
          });
        }

        function mergeAllParts(parts) {
          const timeKeys = ["arollClips", "broll", "popups", "sfx", "cameraZoom", "dynamicGfx", "cinematicFx", "musicClips", "musicTracks", "musicEffects"];
          const merged = {
            partIndex: 1,
            styleLock: null,
            arollClips: [],
            broll: [],
            popups: [],
            sfx: [],
            cameraZoom: [],
            dynamicGfx: [],
            cinematicFx: [],
            musicClips: [],
            musicTracks: [],
            musicEffects: []
          };
          const ordered = getOrderedEntries(parts);
          let runningEnd = 0;
          let prevPartIdx = null;
          ordered.forEach(({ entry }, idx) => {
            let obj = unwrapStyleObj(entry && entry.data ? entry.data : {});
            const curPartIdx = Number(entry && entry.partIndex) || Number(obj.partIndex) || 1;
            if (idx === 0) {
              merged.aspectRatio = obj.aspectRatio || merged.aspectRatio;
              merged.styleLock = obj.styleLock || null;
              merged.musicMood = obj.musicMood || "";
              merged.musicVolume = obj.musicVolume;
              merged.colorGrade = obj.colorGrade;
            }
            const starts = [];
            ["broll", "popups", "arollClips", "dynamicGfx"].forEach((k) => {
              if (!Array.isArray(obj[k])) return;
              obj[k].forEach((it) => { if (it && Number.isFinite(Number(it.start))) starts.push(Number(it.start)); });
            });
            const minS = starts.length ? Math.min(...starts) : 0;
            // Auto-shift ONLY when moving to a genuinely newer video segment (partIndex increased), never across chunks of the same part
            const isNextVideoSegment = prevPartIdx !== null && curPartIdx > prevPartIdx;
            if (isNextVideoSegment && runningEnd >= 10 && minS < 5 && typeof window.shiftPartTimestamps === "function") {
              obj = window.shiftPartTimestamps(obj, timeKeys, Number(runningEnd.toFixed(2)));
            }
            timeKeys.forEach((k) => {
              if (Array.isArray(obj[k])) merged[k].push(...obj[k]);
            });
            // Keep running max end for next relative video part
            ["broll", "popups", "arollClips", "dynamicGfx"].forEach((k) => {
              if (!Array.isArray(obj[k])) return;
              obj[k].forEach((it) => {
                const ev = Number(it && (it.end != null ? it.end : it.start));
                if (Number.isFinite(ev) && ev > runningEnd) runningEnd = ev;
              });
            });
            prevPartIdx = curPartIdx;
          });
          // Deduplicate musicTracks with identical name+start
          const seenMt = new Set();
          merged.musicTracks = merged.musicTracks.filter((m) => {
            const key = `${m && m.name}|${m && m.start}`;
            if (seenMt.has(key)) return false;
            seenMt.add(key);
            return true;
          });
          return merged;
        }

        function bindQueueUI() {
          const saveBtn = $id("saveJsonPartBtn");
          const applyBtn = $id("applyAllPartsBtn");
          const clearBtn = $id("clearJsonPartsBtn");
          const input = $id("recipeInput");
          if (saveBtn && !saveBtn._bound) {
            saveBtn._bound = true;
            saveBtn.addEventListener("click", () => {
              try {
                const rawObj = extractJsonObj(input ? input.value : "");
                const obj = unwrapStyleObj(rawObj);
                const parts = loadParts();
                const fp = calcFingerprint(obj);
                if (fp && parts.some((p) => (p.fingerprint || calcFingerprint(p.data)) === fp)) {
                  if (typeof showToast === "function") showToast("⚠️ Ye exact JSON part/chunk pehle se saved hai (skip kiya)");
                  return;
                }
                const nextPartIdx = Number(obj.partIndex) || (parts.length + 1);
                const chunkIdx = Number(obj.chunkIndex) || 0;
                const nextSeq = parts.reduce((mx, p) => Math.max(mx, Number(p && p.seq) || 0), 0) + 1;
                obj.partIndex = nextPartIdx;
                const rec = {
                  seq: nextSeq,
                  partIndex: nextPartIdx,
                  chunkIndex: chunkIdx,
                  fingerprint: fp,
                  savedAt: Date.now(),
                  data: obj
                };
                parts.push(rec);
                if (saveParts(parts)) {
                  if (input) input.value = "";
                  renderQueue();
                  const samePartCount = parts.filter((p) => Number(p.partIndex) === nextPartIdx).length;
                  const lbl = samePartCount > 1 ? `Part ${nextPartIdx}·${chunkIdx || samePartCount}` : `Part ${nextPartIdx}`;
                  if (typeof showToast === "function") showToast(`✅ ${lbl} saved! (${parts.length} total — reload safe)`);
                }
              } catch (err) {
                alert("Part JSON invalid: " + (err && err.message ? err.message : err));
              }
            });
          }
          if (applyBtn && !applyBtn._bound) {
            applyBtn._bound = true;
            applyBtn.addEventListener("click", () => {
              const parts = loadParts();
              if (!parts.length) {
                if (typeof showToast === "function") showToast("Pehle + Save Part se kam se kam 1 part save karein");
                return;
              }
              const merged = mergeAllParts(parts);
              if (input) input.value = JSON.stringify(merged, null, 2);
              if (typeof showToast === "function") {
                showToast(`✅ Merged ${parts.length} parts → B:${merged.broll.length} T:${merged.popups.length} G:${merged.dynamicGfx.length}`);
              }
              const mainApply = $id("applyRecipeBtn");
              if (mainApply) mainApply.click();
            });
          }
          if (clearBtn && !clearBtn._bound) {
            clearBtn._bound = true;
            clearBtn.addEventListener("click", () => {
              if (!loadParts().length) return;
              if (!confirm("Saare saved JSON parts clear karein?")) return;
              localStorage.removeItem(PARTS_STORAGE_KEY);
              renderQueue();
            });
          }
          renderQueue();
        }

        window.executorJsonPartsQueue = { loadParts, saveParts, mergeAllParts, renderQueue };
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindQueueUI);
        else bindQueueUI();
      })();
    