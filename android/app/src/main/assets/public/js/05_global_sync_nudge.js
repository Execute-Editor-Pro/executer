
      (function () {
        window.nudgeAllVisualCues = function (deltaSec) {
          const d = Number(deltaSec);
          if (!Number.isFinite(d) || d === 0 || typeof state === "undefined") return;
          const maxDur = Number(state.duration) > 0 ? Number(state.duration) : 99999;
          let moved = 0;
          const shiftArr = (arr) => {
            if (!Array.isArray(arr)) return;
            for (const c of arr) {
              if (!c) continue;
              if (typeof c.start === "number" && typeof c.end === "number") {
                const dur = Math.max(0.1, c.end - c.start);
                const ns = Math.max(0, Math.min(Math.max(0, maxDur - dur), +(c.start + d).toFixed(3)));
                c.start = ns;
                c.end = Math.max(ns + 0.05, Math.min(maxDur, +(ns + dur).toFixed(3)));
                moved++;
              } else if (typeof c.start === "number") {
                c.start = Math.max(0, Math.min(maxDur, +(c.start + d).toFixed(3)));
                moved++;
              }
              if (typeof c.time === "number") {
                c.time = Math.max(0, Math.min(maxDur, +(c.time + d).toFixed(3)));
                moved++;
              }
            }
          };
          shiftArr(state.brollCues);
          shiftArr(state.popupCues);
          shiftArr(state.sfxCues);
          shiftArr(state.cameraCues);
          if (window.DynamicEngine && window.DynamicEngine.state) shiftArr(window.DynamicEngine.state.gfxList);
          if (window.CinematicFX && Array.isArray(window.CinematicFX.list)) shiftArr(window.CinematicFX.list);
          if (!moved) {
            if (typeof showToast === "function") showToast("Pehle timeline pe cues apply karein.");
            return;
          }
          state.syncOffsetSec = +((Number(state.syncOffsetSec) || 0) + d).toFixed(2);
          const lbl = document.getElementById("syncNudgeReadout");
          if (lbl) lbl.textContent = (state.syncOffsetSec > 0 ? "+" : "") + state.syncOffsetSec.toFixed(1) + "s";
          try { if (window.DynamicEngine && window.DynamicEngine.saveState) window.DynamicEngine.saveState(); } catch {}
          try { if (typeof pushHistory === "function") pushHistory(); } catch {}
          try { if (typeof renderTimeline === "function") renderTimeline(); } catch {}
          try { if (typeof renderOverlayAt === "function" && typeof mainVideo !== "undefined" && mainVideo) renderOverlayAt(mainVideo.currentTime || 0); } catch {}
          try { if (typeof scheduleAutosave === "function") scheduleAutosave(); } catch {}
          if (typeof showToast === "function") showToast(`Sync ${d > 0 ? "+" : ""}${d.toFixed(1)}s applied (${moved} cues, net ${state.syncOffsetSec > 0 ? "+" : ""}${state.syncOffsetSec.toFixed(1)}s)`);
        };
        document.addEventListener("click", (ev) => {
          const btn = ev.target && ev.target.closest ? ev.target.closest("[data-sync-nudge]") : null;
          if (!btn) return;
          const val = parseFloat(btn.getAttribute("data-sync-nudge"));
          if (Number.isFinite(val)) {
            ev.preventDefault();
            window.nudgeAllVisualCues(val);
          }
        });
      })();
    