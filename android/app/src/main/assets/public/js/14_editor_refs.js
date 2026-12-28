
      (function () {
        const STORAGE_KEY = "executorEditorRefsV1";
        const BUILTIN_EDITORS = [
          "Vox",
          "MagnatesMedia",
          "Ali Abdaal",
          "Johnny Harris",
          "Iman Gadzhi",
          "Dhruv Rathee",
          "Nitish Rajput",
          "Peter McKinnon",
          "Cleo Abram",
          "James Jani"
        ];
        const $e = (id) => document.getElementById(id);

        function loadCustom() {
          try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr.map((x) => String(x || "").trim()).filter(Boolean) : [];
          } catch {
            return [];
          }
        }

        function saveCustom(arr) {
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(arr)); } catch {}
        }

        function isCustomName(name) {
          if (!name) return false;
          const lower = name.toLowerCase();
          return !BUILTIN_EDITORS.some((b) => b.toLowerCase() === lower);
        }

        function renderOptions(selectName) {
          const sel = $e("editorRefSel");
          const delBtn = $e("editorRefDelBtn");
          if (!sel) return;
          const custom = loadCustom();
          const curVal = selectName !== undefined ? selectName : (window.__editorRefBridge ? window.__editorRefBridge.getSelected() : sel.value);
          sel.innerHTML = "";

          const optNone = document.createElement("option");
          optNone.value = "";
          optNone.textContent = "None (Default / Auto)";
          sel.appendChild(optNone);

          const addGroup = (label, list) => {
            if (!list.length) return;
            const grp = document.createElement("optgroup");
            grp.label = label;
            list.forEach((name) => {
              const o = document.createElement("option");
              o.value = name;
              o.textContent = name;
              grp.appendChild(o);
            });
            sel.appendChild(grp);
          };

          addGroup("Top Editors & Creators", BUILTIN_EDITORS);
          addGroup("My Saved Custom References", custom);

          sel.value = curVal || "";
          if (sel.value !== (curVal || "")) sel.value = "";
          if (window.__editorRefBridge) window.__editorRefBridge.setSelected(sel.value);
          if (delBtn) delBtn.style.display = (sel.value && isCustomName(sel.value)) ? "inline-flex" : "none";
        }

        document.addEventListener("change", (ev) => {
          if (ev.target && ev.target.id === "editorRefSel") {
            const val = ev.target.value || "";
            if (window.__editorRefBridge) window.__editorRefBridge.setSelected(val);
            const delBtn = $e("editorRefDelBtn");
            if (delBtn) delBtn.style.display = (val && isCustomName(val)) ? "inline-flex" : "none";
          }
        });

        document.addEventListener("click", (ev) => {
          const addBtn = ev.target && ev.target.closest ? ev.target.closest("#editorRefAddBtn") : null;
          if (addBtn) {
            const inp = $e("editorRefCustomInp");
            const name = inp ? inp.value.trim() : "";
            if (!name) {
              if (window.__editorRefBridge) window.__editorRefBridge.notify("Pehle editor/creator ka naam likhein.", "warn");
              return;
            }
            const existsBuiltin = BUILTIN_EDITORS.some((b) => b.toLowerCase() === name.toLowerCase());
            const custom = loadCustom();
            const existsCustom = custom.some((c) => c.toLowerCase() === name.toLowerCase());
            if (!existsBuiltin && !existsCustom) {
              custom.push(name);
              saveCustom(custom);
            }
            if (inp) inp.value = "";
            renderOptions(name);
            if (window.__editorRefBridge) window.__editorRefBridge.notify(`Saved "${name}" permanently & selected!`, "ok");
            return;
          }

          const delBtn = ev.target && ev.target.closest ? ev.target.closest("#editorRefDelBtn") : null;
          if (delBtn) {
            const sel = $e("editorRefSel");
            const cur = sel ? sel.value : "";
            if (!cur || !isCustomName(cur)) return;
            const next = loadCustom().filter((c) => c.toLowerCase() !== cur.toLowerCase());
            saveCustom(next);
            renderOptions("");
            if (window.__editorRefBridge) window.__editorRefBridge.notify(`Removed "${cur}".`, "info");
          }
        });

        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => renderOptions(""));
        else setTimeout(() => renderOptions(""), 120);
      })();
    