
      (function () {
        let _active = false;
        function applyAutoJLCuts(enable) {
          const wb = window.__whisperStateBridge;
          if (!wb) return 0;
          const lists = wb.getCueLists();
          const brolls = lists.broll || [];
          if (!brolls.length) {
            wb.notify("Pehle JSON Recipe apply karein taaki B-Roll cuts mil sakein.", "warn");
            return 0;
          }
          let touched = 0;
          brolls.forEach((b, idx) => {
            if (!b || typeof b !== "object") return;
            if (typeof b._jlOrigStart !== "number") b._jlOrigStart = Number(b.start) || 0;
            if (typeof b._jlOrigEnd !== "number") b._jlOrigEnd = Number(b.end) || (b._jlOrigStart + 2);
            if (!enable) {
              b.start = b._jlOrigStart;
              b.end = b._jlOrigEnd;
              delete b.cutType;
              delete b.jCutSec;
              delete b.lCutSec;
              touched++;
              return;
            }
            const dur = Math.max(0.6, b._jlOrigEnd - b._jlOrigStart);
            const sortedOrig = brolls.slice().sort((a, c) => (Number(a._jlOrigStart) || 0) - (Number(c._jlOrigStart) || 0));
            const pos = sortedOrig.indexOf(b);
            const prevOrigEnd = pos > 0 ? (Number(sortedOrig[pos - 1]._jlOrigEnd) || 0) : -Infinity;
            const nextOrigStart = pos >= 0 && pos < sortedOrig.length - 1 ? (Number(sortedOrig[pos + 1]._jlOrigStart) || Infinity) : Infinity;
            const gapBefore = b._jlOrigStart - prevOrigEnd;
            const gapAfter = nextOrigStart - b._jlOrigEnd;
            // Word-sync safe: only shift into real gaps (>= 0.15s); never delay tight cuts or cause overlap
            if (idx % 2 === 0 && gapBefore >= 0.15) {
              const j = Math.min(0.35, Math.max(0.12, gapBefore * 0.55));
              b.start = Number(Math.max(0, b._jlOrigStart - j).toFixed(2));
              b.end = b._jlOrigEnd;
              b.cutType = "j-cut";
              b.jCutSec = Number(j.toFixed(2));
            } else if (gapAfter >= 0.15) {
              const l = Math.min(0.35, Math.max(0.12, gapAfter * 0.55));
              b.start = b._jlOrigStart;
              b.end = Number(Math.min(nextOrigStart, b._jlOrigEnd + l).toFixed(2));
              b.cutType = "l-cut";
              b.lCutSec = Number(l.toFixed(2));
            } else {
              b.start = b._jlOrigStart;
              b.end = b._jlOrigEnd;
              b.cutType = "cut";
            }
            touched++;
          });
          _active = Boolean(enable);
          const btn = document.getElementById("autoJlCutBtn");
          if (btn) {
            btn.textContent = _active ? "⚡ J/L: ON" : "⚡ Auto J/L";
            btn.style.background = _active ? "rgba(251,191,36,0.28)" : "";
          }
          wb.refresh();
          wb.notify(_active ? `Applied J/L cuts on ${touched} B-Roll cues (non-destructive).` : "Reverted B-Roll cues to original jump cuts.", "ok");
          return touched;
        }
        window.JLCutEngine = { applyAutoJLCuts, isActive: () => _active };
        document.addEventListener("click", (ev) => {
          const btn = ev.target && ev.target.closest ? ev.target.closest("#autoJlCutBtn") : null;
          if (btn) applyAutoJLCuts(!_active);
        });
      })();
    