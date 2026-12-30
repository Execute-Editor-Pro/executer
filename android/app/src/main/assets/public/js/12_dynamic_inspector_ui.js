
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

        function injectWinPolishAndColors() {
          if (!document.getElementById("dynWinPolishV2")) {
            const st = document.createElement("style");
            st.id = "dynWinPolishV2";
            st.textContent = `
              #winDynamicParams.open {
                bottom: 0 !important;
                top: auto !important;
                left: 0 !important;
                right: 0 !important;
                margin: 0 !important;
                max-height: 82vh !important;
                height: auto !important;
                display: flex !important;
                flex-direction: column !important;
                padding-bottom: env(safe-area-inset-bottom, 0px) !important;
                z-index: 9990 !important;
              }
              #winDynamicParams .win-head {
                padding: 10px 14px 8px !important;
                flex: 0 0 auto !important;
              }
              #winDynamicParams .win-body {
                flex: 1 1 auto !important;
                min-height: 0 !important;
                overflow-y: auto !important;
                -webkit-overflow-scrolling: touch !important;
                padding: 8px 12px 14px !important;
                display: flex !important;
                flex-direction: column !important;
                gap: 8px !important;
              }
              #winDynamicParams .win-body > * {
                flex: 0 0 auto !important;
                overflow: visible !important;
              }
              #winDynamicParams .win-foot {
                flex: 0 0 auto !important;
                padding: 8px 12px !important;
              }
              body:has(#winDynamicParams.open) .toast,
              body:has(#winDynamicParams.open) #toast {
                bottom: auto !important;
                top: 72px !important;
                z-index: 99999 !important;
              }
              .dyn-indiv-clr-grid {
                display: grid;
                grid-template-columns: repeat(5, minmax(0, 1fr));
                gap: 6px;
                margin-top: 6px;
                padding-top: 6px;
                border-top: 1px solid rgba(148, 163, 184, 0.18);
              }
              .dyn-indiv-clr-item {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 3px;
                font-size: 9.5px;
                color: #cbd5e1;
              }
              .dyn-indiv-clr-item input[type="color"] {
                width: 100%;
                height: 26px;
                padding: 0;
                border: 1px solid rgba(148, 163, 184, 0.35);
                border-radius: 6px;
                background: transparent;
                cursor: pointer;
              }
            `;
            document.head.appendChild(st);
          }

          if (!document.getElementById("dynIndivColorsWrap")) {
            const anchor = $d("dynParamTextClr") || $d("dynParamAccent") || $d("dynParamBgClr");
            const card = anchor && anchor.closest ? (anchor.closest(".param-group, .card, .dyn-section, div") && anchor.closest(".win-body > div")) : null;
            const host = card || ($d("winDynamicParams") && $d("winDynamicParams").querySelector(".win-body"));
            if (host) {
              const wrap = document.createElement("div");
              wrap.id = "dynIndivColorsWrap";
              wrap.style.cssText = "width:100%;margin-top:4px;";
              wrap.innerHTML = `
                <div style="display:flex;align-items:center;justify-content:space-between;font-size:9.5px;letter-spacing:0.05em;color:#7dd3fc;font-weight:700;">
                  <span>INDIVIDUAL COLORS (SEPARATE)</span>
                  <button type="button" id="dynIndivClrResetBtn" style="font-size:9.5px;padding:2px 6px;border-radius:5px;background:rgba(148,163,184,0.16);color:#e2e8f0;border:1px solid rgba(148,163,184,0.3);">↺ Reset</button>
                </div>
                <div class="dyn-indiv-clr-grid">
                  <label class="dyn-indiv-clr-item"><span>Title</span><input type="color" id="dynClrTitle" value="#ffffff" data-ov-key="titleColor"></label>
                  <label class="dyn-indiv-clr-item"><span>Subtitle</span><input type="color" id="dynClrSub" value="#cbd5e1" data-ov-key="subtitleColor"></label>
                  <label class="dyn-indiv-clr-item"><span>Label</span><input type="color" id="dynClrLabel" value="#38bdf8" data-ov-key="labelColor"></label>
                  <label class="dyn-indiv-clr-item"><span>Anim</span><input type="color" id="dynClrAnim" value="#2dd4bf" data-ov-key="animColor"></label>
                  <label class="dyn-indiv-clr-item"><span>BG</span><input type="color" id="dynClrBgIndiv" value="#0f172a" data-ov-key="bgColor"></label>
                </div>
              `;
              host.appendChild(wrap);
            }
          }
        }

        function syncIndivColorPickers() {
          const it = getActiveItem();
          if (!it || !window.DynamicEngine || !window.DynamicEngine.state) return;
          const ov = (window.DynamicEngine.state.overrides && window.DynamicEngine.state.overrides[it.id]) || {};
          const p = it.params || {};
          const setC = (id, val, def) => {
            const el = $d(id);
            if (!el) return;
            const s = String(val || def || "#ffffff");
            if (/^#[0-9a-f]{6}$/i.test(s)) el.value = s;
          };
          setC("dynClrTitle", ov.titleColor || p.titleColor || p.textColor, "#ffffff");
          setC("dynClrSub", ov.subtitleColor || p.subtitleColor || p.textColor, "#cbd5e1");
          setC("dynClrLabel", ov.labelColor || p.labelColor || p.accent, "#38bdf8");
          setC("dynClrAnim", ov.animColor || p.animColor || p.accent || p.accentColor, "#2dd4bf");
          setC("dynClrBgIndiv", ov.bgColor || p.bgColor || p.bg, "#0f172a");
        }

        function extractFirstBalancedJsonObj(rawText) {
          let s = String(rawText || "").trim();
          // Strip markdown code fences cleanly
          s = s.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
          const start = s.indexOf("{");
          if (start < 0) return null;
          let depth = 0, inStr = false, esc = false;
          for (let i = start; i < s.length; i++) {
            const ch = s[i];
            if (inStr) {
              if (esc) { esc = false; continue; }
              if (ch === "\\") { esc = true; continue; }
              if (ch === '"') inStr = false;
              continue;
            }
            if (ch === '"') { inStr = true; continue; }
            if (ch === "{") depth++;
            else if (ch === "}") {
              depth--;
              if (depth === 0) return s.slice(start, i + 1);
            }
          }
          return null;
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
          injectWinPolishAndColors();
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
            if (k === "transparentBg" || k === "accent" || k === "textColor" || k === "bgColor" || k === "backdropColor" || k === "secondaryColor" || k === "titleColor" || k === "subtitleColor" || k === "labelColor" || k === "animColor") return;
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
          syncIndivColorPickers();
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

        document.addEventListener("input", (ev) => {
          const el = ev.target;
          if (!el || !el.getAttribute) return;
          const ovKey = el.getAttribute("data-ov-key");
          if (!ovKey) return;
          const it = getActiveItem();
          if (!it || !window.DynamicEngine || !window.DynamicEngine.state) return;
          window.DynamicEngine.state.overrides = window.DynamicEngine.state.overrides || {};
          const cur = Object.assign({}, window.DynamicEngine.state.overrides[it.id] || {});
          cur[ovKey] = el.value;
          window.DynamicEngine.state.overrides[it.id] = cur;
          saveDynState();
          refreshPreviewNow();
        });

        document.addEventListener("click", async (ev) => {
          const rstClr = ev.target && ev.target.closest ? ev.target.closest("#dynIndivClrResetBtn") : null;
          if (rstClr) {
            const it = getActiveItem();
            if (!it || !window.DynamicEngine || !window.DynamicEngine.state) return;
            const ov = window.DynamicEngine.state.overrides && window.DynamicEngine.state.overrides[it.id];
            if (ov) {
              delete ov.titleColor;
              delete ov.subtitleColor;
              delete ov.labelColor;
              delete ov.animColor;
              delete ov.bgColor;
              delete ov.textColor;
              delete ov.accent;
            }
            saveDynState();
            syncIndivColorPickers();
            refreshPreviewNow();
            if (typeof showToast === "function") showToast("Individual colors reset ✓");
            return;
          }

          const copyBtn = ev.target && ev.target.closest ? ev.target.closest("#dynCopyRecreateBtn") : null;
          if (copyBtn) {
            const it = getActiveItem();
            if (!it) { if (typeof showToast === "function") showToast("Pehle koi GFX clip select karein"); return; }
            const noteInp = $d("dynRecreateNote");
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
- Support optional params.titleColor, params.subtitleColor, params.labelColor, params.animColor, params.bgColor.

CURRENT GRAPHIC JSON:
${JSON.stringify(spec, null, 2)}`;
            try {
              if (typeof copyTextReliable === "function") await copyTextReliable(prompt);
              else await navigator.clipboard.writeText(prompt);
              if (typeof showToast === "function") showToast(`🔁 Recreate prompt copied for "${it.id}" ✓`);
            } catch {
              if (typeof showToast === "function") showToast("Copy failed — retry karein");
            }
            return;
          }

          const pasteBtn = ev.target && ev.target.closest ? ev.target.closest("#dynPasteReplaceBtn") : null;
          if (pasteBtn) {
            const it = getActiveItem();
            if (!it) { if (typeof showToast === "function") showToast("Pehle koi GFX clip select karein"); return; }
            const jsonTa = $d("dynReplaceJsonInput");
            const isHidden = jsonTa && getComputedStyle(jsonTa).display === "none";
            if (isHidden) {
              jsonTa.style.display = "block";
              if (!jsonTa.value.trim()) {
                try {
                  const clipTxt = await navigator.clipboard.readText();
                  if (clipTxt && clipTxt.includes("{")) jsonTa.value = clipTxt;
                } catch {}
              }
              if (!jsonTa.value.trim()) {
                jsonTa.focus();
                if (typeof showToast === "function") showToast("Naya JSON paste karke dubara Paste & Replace dabayein");
                return;
              }
            }
            try {
              let raw = (jsonTa && jsonTa.value || "").trim();
              if (!raw) {
                try { raw = (await navigator.clipboard.readText() || "").trim(); } catch {}
              }
              const balanced = extractFirstBalancedJsonObj(raw);
              if (!balanced) throw new Error("No valid JSON object found");
              const newObj = JSON.parse(balanced);
              const target = (newObj.dynamicGfx && Array.isArray(newObj.dynamicGfx) && newObj.dynamicGfx[0]) ? newObj.dynamicGfx[0] : newObj;
              if (target.technique != null) it.technique = target.technique;
              if (target.params && typeof target.params === "object") it.params = target.params;
              if (typeof target.customCanvasJs === "string") it.customCanvasJs = target.customCanvasJs;
              if (typeof target.isFullScreen === "boolean") it.isFullScreen = target.isFullScreen;
              if (Number.isFinite(Number(target.start))) it.start = Number(target.start);
              if (Number.isFinite(Number(target.end)) && Number(target.end) > it.start) it.end = Number(target.end);
              if (window.DynamicEngine && window.DynamicEngine.state) {
                if (window.DynamicEngine.state.compiled) {
                  window.DynamicEngine.state.compiled.delete(it.id);
                  if (target.id) window.DynamicEngine.state.compiled.delete(target.id);
                }
                if (window.DynamicEngine.state.errors) {
                  delete window.DynamicEngine.state.errors[it.id];
                  if (target.id) delete window.DynamicEngine.state.errors[target.id];
                }
              }
              if (jsonTa) { jsonTa.value = ""; jsonTa.style.display = "none"; }
              saveDynState();
              if (window.DynamicEngine && typeof window.DynamicEngine.saveState === "function") window.DynamicEngine.saveState();
              refreshPreviewNow();
              if (typeof renderTimeline === "function") renderTimeline();
              populateEnhancedInspector();
              if (typeof showToast === "function") showToast(`✅ "${it.id}" replaced & applied!`);
            } catch (err) {
              if (typeof showToast === "function") showToast("Invalid JSON: " + (err && err.message ? err.message : err));
              else alert("Replacement JSON invalid: " + (err && err.message ? err.message : err));
            }
          }
        });

        const _initEnhPolish = () => { bindEnhancedInspector(); injectWinPolishAndColors(); };
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", _initEnhPolish);
        else _initEnhPolish();
      })();
    