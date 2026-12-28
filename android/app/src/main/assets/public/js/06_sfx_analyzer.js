
      (function () {
        // SFX Auto-Trim & Peak Analyzer
        window.analyzeSfxBuffer = function (buf) {
          if (!buf || !buf.length) return { trimStart: 0, trimmedDur: 0.4, peakOffset: 0.1 };
          const sr = buf.sampleRate || 44100;
          const ch0 = buf.getChannelData(0);
          let peakAbs = 0, peakIdx = 0;
          for (let i = 0; i < ch0.length; i++) {
            const a = Math.abs(ch0[i]);
            if (a > peakAbs) { peakAbs = a; peakIdx = i; }
          }
          const thresh = Math.max(0.008, peakAbs * 0.04);
          let sIdx = 0, eIdx = ch0.length - 1;
          while (sIdx < ch0.length - 1 && Math.abs(ch0[sIdx]) < thresh) sIdx++;
          while (eIdx > sIdx && Math.abs(ch0[eIdx]) < thresh) eIdx--;
          const trimStart = sIdx / sr;
          const trimmedDur = Math.max(0.08, (eIdx - sIdx) / sr);
          const peakOffset = Math.max(0, (peakIdx - sIdx) / sr);
          return { trimStart, trimmedDur, peakOffset, peakAbs };
        };

        // Multi-Part Timestamp Shifter (v1 parity)
        window.shiftPartTimestamps = function (obj, keys, offsetSec) {
          if (!obj || !offsetSec) return obj;
          const off = Number(offsetSec) || 0;
          const clone = { ...obj };
          (Array.isArray(keys) ? keys : []).forEach((k) => {
            if (!Array.isArray(obj[k])) return;
            clone[k] = obj[k].map((it) => {
              if (!it || typeof it !== "object") return it;
              const c = { ...it };
              if (c.start != null && Number.isFinite(Number(c.start))) c.start = Number((Number(c.start) + off).toFixed(2));
              if (c.end != null && Number.isFinite(Number(c.end))) c.end = Number((Number(c.end) + off).toFixed(2));
              if (c.time != null && Number.isFinite(Number(c.time))) c.time = Number((Number(c.time) + off).toFixed(2));
              if (Array.isArray(c.keyframes)) {
                c.keyframes = c.keyframes.map((kf) => (kf && Number.isFinite(Number(kf.t))) ? { ...kf, t: Number((Number(kf.t) + off).toFixed(2)) } : kf);
              }
              return c;
            });
          });
          return clone;
        };

        // 2.5D Directional Wipe Clip Helper
        window.applyKfWipeClip = function (ctx, x, y, w, h, wipe, wipeDir) {
          const p = Math.max(0, Math.min(1, wipe != null ? Number(wipe) : 1));
          if (p >= 0.999) return;
          ctx.beginPath();
          if (wipeDir === "left") ctx.rect(x + w * (1 - p), y, w * p, h);
          else if (wipeDir === "up") ctx.rect(x, y + h * (1 - p), w, h * p);
          else if (wipeDir === "down") ctx.rect(x, y, w, h * p);
          else ctx.rect(x, y, w * p, h);
          ctx.clip();
        };

        // UI Prefs Persistence (executor_ui_prefs_v1)
        const UI_PREFS_KEY = "executor_ui_prefs_v1";
        const PERSIST_CONTROL_IDS = [
          "previewRatioSel",
          "exportFpsSel",
          "exportResSel",
          "musicVolSlider",
          "voiceVolSlider",
          "sfxVolSlider",
          "recipeInput",
        ];
        window.saveUiPrefs = function () {
          try {
            const controls = {};
            PERSIST_CONTROL_IDS.forEach((id) => {
              const el = document.getElementById(id);
              if (!el) return;
              controls[id] = el.type === "checkbox" ? Boolean(el.checked) : el.value;
            });
            const prefs = {
              activePartIdx: typeof state !== "undefined" ? (Number(state.activePartIdx) || 0) : 0,
              aiColorGradeEnabled: typeof state !== "undefined" ? Boolean(state.aiColorGradeEnabled) : false,
              topProgBar: typeof state !== "undefined" ? Boolean(state.topProgBar) : false,
              controls,
              savedAt: Date.now(),
            };
            localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
          } catch {}
        };
        window.loadUiPrefs = function () {
          try {
            const raw = localStorage.getItem(UI_PREFS_KEY);
            if (!raw) return;
            const p = JSON.parse(raw);
            if (!p || typeof p !== "object") return;
            if (typeof state !== "undefined") {
              if (Number.isFinite(Number(p.activePartIdx))) state.activePartIdx = Math.max(0, Number(p.activePartIdx));
              if (typeof p.aiColorGradeEnabled === "boolean") state.aiColorGradeEnabled = p.aiColorGradeEnabled;
              if (typeof p.topProgBar === "boolean") state.topProgBar = p.topProgBar;
            }
            if (p.controls && typeof p.controls === "object") {
              PERSIST_CONTROL_IDS.forEach((id) => {
                const el = document.getElementById(id);
                if (!el || !(id in p.controls)) return;
                if (el.type === "checkbox") el.checked = Boolean(p.controls[id]);
                else if (p.controls[id] != null && p.controls[id] !== "") el.value = String(p.controls[id]);
              });
            }
          } catch {}
        };
        function bindUiPrefsAutoSave() {
          let t = null;
          const scheduleSave = () => {
            clearTimeout(t);
            t = setTimeout(() => { window.saveUiPrefs(); }, 180);
          };
          PERSIST_CONTROL_IDS.forEach((id) => {
            const el = document.getElementById(id);
            if (!el || el._uiPrefBound) return;
            el._uiPrefBound = true;
            el.addEventListener("change", scheduleSave);
            el.addEventListener("input", scheduleSave);
          });
        }
        window.loadUiPrefs();
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindUiPrefsAutoSave);
        else bindUiPrefsAutoSave();
      })();
    