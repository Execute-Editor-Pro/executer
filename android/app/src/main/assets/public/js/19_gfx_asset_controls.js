
      (function () {
        function getActiveGfx() {
          const sel = document.getElementById("dynGfxSelect");
          const list = (window.DynamicEngine && window.DynamicEngine.state && window.DynamicEngine.state.gfxList) || [];
          if (!sel || !list.length) return null;
          return list.find((it) => it && it.id === sel.value) || list[0] || null;
        }
        function ensureOrigFraming(it) {
          if (!it) return null;
          if (!it._origFraming) {
            const p = (it.params && typeof it.params === "object") ? it.params : {};
            const sc = Number(it.scale != null ? it.scale : (p.scale != null ? p.scale : 1));
            const rawX = (it.xPct != null ? Number(it.xPct) : (p.xPct != null ? Number(p.xPct) : 0.5));
            const rawY = (it.yPct != null ? Number(it.yPct) : (p.yPct != null ? Number(p.yPct) : 0.5));
            const op = Number(it.opacity != null ? it.opacity : (p.opacity != null ? p.opacity : 1));
            it._origFraming = {
              scale: Number.isFinite(sc) ? Math.max(0.3, Math.min(2.5, sc)) : 1,
              x: Number.isFinite(rawX) ? Math.round((rawX <= 1 ? rawX * 100 : rawX)) : 50,
              y: Number.isFinite(rawY) ? Math.round((rawY <= 1 ? rawY * 100 : rawY)) : 50,
              opacity: Number.isFinite(op) ? Math.max(0, Math.min(1, op)) : 1
            };
          }
          return it._origFraming;
        }
        function fireSlider(inp, nextVal) {
          if (!inp) return;
          const min = Number(inp.min);
          const max = Number(inp.max);
          const clamped = Math.max(min, Math.min(max, nextVal));
          inp.value = String(Number(clamped.toFixed(3)));
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        }
        document.addEventListener("change", (ev) => {
          if (ev.target && ev.target.id === "dynGfxSelect") {
            const it = getActiveGfx();
            if (it) ensureOrigFraming(it);
          }
        });
        document.addEventListener("click", (ev) => {
          const stepBtn = ev.target && ev.target.closest ? ev.target.closest(".dyn-s-step") : null;
          if (stepBtn) {
            const inp = document.getElementById(stepBtn.getAttribute("data-target"));
            const dir = Number(stepBtn.getAttribute("data-dir")) || 1;
            if (inp) {
              const step = Number(inp.step) || 0.05;
              fireSlider(inp, (Number(inp.value) || 0) + dir * step);
            }
            return;
          }
          const resetBtn = ev.target && ev.target.closest ? ev.target.closest(".dyn-s-reset") : null;
          if (resetBtn) {
            const it = getActiveGfx();
            const orig = ensureOrigFraming(it);
            const inp = document.getElementById(resetBtn.getAttribute("data-target"));
            const field = resetBtn.getAttribute("data-field");
            if (inp && orig && orig[field] != null) {
              fireSlider(inp, orig[field]);
            }
          }
        });
      })();
    