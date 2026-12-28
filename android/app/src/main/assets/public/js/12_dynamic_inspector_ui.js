
      (function () {
        const $d = (id) => document.getElementById(id);

        function getActiveItem() {
          const sel = $d("dynGfxSelect");
          const list = (window.DynamicEngine && window.DynamicEngine.state && window.DynamicEngine.state.gfxList) || [];
          if (!sel || !list.length) return null;
          return list.find((it) => it && it.id === sel.value) || list[0] || null;
        }

        function refreshPreviewNow() {
          try {
            if (typeof renderOverlayAt === "function" && typeof mainVideo !== "undefined" && mainVideo) {
              renderOverlayAt(mainVideo.currentTime || 0);
            }
          } catch {}
          if (typeof scheduleAutosave === "function") { try { scheduleAutosave(); } catch {} }
        }

        function saveDynState() {
          try {
            if (window.DynamicEngine && window.DynamicEngine.state) {
              localStorage.setItem("executor_dyn_v2_state", JSON.stringify({
                gfxList: window.DynamicEngine.state.gfxList || [],
                overrides: window.DynamicEngine.state.overrides || {}
              }));
            }
          } catch {}
        }

        // Extract likely human-readable hardcoded strings inside customCanvasJs (skip colors, fonts, API words)
        function extractDisplayStrings(code) {
          const found = [];
          const seen = new Set();
          const skip = /^(rgba?|hsla?|#[0-9a-f]{3,8}|center|left|right|top|bottom|middle|alphabetic|round|square|butt|miter|source-over|lighter|multiply|screen|overlay|none|2d|sans-serif|serif|monospace)$/i;
          const re = /(["'])([^"'\\]{2,60})\1/g;
          let m;
          while ((m = re.exec(String(code || ""))) !== null) {
            const s = m[2].trim();
            if (!s || seen.has(s) || skip.test(s) || /px\s+system-ui|font-|^\d+$/.test(s)) continue;
            if (/[A-Za-z0-9]/.test(s)) {
              seen.add(s);
              found.push(s);
            }
            if (found.length >= 16) break;
          }
          return found;
        }

        function makeInputRow(labelText, value, onChange, type) {
          const row = document.createElement("label");
          row.style.cssText = "display:flex;align-items:center;gap:6px;font-size:10.5px;color:#cbd5e1;";
          const sp = document.createElement("span");
          sp.style.cssText = "min-width:74px;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:0.85;";
          sp.textContent = labelText;
          const inp = document.createElement("input");
          inp.type = type || "text";
          inp.value = value != null ? String(value) : "";
          inp.style.cssText = "flex:1;min-width:0;padding:4px 6px;border-radius:5px;background:#020617;color:#f8fafc;border:1px solid rgba(148,163,184,.3);font-size:11px;";
          inp.addEventListener("input", () => onChange(type === "number" ? Number(inp.value) : inp.value));
          row.appendChild(sp);
          row.appendChild(inp);
          return row;
        }

        function populateEnhancedInspector() {
          const item = getActiveItem();
          const errBox = $d("dynErrorBox");
          const wrap = $d("dynDynamicFieldsWrap");
          const box = $d("dynDynamicFields");
          const sInp = $d("dynParamStart");
          const eInp = $d("dynParamEnd");
          const tBg = $d("dynParamTransBg");
          const codeEl = $d("dynCodeEdit");
          if (!item) {
            if (errBox) errBox.style.display = "none";
            if (wrap) wrap.style.display = "none";
            return;
          }
          item.params = item.params || {};
          if (sInp) sInp.value = Number(item.start || 0).toFixed(1);
          if (eInp) eInp.value = Number(item.end || 0).toFixed(1);
          if (tBg) tBg.checked = Boolean(item.params.transparentBg);
          if (codeEl) codeEl.value = String(item.customCanvasJs || "");

          const errMsg = (window.DynamicEngine && window.DynamicEngine.state && window.DynamicEngine.state.errors && window.DynamicEngine.state.errors[item.id]) || "";
          if (errBox) {
            errBox.textContent = errMsg;
            errBox.style.display = errMsg ? "block" : "none";
          }

          if (!box || !wrap) return;
          box.replaceChildren();
          let count = 0;

          // 1. All scalar params.* strings & numbers
          Object.keys(item.params).forEach((k) => {
            if (k === "transparentBg" || k === "accent" || k === "textColor" || k === "bgColor" || k === "backdropColor" || k === "secondaryColor") return;
            const val = item.params[k];
            if (typeof val === "string") {
              box.appendChild(makeInputRow(k, val, (v) => { item.params[k] = v; saveDynState(); refreshPreviewNow(); }, "text"));
              count++;
            } else if (typeof val === "number" && Number.isFinite(val)) {
              box.appendChild(makeInputRow(k, val, (v) => { if (Number.isFinite(v)) { item.params[k] = v; saveDynState(); refreshPreviewNow(); } }, "number"));
              count++;
            }
          });

          // 2. params.labels[] array items
          if (Array.isArray(item.params.labels)) {
            item.params.labels.forEach((lv, i) => {
              box.appendChild(makeInputRow(`label[${i + 1}]`, lv, (v) => { item.params.labels[i] = v; saveDynState(); refreshPreviewNow(); }, "text"));
              count++;
            });
          }

          // 3. params.values[] array items (numbers or {label, value})
          if (Array.isArray(item.params.values)) {
            item.params.values.forEach((vv, i) => {
              if (vv && typeof vv === "object") {
                if ("label" in vv) {
                  box.appendChild(makeInputRow(`bar[${i + 1}] lbl`, vv.label, (v) => { vv.label = v; saveDynState(); refreshPreviewNow(); }, "text"));
                  count++;
                }
                if ("value" in vv) {
                  box.appendChild(makeInputRow(`bar[${i + 1}] val`, vv.value, (v) => { if (Number.isFinite(v)) { vv.value = v; saveDynState(); refreshPreviewNow(); } }, "number"));
                  count++;
                }
              } else {
                box.appendChild(makeInputRow(`val[${i + 1}]`, vv, (v) => { if (Number.isFinite(v)) { item.params.values[i] = v; saveDynState(); refreshPreviewNow(); } }, "number"));
                count++;
              }
            });
          }

          // 4. Hardcoded display text literals inside customCanvasJs (live string patch!)
          const hc = extractDisplayStrings(item.customCanvasJs);
          if (hc.length && !String(item.customCanvasJs || "").includes("DynamicEngine.techniques[")) {
            const sep = document.createElement("div");
            sep.style.cssText = "font-size:9.5px;color:#7dd3fc;margin-top:4px;opacity:0.85;";
            sep.textContent = "Hardcoded text inside code (edit to replace):";
            box.appendChild(sep);
            hc.forEach((origStr) => {
              let currentStr = origStr;
              box.appendChild(makeInputRow("code txt", origStr, (newStr) => {
                if (currentStr === newStr || !item.customCanvasJs) return;
                item.customCanvasJs = item.customCanvasJs.split(currentStr).join(newStr);
                currentStr = newStr;
                if (codeEl) codeEl.value = item.customCanvasJs;
                if (window.DynamicEngine && window.DynamicEngine.state && window.DynamicEngine.state.compiled) {
                  window.DynamicEngine.state.compiled.delete(item.id);
                }
                saveDynState();
                refreshPreviewNow();
              }, "text"));
              count++;
            });
          }

          wrap.style.display = count > 0 ? "block" : "none";
        }

        function bindEnhancedInspector() {
          const sel = $d("dynGfxSelect");
          const openBtn = $d("openDynamicParamsBtn");
          const sInp = $d("dynParamStart");
          const eInp = $d("dynParamEnd");
          const tBg = $d("dynParamTransBg");
          const applyCode = $d("dynApplyCodeBtn");
          const codeEl = $d("dynCodeEdit");

          if (sel && !sel._enhBound) { sel._enhBound = true; sel.addEventListener("change", populateEnhancedInspector); }
          if (openBtn && !openBtn._enhBound) { openBtn._enhBound = true; openBtn.addEventListener("click", () => setTimeout(populateEnhancedInspector, 30)); }
          if (sInp && !sInp._enhBound) {
            sInp._enhBound = true;
            sInp.addEventListener("input", () => {
              const it = getActiveItem();
              const v = Number(sInp.value);
              if (it && Number.isFinite(v) && v >= 0) { it.start = v; if (it.end <= v) it.end = Number((v + 0.5).toFixed(1)); saveDynState(); refreshPreviewNow(); }
            });
          }
          if (eInp && !eInp._enhBound) {
            eInp._enhBound = true;
            eInp.addEventListener("input", () => {
              const it = getActiveItem();
              const v = Number(eInp.value);
              if (it && Number.isFinite(v) && v > it.start) { it.end = v; saveDynState(); refreshPreviewNow(); }
            });
          }
          if (tBg && !tBg._enhBound) {
            tBg._enhBound = true;
            tBg.addEventListener("change", () => {
              const it = getActiveItem();
              if (!it) return;
              it.params = it.params || {};
              it.params.transparentBg = Boolean(tBg.checked);
              saveDynState(); refreshPreviewNow();
            });
          }
          if (applyCode && !applyCode._enhBound) {
            applyCode._enhBound = true;
            applyCode.addEventListener("click", () => {
              const it = getActiveItem();
              if (!it || !codeEl) return;
              it.customCanvasJs = codeEl.value;
              if (window.DynamicEngine && window.DynamicEngine.state) {
                if (window.DynamicEngine.state.compiled) window.DynamicEngine.state.compiled.delete(it.id);
                if (window.DynamicEngine.state.errors) delete window.DynamicEngine.state.errors[it.id];
              }
              saveDynState();
              refreshPreviewNow();
              setTimeout(populateEnhancedInspector, 40);
              if (typeof showToast === "function") showToast("Code applied & re-rendered ✓");
            });
          }
        }

        window.openDynamicInspectorForId = function (id) {
          const openBtn = $d("openDynamicParamsBtn");
          if (openBtn) openBtn.click();
          setTimeout(() => {
            const sel = $d("dynGfxSelect");
            if (sel && id) {
              sel.value = id;
              sel.dispatchEvent(new Event("change"));
            }
            populateEnhancedInspector();
            const win = $d("winDynamicParams");
            if (win) win.classList.add("open");
          }, 25);
        };

        const _origBindEnh = bindEnhancedInspector;
        bindEnhancedInspector = function () {
          _origBindEnh();
          const copyBtn = $d("dynCopyRecreateBtn");
          const pasteBtn = $d("dynPasteReplaceBtn");
          const noteInp = $d("dynRecreateNote");
          const jsonTa = $d("dynReplaceJsonInput");

          if (copyBtn && !copyBtn._recBound) {
            copyBtn._recBound = true;
            copyBtn.addEventListener("click", async () => {
              const it = getActiveItem();
              if (!it) { if (typeof showToast === "function") showToast("Pehle koi GFX clip select karein"); return; }
              const note = (noteInp && noteInp.value.trim()) ? noteInp.value.trim() : "Make it cleaner, smoother, higher contrast, and visually match the spoken line.";
              const spec = {
                id: it.id,
                start: it.start,
                end: it.end,
                isFullScreen: Boolean(it.isFullScreen),
                technique: it.technique || "",
                params: it.params || {},
                customCanvasJs: it.customCanvasJs || ""
              };
              const prompt = `Recreate ONLY this ONE Executor PRO v2 dynamicGfx graphic object. Keep exact "id" (${JSON.stringify(it.id)}), "start" (${it.start}), and "end" (${it.end}).
USER CHANGE REQUEST: ${note}
RULES:
- Return ONLY valid JSON for ONE object (no markdown commentary).
- Read ALL visible words/titles/labels/numbers from "params.*" (NO hardcoded text in customCanvasJs).
- Draw strictly inside relative (0..w, 0..h) coordinates with crisp readable contrast.
- For 3d_pillar_chart, include "labels" and "unit". Never use 3d_sphere_globe for medical/nutrition topics.

CURRENT GRAPHIC JSON:
${JSON.stringify(spec, null, 2)}`;
              try {
                if (typeof copyTextReliable === "function") await copyTextReliable(prompt);
                else await navigator.clipboard.writeText(prompt);
                if (typeof showToast === "function") showToast(`🔁 Recreate prompt copied for "${it.id}" ✓`);
              } catch {
                if (typeof showToast === "function") showToast("Copy failed — retry karein");
              }
            });
          }

          if (pasteBtn && !pasteBtn._repBound) {
            pasteBtn._repBound = true;
            pasteBtn.addEventListener("click", async () => {
              const it = getActiveItem();
              if (!it) return;
              if (jsonTa && jsonTa.style.display === "none") {
                jsonTa.style.display = "block";
                // Auto-try reading clipboard once
                try {
                  const clipTxt = await navigator.clipboard.readText();
                  if (clipTxt && clipTxt.includes("{")) jsonTa.value = clipTxt;
                } catch {}
                if (!jsonTa.value.trim()) {
                  jsonTa.focus();
                  if (typeof showToast === "function") showToast("Naya JSON paste karke dubara Paste & Replace dabayein");
                  return;
                }
              }
              try {
                const raw = (jsonTa && jsonTa.value || "").trim();
                const m = raw.match(/\{[\s\S]*\}/);
                if (!m) throw new Error("No JSON object found");
                const newObj = JSON.parse(m[0]);
                const target = (newObj.dynamicGfx && Array.isArray(newObj.dynamicGfx) && newObj.dynamicGfx[0]) ? newObj.dynamicGfx[0] : newObj;
                if (target.technique != null) it.technique = target.technique;
                if (target.params && typeof target.params === "object") it.params = target.params;
                if (typeof target.customCanvasJs === "string") it.customCanvasJs = target.customCanvasJs;
                if (typeof target.isFullScreen === "boolean") it.isFullScreen = target.isFullScreen;
                if (Number.isFinite(Number(target.start))) it.start = Number(target.start);
                if (Number.isFinite(Number(target.end)) && Number(target.end) > it.start) it.end = Number(target.end);
                if (window.DynamicEngine && window.DynamicEngine.state) {
                  if (window.DynamicEngine.state.compiled) window.DynamicEngine.state.compiled.delete(it.id);
                  if (window.DynamicEngine.state.errors) delete window.DynamicEngine.state.errors[it.id];
                }
                if (jsonTa) { jsonTa.value = ""; jsonTa.style.display = "none"; }
                saveDynState();
                refreshPreviewNow();
                if (typeof renderTimeline === "function") renderTimeline();
                populateEnhancedInspector();
                if (typeof showToast === "function") showToast(`✅ "${it.id}" replaced & saved (baaki timeline untouched)`);
              } catch (err) {
                alert("Replacement JSON invalid: " + (err && err.message ? err.message : err));
              }
            });
          }
        };

        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindEnhancedInspector);
        else bindEnhancedInspector();
      })();
    