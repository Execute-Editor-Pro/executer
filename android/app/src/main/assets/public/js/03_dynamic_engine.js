
      (function () {
        const DYN_STORE_KEY = "executor_dyn_v2_state";
        const dyn = {
          gfxList: [],
          overrides: {},
          assetMap: {},
          partsQueue: [],
          compiled: new Map(),
        };

        function loadDynState() {
          try {
            const raw = localStorage.getItem(DYN_STORE_KEY);
            if (!raw) return;
            const d = JSON.parse(raw);
            if (Array.isArray(d.gfxList)) dyn.gfxList = d.gfxList;
            if (d.overrides && typeof d.overrides === "object") dyn.overrides = d.overrides;
            if (Array.isArray(d.partsQueue)) dyn.partsQueue = d.partsQueue;
          } catch (e) { console.warn("DynamicEngine load:", e); }
        }
        function saveDynState() {
          try {
            localStorage.setItem(DYN_STORE_KEY, JSON.stringify({
              gfxList: dyn.gfxList,
              overrides: dyn.overrides,
              partsQueue: dyn.partsQueue,
            }));
          } catch (e) {
            console.warn("DynamicEngine save:", e);
            if (typeof showToast === "function") showToast("GFX storage limit full — please export/save project.");
          }
        }

        function updateFabVisibility() {
          const btn = document.getElementById("openDynamicParamsBtn");
          if (btn) btn.style.display = dyn.gfxList.length ? "flex" : "none";
        }

        function getLayerBucket(item) {
          const lyr = String(item.layer || "").toLowerCase();
          if (lyr === "bg" || Number(item.zIndex) === 0) return "bg";
          if (lyr === "text" || Number(item.zIndex) >= 2) return "text";
          return "anim";
        }

        function isFullFrameItem(item) {
          if (!item) return false;
          if (item.isFullScreen === true || item.fullscreen === true) return true;
          if (String(item.layout || "").toLowerCase() === "fullscreen") return true;
          if (String(item.layer || "").toLowerCase() === "bg" || Number(item.zIndex) === 0) return true;
          return false;
        }

        function normalizeItem(g, idx) {
          const st = Math.max(0, Number(g.start) || 0);
          const en = Number(g.end) > st ? Number(g.end) : st + 3;
          const full = isFullFrameItem(g);
          return {
            id: String(g.id || `gfx_${idx + 1}_${Math.round(st * 10)}`),
            sceneId: String(g.sceneId || ""),
            name: String(g.name || g.id || `AI GFX ${idx + 1}`),
            technique: String(g.technique || ""),
            layer: String(g.layer || (g.zIndex === 0 ? "bg" : (Number(g.zIndex) >= 2 ? "text" : "anim"))),
            zIndex: g.zIndex != null ? Number(g.zIndex) : 1,
            start: st,
            end: en,
            isFullScreen: full,
            // Explicit clean framing defaults (no stray popup yPct drift!)
            x: g.x != null ? Number(g.x) : (g.anchorX != null ? Number(g.anchorX) : 0.5),
            y: g.y != null ? Number(g.y) : (g.anchorY != null ? Number(g.anchorY) : 0.5),
            anchorX: g.anchorX != null ? Number(g.anchorX) : (g.x != null ? Number(g.x) : 0.5),
            anchorY: g.anchorY != null ? Number(g.anchorY) : (g.y != null ? Number(g.y) : 0.5),
            scale: (Number.isFinite(Number(g.scale)) && Number(g.scale) > 0 && Number(g.scale) <= 4) ? Number(g.scale) : 1,
            opacity: g.opacity != null ? Math.max(0, Math.min(1, Number(g.opacity))) : 1,
            allowDuplicate: Boolean(g.allowDuplicate),
            assets: Array.isArray(g.assets) ? g.assets : [],
            params: (() => {
              const _meta = new Set(["id", "sceneId", "name", "technique", "layer", "zIndex", "start", "end", "isFullScreen", "x", "y", "anchorX", "anchorY", "scale", "opacity", "allowDuplicate", "assets", "params", "customCanvasJs", "anchorWord", "endAnchorWord", "synthId", "transition", "_origFraming", "assetAdjust"]);
              const _merged = {};
              Object.keys(g).forEach((k) => {
                if (!_meta.has(k) && g[k] !== undefined) _merged[k] = g[k];
              });
              if (g.params && typeof g.params === "object") Object.assign(_merged, g.params);
              return _merged;
            })(),
            customCanvasJs: typeof g.customCanvasJs === "string" ? g.customCanvasJs : "",
          };
        }

        function buildAutoAdaptedCode(rawCode, swapArgsMode) {
          const code = String(rawCode || "").trim();
          if (!code) return code;
          const m = code.match(/^(?:\/\/[^\n]*\n|\s)*function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/);
          if (!m) return code;
          const fnName = m[1];
          const afterHeader = code.slice(m[0].length);
          const alreadyCalled = new RegExp("\\b" + fnName + "\\s*\\(").test(afterHeader);
          if (alreadyCalled && !swapArgsMode) return code;
          const rawArgs = m[2].split(",").map((s) => s.trim().replace(/=.*$/, "").trim()).filter(Boolean);
          const mapArg = (name, idx) => {
            const k = String(name || "").toLowerCase();
            if (k === "ctx" || k === "c" || k === "g" || k === "context") return "ctx";
            if (k === "w" || k === "width" || k === "cw" || k === "vw") return swapArgsMode ? "t" : "w";
            if (k === "h" || k === "height" || k === "ch" || k === "vh") return swapArgsMode ? "dur" : "h";
            if (k === "t" || k === "time" || k === "localt" || k === "sec") return swapArgsMode ? "w" : "t";
            if (k === "dur" || k === "duration" || k === "d" || k === "len") return swapArgsMode ? "h" : "dur";
            if (k === "p" || k === "params" || k === "props" || k === "data" || k === "opts" || k === "cfg" || k === "config") return "params";
            const defOrder = swapArgsMode ? ["ctx", "w", "h", "t", "params", "dur"] : ["ctx", "t", "dur", "w", "h", "params"];
            return defOrder[idx] || "undefined";
          };
          const callArgs = rawArgs.map(mapArg).join(", ");
          return code + "\n;if (typeof " + fnName + " === 'function') " + fnName + "(" + callArgs + ");";
        }
        function compileCanvasFn(item) {
          const code = item.customCanvasJs;
          if (!code || !code.trim()) return null;
          const ov = (dyn.overrides && dyn.overrides[item.id]) || null;
          const swapMode = Boolean(ov && ov.swapArgs);
          const cacheKey = code + (swapMode ? "||SWAP1" : "||SWAP0");
          if (dyn.compiled.has(item.id)) {
            const cached = dyn.compiled.get(item.id);
            if (cached.code === cacheKey) return cached.fn;
          }
          try {
            const adapted = buildAutoAdaptedCode(code, swapMode);
            const fn = new Function("ctx", "t", "dur", "w", "h", "params", adapted);
            if (dyn.errors) delete dyn.errors[item.id];
            dyn.compiled.set(item.id, { code: cacheKey, fn });
            return fn;
          } catch (err) {
            console.warn("DynamicEngine compile error:", item.id, err);
            dyn.errors = dyn.errors || {};
            dyn.errors[item.id] = "Compile Error: " + (err && err.message ? err.message : String(err));
            dyn.compiled.set(item.id, { code: cacheKey, fn: null });
            return null;
          }
        }

        function buildEffectiveParams(item, ov) {
          const eff = Object.assign({}, item.params || {});
          if (ov) {
            if (ov.label) {
              ["label", "title", "headline", "heading", "brand", "text", "line1", "copy"].forEach((k) => {
                if (k in eff) eff[k] = ov.label;
              });
              if (!("label" in eff) && !("title" in eff) && !("headline" in eff)) eff.label = ov.label;
            }
            if (ov.subtitle) {
              ["subtitle", "sub", "subhead", "doseNote", "line2", "kicker"].forEach((k) => {
                if (k in eff) eff[k] = ov.subtitle;
              });
              if (!("subtitle" in eff) && !("sub" in eff)) eff.subtitle = ov.subtitle;
            }
            if (ov.accent) {
              eff.accent = ov.accent;
              ["accentColor", "primary", "primaryColor", "highlight", "barColor", "strokeColor", "color"].forEach((k) => {
                if (k in eff) eff[k] = ov.accent;
              });
            }
            if (ov.textColor) {
              eff.textColor = ov.textColor;
              ["fg", "fgColor", "ink", "labelColor", "fontColor"].forEach((k) => {
                if (k in eff) eff[k] = ov.textColor;
              });
            }
            if (ov.bgColor) {
              eff.bgColor = ov.bgColor;
              ["bg", "background", "cardBg", "panelBg", "fillBg"].forEach((k) => {
                if (k in eff) eff[k] = ov.bgColor;
              });
              eff.bg = ov.bgColor;
            }
          }
          if (Array.isArray(item.assets) && item.assets.length) {
            const assetObj = {};
            item.assets.forEach((a, ai) => {
              if (!a || typeof a !== "object") return;
              const aKey = String(a.key || `asset_${ai + 1}`).trim();
              const sKey = String(a.slotId || `${item.id}_${aKey}`).trim();
              const im = dyn.assetMap[sKey] || dyn.assetMap[aKey] || dyn.assetMap[`${item.id}_${aKey}`] || null;
              if (im && im.complete && im.naturalWidth > 0) assetObj[aKey] = im;
            });
            eff.assets = assetObj;
          }
          return eff;
        }

        function renderFallback(ctx, w, h, eff) {
          const txt = String(eff.headline || eff.title || eff.label || eff.text || "").trim();
          if (!txt) return;
          const fs = Math.max(14, Math.min(48, Math.round(Math.min(w, h) * 0.05)));
          ctx.save();
          ctx.font = `700 ${fs}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = eff.accent || "#38bdf8";
          ctx.fillText(txt, w * 0.5, h * 0.5, w * 0.84);
          ctx.restore();
        }

        function renderAt(ctx, vx, vy, vw, vh, globalT, bucketFilter) {
          if (!ctx || !dyn.gfxList.length || vw <= 2 || vh <= 2) return;
          const active = dyn.gfxList
            .filter((it) => {
              if (!it || globalT < it.start || globalT > it.end) return false;
              if (bucketFilter && getLayerBucket(it) !== bucketFilter) return false;
              return true;
            })
            .sort((a, b) => (Number(a.zIndex) || 1) - (Number(b.zIndex) || 1));
          if (!active.length) return;

          for (const item of active) {
            const ov = dyn.overrides[item.id] || null;
            const localT = Math.max(0, globalT - item.start);
            const dur = Math.max(0.05, item.end - item.start);
            const op = ov && ov.opacity != null ? Math.max(0, Math.min(1, Number(ov.opacity))) : item.opacity;
            // Clean Framing Lock: never let stray fontSize (>4) or unrequested offset push full-screen art off-frame
            const rawSc = ov && ov.scale != null ? Number(ov.scale) : item.scale;
            const sc = (Number.isFinite(rawSc) && rawSc > 0.1 && rawSc <= 4) ? rawSc : 1;
            const hasManualPos = Boolean(ov && (typeof ov.xPct === "number" || typeof ov.yPct === "number"));
            const effX = (ov && typeof ov.xPct === "number") ? ov.xPct : item.x;
            const effY = (ov && typeof ov.yPct === "number") ? ov.yPct : item.y;
            const offX = (!item.isFullScreen || hasManualPos) ? (effX - item.x) * vw : 0;
            const offY = (!item.isFullScreen || hasManualPos) ? (effY - item.y) * vh : 0;
            const ax = (item.isFullScreen && !hasManualPos) ? vw * 0.5 : (item.anchorX * vw);
            const ay = (item.isFullScreen && !hasManualPos) ? vh * 0.5 : (item.anchorY * vh);
            const effParams = buildEffectiveParams(item, ov);

            ctx.save();
            // Clip cleanly to video stage rect (vx, vy, vw, vh) — identical in Preview & Export!
            ctx.beginPath();
            ctx.rect(vx, vy, vw, vh);
            ctx.clip();
            ctx.translate(vx, vy);
            ctx.globalAlpha *= op;
            if (offX !== 0 || offY !== 0 || Math.abs(sc - 1) > 0.001) {
              ctx.translate(ax + offX, ay + offY);
              ctx.scale(sc, sc);
              ctx.translate(-ax, -ay);
            }
            const safeMaxW = Math.max(24, vw * 0.88);
            const origFillText = ctx.fillText.bind(ctx);
            const origFillRect = ctx.fillRect.bind(ctx);
            const _ovTextClr = (ov && ov.textColor) ? String(ov.textColor) : "";
            const _ovBgClr = (ov && ov.bgColor) ? String(ov.bgColor) : "";
            ctx.fillText = function (txt, x, y, maxW) {
              const mw = (typeof maxW === "number" && maxW > 0) ? Math.min(maxW, safeMaxW) : safeMaxW;
              if (_ovTextClr) {
                const _prevFs = ctx.fillStyle;
                ctx.fillStyle = _ovTextClr;
                const _res = origFillText(txt, x, y, mw);
                ctx.fillStyle = _prevFs;
                return _res;
              }
              return origFillText(txt, x, y, mw);
            };
            if (_ovBgClr) {
              ctx.fillRect = function (rx, ry, rw, rh) {
                if (rw >= vw * 0.85 && rh >= vh * 0.85) {
                  const _prevFs = ctx.fillStyle;
                  ctx.fillStyle = _ovBgClr;
                  const _res = origFillRect(rx, ry, rw, rh);
                  ctx.fillStyle = _prevFs;
                  return _res;
                }
                return origFillRect(rx, ry, rw, rh);
              };
            }
            try {
              if (effParams && typeof effParams === "object") {
                effParams._gfxStart = Number(item.start) || 0;
                effParams._gfxEnd = Number(item.end) || (effParams._gfxStart + dur);
              }
              const fn = compileCanvasFn(item);
              if (fn) {
                fn(ctx, localT, dur, vw, vh, effParams);
              } else {
                renderFallback(ctx, vw, vh, effParams);
              }
            } catch (err) {
              console.warn("DynamicEngine render error:", item.id, err);
              renderFallback(ctx, vw, vh, effParams);
            } finally {
              ctx.fillText = origFillText;
              ctx.fillRect = origFillRect;
              ctx.restore();
            }
          }
        }

        function ingestGfx(list, append) {
          const arr = Array.isArray(list) ? list : [];
          if (!append) {
            dyn.gfxList = [];
            dyn.compiled.clear();
          }
          const normalized = arr.filter((g) => g && typeof g === "object").map((g, i) => normalizeItem(g, dyn.gfxList.length + i));
          dyn.gfxList.push(...normalized);
          saveDynState();
          updateFabVisibility();
          // Mirror lightweight markers into state.popupCues for timeline visibility (skipped inside drawPopups)
          if (typeof state !== "undefined" && Array.isArray(state.popupCues)) {
            if (!append) state.popupCues = state.popupCues.filter((p) => !p || !p.isDynamicGfx);
            normalized.forEach((it) => {
              state.popupCues.push({
                start: it.start,
                end: it.end,
                title: it.name,
                text: it.name,
                style: "badge",
                isDynamicGfx: true,
                dynamicGfxId: it.id,
                track: it.zIndex,
                opacity: 1,
              });
            });
          }
        }

        function populateInspector() {
          const sel = document.getElementById("dynGfxSelect");
          if (!sel) return;
          sel.innerHTML = "";
          dyn.gfxList.forEach((it, i) => {
            const opt = document.createElement("option");
            opt.value = it.id;
            opt.textContent = `#${i + 1} · ${it.name} (${it.start.toFixed(1)}s–${it.end.toFixed(1)}s)`;
            sel.appendChild(opt);
          });
          syncInspectorFields();
        }
        function getSelectedItem() {
          const sel = document.getElementById("dynGfxSelect");
          if (!sel) return null;
          return dyn.gfxList.find((it) => it.id === sel.value) || dyn.gfxList[0] || null;
        }
        function syncInspectorFields() {
          const it = getSelectedItem();
          if (!it) return;
          const ov = dyn.overrides[it.id] || {};
          const sc = ov.scale != null ? Number(ov.scale) : it.scale;
          const xp = Math.round(((ov.xPct != null ? ov.xPct : it.x) || 0.5) * 100);
          const yp = Math.round(((ov.yPct != null ? ov.yPct : it.y) || 0.5) * 100);
          const op = ov.opacity != null ? Number(ov.opacity) : it.opacity;
          const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
          const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
          setVal("dynParamLabel", ov.label != null ? ov.label : (it.params.headline || it.params.title || it.params.heading || it.params.label || it.params.brand || ""));
          setVal("dynParamSub", ov.subtitle != null ? ov.subtitle : (it.params.subtitle || it.params.sub || it.params.doseNote || ""));
          setVal("dynParamAccent", ov.accent || it.params.accent || it.params.accentColor || it.params.primary || "#38bdf8");
          setVal("dynParamTextClr", ov.textColor || it.params.textColor || it.params.fg || "#ffffff");
          setVal("dynParamBgClr", ov.bgColor || it.params.bgColor || it.params.bg || "#111318");
          setVal("dynParamScale", sc); setTxt("dynParamScaleLbl", sc.toFixed(2) + "x");
          setVal("dynParamX", xp); setTxt("dynParamXLbl", xp + "%");
          setVal("dynParamY", yp); setTxt("dynParamYLbl", yp + "%");
          setVal("dynParamOp", op); setTxt("dynParamOpLbl", Math.round(op * 100) + "%");
          const _shOff = (typeof it._origStart === "number") ? (it.start - it._origStart) : 0;
          setTxt("dynShiftReadout", (_shOff >= 0 ? "+" : "") + _shOff.toFixed(2) + "s");
        }
        function applyInspectorEdit(patch) {
          const it = getSelectedItem();
          if (!it) return;
          dyn.overrides[it.id] = Object.assign({}, dyn.overrides[it.id] || {}, patch);
          saveDynState();
          if (typeof renderOverlayAt === "function" && typeof mainVideo !== "undefined" && mainVideo) {
            renderOverlayAt(mainVideo.currentTime || 0);
          }
        }

        const wire = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
        wire("openDynamicParamsBtn", "click", () => {
          populateInspector();
          const w = document.getElementById("winDynamicParams");
          if (w) w.classList.add("open");
        });
        wire("closeDynamicParamsBtn", "click", () => {
          const w = document.getElementById("winDynamicParams");
          if (w) w.classList.remove("open");
        });
        wire("dynParamDoneBtn", "click", () => {
          const w = document.getElementById("winDynamicParams");
          if (w) w.classList.remove("open");
        });
        wire("dynGfxSelect", "change", syncInspectorFields);
        wire("dynParamLabel", "input", (e) => applyInspectorEdit({ label: e.target.value }));
        wire("dynParamSub", "input", (e) => applyInspectorEdit({ subtitle: e.target.value }));
        wire("dynParamAccent", "input", (e) => applyInspectorEdit({ accent: e.target.value }));
        wire("dynParamAccent", "change", (e) => applyInspectorEdit({ accent: e.target.value }));
        wire("dynParamTextClr", "input", (e) => applyInspectorEdit({ textColor: e.target.value }));
        wire("dynParamTextClr", "change", (e) => applyInspectorEdit({ textColor: e.target.value }));
        wire("dynParamBgClr", "input", (e) => applyInspectorEdit({ bgColor: e.target.value }));
        wire("dynParamBgClr", "change", (e) => applyInspectorEdit({ bgColor: e.target.value }));
        wire("dynParamScale", "input", (e) => {
          const v = parseFloat(e.target.value) || 1;
          const l = document.getElementById("dynParamScaleLbl"); if (l) l.textContent = v.toFixed(2) + "x";
          applyInspectorEdit({ scale: v });
        });
        wire("dynParamX", "input", (e) => {
          const v = parseFloat(e.target.value) || 50;
          const l = document.getElementById("dynParamXLbl"); if (l) l.textContent = Math.round(v) + "%";
          applyInspectorEdit({ xPct: v / 100 });
        });
        wire("dynParamY", "input", (e) => {
          const v = parseFloat(e.target.value) || 50;
          const l = document.getElementById("dynParamYLbl"); if (l) l.textContent = Math.round(v) + "%";
          applyInspectorEdit({ yPct: v / 100 });
        });
        wire("dynParamOp", "input", (e) => {
          const v = parseFloat(e.target.value);
          const l = document.getElementById("dynParamOpLbl"); if (l) l.textContent = Math.round((Number.isFinite(v) ? v : 1) * 100) + "%";
          applyInspectorEdit({ opacity: Number.isFinite(v) ? v : 1 });
        });
        const _shiftSelectedGfx = (delta, reset) => {
          const it = getSelectedItem();
          if (!it) return;
          if (typeof it._origStart !== "number") it._origStart = it.start;
          if (typeof it._origEnd !== "number") it._origEnd = it.end;
          const durG = Math.max(0.1, it._origEnd - it._origStart);
          const nextS = reset ? it._origStart : Math.max(0, Number((it.start + delta).toFixed(2)));
          const nextE = reset ? it._origEnd : Number((nextS + durG).toFixed(2));
          it.start = nextS;
          it.end = nextE;
          if (typeof state !== "undefined" && Array.isArray(state.popupCues)) {
            const pc = state.popupCues.find((p) => p && p.isDynamicGfx && p.dynamicGfxId === it.id);
            if (pc) { pc.start = nextS; pc.end = nextE; }
          }
          const ro = document.getElementById("dynShiftReadout");
          if (ro) {
            const off = nextS - it._origStart;
            ro.textContent = (off >= 0 ? "+" : "") + off.toFixed(2) + "s";
          }
          saveDynState();
          if (typeof renderTimeline === "function") renderTimeline();
          if (typeof renderOverlayAt === "function" && typeof mainVideo !== "undefined" && mainVideo) {
            renderOverlayAt(mainVideo.currentTime || nextS);
          }
          if (typeof showToast === "function") showToast(reset ? "Timing reset to original ✓" : `GFX shifted to ${nextS.toFixed(2)}s–${nextE.toFixed(2)}s ✓`);
        };
        wire("dynShiftM05", "click", () => _shiftSelectedGfx(-0.5, false));
        wire("dynShiftM01", "click", () => _shiftSelectedGfx(-0.1, false));
        wire("dynShiftP01", "click", () => _shiftSelectedGfx(0.1, false));
        wire("dynShiftP05", "click", () => _shiftSelectedGfx(0.5, false));
        wire("dynShiftRst", "click", () => _shiftSelectedGfx(0, true));
        wire("dynSwapArgsBtn", "click", () => {
          const it = getSelectedItem();
          if (!it) return;
          const prev = Boolean(dyn.overrides[it.id] && dyn.overrides[it.id].swapArgs);
          dyn.overrides[it.id] = Object.assign({}, dyn.overrides[it.id] || {}, { swapArgs: !prev });
          dyn.compiled.delete(it.id);
          saveDynState();
          if (typeof renderOverlayAt === "function" && typeof mainVideo !== "undefined" && mainVideo) {
            renderOverlayAt(mainVideo.currentTime || 0);
          }
          if (typeof showToast === "function") showToast(!prev ? "Swapped canvas args (w/h/t) ✓" : "Restored default canvas args ✓");
        });
        wire("dynParamResetBtn", "click", () => {
          const it = getSelectedItem();
          if (!it) return;
          delete dyn.overrides[it.id];
          saveDynState();
          syncInspectorFields();
          if (typeof renderOverlayAt === "function" && typeof mainVideo !== "undefined" && mainVideo) {
            renderOverlayAt(mainVideo.currentTime || 0);
          }
        });

        loadDynState();
        updateFabVisibility();

        window.DynamicEngine = {
          state: dyn,
          ingestGfx,
          renderAt,
          saveState: saveDynState,
          loadState: loadDynState,
          registerAsset: (key, imgEl) => { if (key && imgEl) dyn.assetMap[key] = imgEl; },
        };
      })();
    