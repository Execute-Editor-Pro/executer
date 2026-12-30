
      (function () {
        const $id = (id) => document.getElementById(id);
        const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").trim();

        function findWhisperHit(words, anchor, refTime, maxDist) {
          if (!Array.isArray(words) || !words.length) return null;
          const target = norm(anchor);
          if (!target || target.length < 2) return null;
          const tokens = target.split(/\s+/).filter(Boolean);
          const firstW = tokens[0];
          let best = null;
          let bestScore = -1;
          for (let i = 0; i < words.length; i++) {
            const wObj = words[i];
            if (!wObj) continue;
            const st = Number(wObj.start);
            if (!Number.isFinite(st)) continue;
            const dist = Math.abs(st - refTime);
            if (dist > maxDist) continue;
            const nw = norm(wObj.word);
            if (!nw) continue;
            let matchScore = 0;
            if (nw === firstW) matchScore = 3;
            else if (nw.includes(firstW) || firstW.includes(nw)) matchScore = 2;
            else continue;
            if (tokens.length > 1 && i + 1 < words.length) {
              const nw2 = norm(words[i + 1] && words[i + 1].word);
              if (nw2 && (nw2 === tokens[1] || nw2.includes(tokens[1]) || tokens[1].includes(nw2))) {
                matchScore += 2;
              }
            }
            const score = matchScore * 10 - dist;
            if (score > bestScore) {
              bestScore = score;
              best = Number(st.toFixed(2));
            }
          }
          return best == null ? null : { time: best, dist: Math.abs(best - refTime) };
        }

        function backupGemini(lists, forceOverwrite) {
          const save = (arr, isPoint) => {
            (arr || []).forEach((c) => {
              if (!c || typeof c !== "object") return;
              if (isPoint) {
                if (forceOverwrite || typeof c._gemTime !== "number") c._gemTime = Number(c.time) || 0;
              } else {
                if (forceOverwrite || typeof c._gemStart !== "number") c._gemStart = Number(c.start) || 0;
                if (forceOverwrite || typeof c._gemEnd !== "number") c._gemEnd = Number(c.end) || (c._gemStart + 2);
              }
            });
          };
          save(lists.broll, false);
          save(lists.popups, false);
          save(lists.dynamicGfx, false);
          save(lists.cinematicFx, false);
          save(lists.sfx, true);
        }

        function updateUi() {
          const b = window.__whisperStateBridge;
          if (!b) return;
          const st = b.get();
          const chk = $id("includeWhisperInPromptChk");
          if (chk) chk.checked = Boolean(st.includeInPrompt);
          const badge = $id("whisperStatusBadge");
          if (badge) {
            if (st.words.length > 0) {
              badge.textContent = `${st.words.length} words ready`;
              badge.style.background = "rgba(34,197,94,0.2)";
              badge.style.color = "#86efac";
            } else {
              badge.textContent = "Not extracted";
              badge.style.background = "rgba(148,163,184,0.18)";
              badge.style.color = "#cbd5e1";
            }
          }
          const readout = $id("tsSourceReadout");
          if (readout) {
            const lbl = st.mode === "whisper" ? "Whisper" : (st.mode === "auto" ? "Auto Match" : "Gemini");
            readout.textContent = lbl;
            readout.style.color = st.mode === "whisper" ? "#38bdf8" : (st.mode === "auto" ? "#4ade80" : "#fde047");
          }
          document.querySelectorAll(".ts-src-btn").forEach((btn) => {
            const active = btn.getAttribute("data-ts-mode") === st.mode;
            btn.style.background = active ? "rgba(56,189,248,0.28)" : "";
            btn.style.borderColor = active ? "rgba(56,189,248,0.75)" : "";
            btn.style.color = active ? "#fff" : "";
            btn.style.fontWeight = active ? "700" : "500";
          });
        }

        function applyMode(mode, silent) {
          const b = window.__whisperStateBridge;
          if (!b) return;
          const st = b.get();
          const lists = b.getCueLists();
          backupGemini(lists, false);
          if ((mode === "whisper" || mode === "auto") && !st.words.length) {
            if (!silent) b.notify("Pehle Prompt AI me 'Extract Whisper' run karein.", "warn");
            b.setMode("gemini");
            updateUi();
            return;
          }
          let matched = 0, total = 0;
          const maxDist = mode === "auto" ? 2.5 : 6.0;
          const applyArr = (arr, isPoint) => {
            (arr || []).forEach((c) => {
              if (!c || typeof c !== "object") return;
              total++;
              if (mode === "gemini") {
                if (isPoint && typeof c._gemTime === "number") c.time = c._gemTime;
                if (!isPoint) {
                  if (typeof c._gemStart === "number") c.start = c._gemStart;
                  if (typeof c._gemEnd === "number") c.end = c._gemEnd;
                }
                return;
              }
              const ref = isPoint ? (typeof c._gemTime === "number" ? c._gemTime : (Number(c.time) || 0))
                                  : (typeof c._gemStart === "number" ? c._gemStart : (Number(c.start) || 0));
              const anchor = c.anchorWord || c.text || c.title || "";
              const hit = findWhisperHit(st.words, anchor, ref, maxDist);
              if (hit != null) {
                if (isPoint) {
                  c.time = hit.time;
                } else {
                  const origDur = Math.max(0.4, (typeof c._gemEnd === "number" ? c._gemEnd : (Number(c.end) || ref + 2)) - ref);
                  c.start = hit.time;
                  c.end = Number((hit.time + origDur).toFixed(2));
                }
                matched++;
              } else if (isPoint && typeof c._gemTime === "number") {
                c.time = c._gemTime;
              } else if (!isPoint) {
                if (typeof c._gemStart === "number") c.start = c._gemStart;
                if (typeof c._gemEnd === "number") c.end = c._gemEnd;
              }
            });
          };
          applyArr(lists.broll, false);
          applyArr(lists.popups, false);
          applyArr(lists.dynamicGfx, false);
          applyArr(lists.cinematicFx, false);
          applyArr(lists.sfx, true);
          b.setMode(mode);
          b.refresh();
          updateUi();
          if (!silent) {
            if (mode === "gemini") b.notify("Timestamps restored to Gemini originals.", "info");
            else b.notify(`${mode === "auto" ? "Auto Match" : "Whisper"}: matched ${matched}/${total} cues.`, "ok");
          }
        }

        window.__tsSyncBridge = {
          backupGemini: () => {
            const b = window.__whisperStateBridge;
            if (!b) return;
            backupGemini(b.getCueLists(), true);
          },
          applyMode,
          updateUi
        };

        document.addEventListener("change", (ev) => {
          if (ev.target && ev.target.id === "includeWhisperInPromptChk") {
            const b = window.__whisperStateBridge;
            if (!b) return;
            const flag = Boolean(ev.target.checked);
            b.setInclude(flag);
            updateUi();
            if (flag && !b.get().words.length) {
              b.notify("Prompt me Whisper tabhi add hoga jab 'Extract Whisper' complete ho.", "warn");
            }
          }
        });

        document.addEventListener("click", async (ev) => {
          const tsBtn = ev.target && ev.target.closest ? ev.target.closest(".ts-src-btn") : null;
          if (tsBtn) {
            const mode = tsBtn.getAttribute("data-ts-mode");
            if (mode) applyMode(mode, false);
            return;
          }
          const exBtn = ev.target && ev.target.closest ? ev.target.closest("#extractWhisperBtn") : null;
          if (exBtn) {
            const b = window.__whisperStateBridge;
            const wb = window.WhisperBridge;
            const badge = $id("whisperStatusBadge");
            if (!b || !wb) return;
            if (!wb.isPluginInstalled()) {
              if (badge) { badge.textContent = "APK rebuild needed"; badge.style.background = "rgba(245,158,11,0.2)"; badge.style.color = "#fcd34d"; }
              b.notify("On-device Whisper plugin APK me build nahi hai (1-time APK rebuild + ggml-small-q5_1.bin chahiye).", "warn");
              return;
            }
            const path = (typeof b.resolveArollPath === "function") ? await b.resolveArollPath() : b.get().arollPath;
            if (!path) {
              const hasLoaded = (typeof b.hasLoadedAroll === "function") && b.hasLoadedAroll();
              b.notify(hasLoaded ? "A-Roll loaded hai, par Whisper ke liye native file path nahi mila — A-Roll dubara pick karein." : "Pehle A-Roll video load karein.", "warn");
              return;
            }
            exBtn.disabled = true;
            if (badge) { badge.textContent = "Extracting..."; badge.style.color = "#38bdf8"; }
            try {
              const res = await wb.transcribeWav(path, "hi");
              const words = (res && Array.isArray(res.words)) ? res.words : [];
              b.setWords(words);
              updateUi();
              b.notify(`Whisper extracted ${words.length} words. Checkbox ON karke prompt me add karein.`, "ok");
            } catch (err) {
              if (badge) { badge.textContent = "Extract failed"; badge.style.color = "#fca5a5"; }
              b.notify(`Whisper error: ${(err && err.message) || err}`, "err");
            } finally {
              exBtn.disabled = false;
            }
          }
        });

        // Backup Gemini timestamps after user clicks Apply Recipe
        const applyBtn = $id("applyRecipeBtn");
        if (applyBtn) {
          applyBtn.addEventListener("click", () => {
            setTimeout(() => {
              const b = window.__whisperStateBridge;
              if (!b) return;
              backupGemini(b.getCueLists(), true);
              const mode = b.get().mode;
              if (mode === "whisper" || mode === "auto") applyMode(mode, true);
              updateUi();
            }, 450);
          });
        }

        function ensureProgressUi() {
          let wrap = $id("whisperProgressWrap");
          if (wrap) return wrap;
          const badge = $id("whisperStatusBadge");
          const anchor = (badge && badge.parentNode) ? badge.parentNode : null;
          if (!anchor || !anchor.parentNode) return null;
          wrap = document.createElement("div");
          wrap.id = "whisperProgressWrap";
          wrap.style.cssText = "display:none;margin-top:6px;padding:6px 8px;border-radius:8px;background:rgba(15,23,42,0.85);border:1px solid rgba(56,189,248,0.28);";
          wrap.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#e2e8f0;margin-bottom:4px;">
            <span id="whisperProgLabel">Starting...</span>
            <span id="whisperProgMeta" style="font-family:monospace;color:#38bdf8;">0%</span>
          </div>
          <div style="width:100%;height:6px;border-radius:99px;background:rgba(148,163,184,0.22);overflow:hidden;">
            <div id="whisperProgFill" style="width:0%;height:100%;background:linear-gradient(90deg,#38bdf8,#7c5cff);transition:width 0.2s ease;"></div>
          </div>`;
          anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
          return wrap;
        }

        function fmtSec(s) {
          s = Math.max(0, Math.round(Number(s) || 0));
          const m = Math.floor(s / 60), r = s % 60;
          return m > 0 ? `${m}m ${r}s` : `${r}s`;
        }

        let _progListenerReady = false;
        function attachWhisperProgressListener() {
          if (_progListenerReady) return;
          const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.WhisperLocal;
          if (!plugin || typeof plugin.addListener !== "function") return;
          _progListenerReady = true;
          plugin.addListener("whisperProgress", (ev) => {
            if (!ev) return;
            const wrap = ensureProgressUi();
            const lbl = $id("whisperProgLabel");
            const meta = $id("whisperProgMeta");
            const fill = $id("whisperProgFill");
            const badge = $id("whisperStatusBadge");
            const pct = Math.max(0, Math.min(100, Number(ev.percent) || 0));
            if (wrap) wrap.style.display = "block";
            if (fill) fill.style.width = `${pct}%`;
            if (lbl) lbl.textContent = ev.detail || ev.stage || "Processing...";
            const parts = [`${pct}%`];
            if (ev.elapsedSec != null && ev.elapsedSec >= 0) parts.push(`${fmtSec(ev.elapsedSec)} elapsed`);
            if (ev.etaSec != null && ev.etaSec > 0 && pct < 100) parts.push(`~${fmtSec(ev.etaSec)} left`);
            if (meta) meta.textContent = parts.join(" · ");
            if (badge && pct < 100) {
              badge.textContent = `${pct}%`;
              badge.style.color = "#38bdf8";
            }
            if (ev.stage === "done" && wrap) {
              setTimeout(() => { wrap.style.display = "none"; }, 4000);
            }
          });
        }

        setTimeout(() => { updateUi(); attachWhisperProgressListener(); }, 600);
        document.addEventListener("click", (ev) => {
          if (ev.target && ev.target.closest && ev.target.closest("#extractWhisperBtn")) {
            attachWhisperProgressListener();
            const wrap = ensureProgressUi();
            if (wrap) wrap.style.display = "block";
          }
        }, true);
      })();
    