
      (function () {
        const $a = (id) => document.getElementById(id);

        function getActiveGfx() {
          const sel = $a("dynGfxSelect");
          const list = (window.DynamicEngine && window.DynamicEngine.state && window.DynamicEngine.state.gfxList) || [];
          if (!sel || !list.length) return null;
          return list.find((it) => it && it.id === sel.value) || list[0] || null;
        }

        function collectAssets(gfx) {
          if (!gfx) return [];
          const out = [];
          const seen = new Set();
          if (Array.isArray(gfx.assets)) {
            gfx.assets.forEach((a, i) => {
              const id = (a && (a.id || a.key)) || `a${i + 1}`;
              if (seen.has(id)) return;
              seen.add(id);
              out.push({ id, label: (a && (a.label || a.name || a.prompt)) ? `${id} · ${String(a.label || a.name || a.prompt).slice(0, 22)}` : id });
            });
          }
          const items = (gfx.params && Array.isArray(gfx.params.items)) ? gfx.params.items : [];
          items.forEach((it, i) => {
            const id = (it && it.assetKey) || "";
            if (!id || seen.has(id)) return;
            seen.add(id);
            out.push({ id, label: it.label ? `${id} · ${String(it.label).slice(0, 22)}` : `${id} (Part ${i + 1})` });
          });
          return out;
        }

        function ensureOrig(gfx, assetId) {
          gfx.params = (gfx.params && typeof gfx.params === "object") ? gfx.params : {};
          gfx.params._origAssetAdjust = gfx.params._origAssetAdjust || {};
          if (!gfx.params._origAssetAdjust[assetId]) {
            const cur = (gfx.params.assetAdjust && gfx.params.assetAdjust[assetId]) || {};
            gfx.params._origAssetAdjust[assetId] = {
              scale: Number.isFinite(Number(cur.scale)) ? Number(cur.scale) : 1,
              ox: Number.isFinite(Number(cur.ox)) ? Number(cur.ox) : 0,
              oy: Number.isFinite(Number(cur.oy)) ? Number(cur.oy) : 0,
              opacity: Number.isFinite(Number(cur.opacity)) ? Number(cur.opacity) : 1
            };
          }
          return gfx.params._origAssetAdjust[assetId];
        }

        function refreshPreview() {
          try {
            const mv = document.getElementById("mainVideo");
            if (typeof renderOverlayAt === "function" && mv) renderOverlayAt(mv.currentTime || 0);
          } catch {}
        }

        function syncSliders() {
          const gfx = getActiveGfx();
          const sel = $a("dynAssetSelect");
          if (!gfx || !sel || !sel.value) return;
          const id = sel.value;
          const orig = ensureOrig(gfx, id);
          const cur = (gfx.params.assetAdjust && gfx.params.assetAdjust[id]) || orig;
          const sc = Number.isFinite(Number(cur.scale)) ? Number(cur.scale) : 1;
          const ox = Number.isFinite(Number(cur.ox)) ? Number(cur.ox) : 0;
          const oy = Number.isFinite(Number(cur.oy)) ? Number(cur.oy) : 0;
          const op = Number.isFinite(Number(cur.opacity)) ? Number(cur.opacity) : 1;
          if ($a("dynAssetScale")) $a("dynAssetScale").value = String(sc);
          if ($a("dynAssetScaleLbl")) $a("dynAssetScaleLbl").textContent = sc.toFixed(2) + "x";
          if ($a("dynAssetOx")) $a("dynAssetOx").value = String(ox);
          if ($a("dynAssetOxLbl")) $a("dynAssetOxLbl").textContent = (ox > 0 ? "+" : "") + Math.round(ox) + "%";
          if ($a("dynAssetOy")) $a("dynAssetOy").value = String(oy);
          if ($a("dynAssetOyLbl")) $a("dynAssetOyLbl").textContent = (oy > 0 ? "+" : "") + Math.round(oy) + "%";
          if ($a("dynAssetOp")) $a("dynAssetOp").value = String(op);
          if ($a("dynAssetOpLbl")) $a("dynAssetOpLbl").textContent = Math.round(op * 100) + "%";
        }

        function rebuildDropdown() {
          const wrap = $a("dynAssetsFramingWrap");
          const sel = $a("dynAssetSelect");
          if (!wrap || !sel) return;
          const gfx = getActiveGfx();
          const list = collectAssets(gfx);
          if (!list.length) {
            wrap.style.display = "none";
            return;
          }
          wrap.style.display = "flex";
          const prev = sel.value;
          sel.innerHTML = "";
          list.forEach((a) => {
            const o = document.createElement("option");
            o.value = a.id;
            o.textContent = a.label;
            sel.appendChild(o);
          });
          if (list.some((a) => a.id === prev)) sel.value = prev;
          syncSliders();
        }

        function saveAdjustFromUi() {
          const gfx = getActiveGfx();
          const sel = $a("dynAssetSelect");
          if (!gfx || !sel || !sel.value) return;
          const id = sel.value;
          ensureOrig(gfx, id);
          gfx.params.assetAdjust = gfx.params.assetAdjust || {};
          gfx.params.assetAdjust[id] = {
            scale: Number($a("dynAssetScale").value) || 1,
            ox: Number($a("dynAssetOx").value) || 0,
            oy: Number($a("dynAssetOy").value) || 0,
            opacity: Number($a("dynAssetOp").value)
          };
          syncSliders();
          refreshPreview();
        }

        document.addEventListener("change", (ev) => {
          const tid = ev.target && ev.target.id;
          if (tid === "dynGfxSelect") setTimeout(rebuildDropdown, 30);
          else if (tid === "dynAssetSelect") syncSliders();
        });

        document.addEventListener("input", (ev) => {
          const tid = ev.target && ev.target.id;
          if (["dynAssetScale", "dynAssetOx", "dynAssetOy", "dynAssetOp"].includes(tid)) {
            saveAdjustFromUi();
          }
        });

        document.addEventListener("click", (ev) => {
          const openBtn = ev.target && ev.target.closest ? ev.target.closest("#openDynamicParamsBtn, .tl-clip") : null;
          if (openBtn) setTimeout(rebuildDropdown, 80);

          const stepBtn = ev.target && ev.target.closest ? ev.target.closest(".dyn-a-step") : null;
          if (stepBtn) {
            const inp = $a(stepBtn.getAttribute("data-target"));
            const dir = Number(stepBtn.getAttribute("data-dir")) || 1;
            if (inp) {
              const step = Number(inp.step) || 0.05;
              const v = Math.max(Number(inp.min), Math.min(Number(inp.max), (Number(inp.value) || 0) + dir * step));
              inp.value = String(Number(v.toFixed(3)));
              saveAdjustFromUi();
            }
            return;
          }

          const resetBtn = ev.target && ev.target.closest ? ev.target.closest(".dyn-a-reset") : null;
          if (resetBtn) {
            const gfx = getActiveGfx();
            const sel = $a("dynAssetSelect");
            const field = resetBtn.getAttribute("data-field");
            const inp = $a(resetBtn.getAttribute("data-target"));
            if (gfx && sel && sel.value && inp && field) {
              const orig = ensureOrig(gfx, sel.value);
              inp.value = String(orig[field] != null ? orig[field] : (field === "scale" || field === "opacity" ? 1 : 0));
              saveAdjustFromUi();
            }
          }
        });
      })();
    