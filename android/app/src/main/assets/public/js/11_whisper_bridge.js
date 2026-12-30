
      (function () {
        function getPlugin() {
          return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.WhisperLocal) || null;
        }
        window.WhisperBridge = {
          isPluginInstalled: () => Boolean(getPlugin()),
          async checkStatus(modelName) {
            const p = getPlugin();
            if (!p || typeof p.isAvailable !== "function") return { libLoaded: false, modelExists: false, reason: "plugin_not_built" };
            return await p.isAvailable({ modelName: modelName || "ggml-small-q5_1.bin" });
          },
          async transcribeWav(wavPath, language) {
            const p = getPlugin();
            if (!p || typeof p.transcribe !== "function") {
              throw new Error("WhisperLocal native plugin APK mein abhi build nahi hua hai.");
            }
            return await p.transcribe({ wavPath, language: language || "hi", modelName: "ggml-small-q5_1.bin" });
          },
          autoSnapToWords(words, cuesObj) {
            if (!Array.isArray(words) || !words.length || !cuesObj) return 0;
            const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").trim();
            const findHit = (anchor) => {
              const target = norm(anchor);
              if (!target || target.length < 2) return null;
              const firstW = target.split(/\s+/)[0];
              for (let i = 0; i < words.length; i++) {
                const nw = norm(words[i] && words[i].word);
                if (!nw) continue;
                if (nw === firstW || nw.includes(firstW) || firstW.includes(nw)) {
                  const st = Number(words[i].start);
                  if (Number.isFinite(st)) return Number(st.toFixed(2));
                }
              }
              return null;
            };
            let snapped = 0;
            const snap = (c, isPoint) => {
              if (!c || !c.anchorWord) return;
              const hit = findHit(c.anchorWord);
              if (hit == null) return;
              if (isPoint) {
                if (Math.abs((Number(c.time) || 0) - hit) <= 2.5) { c.time = hit; snapped++; }
              } else {
                const oldS = Number(c.start) || 0;
                const dur = Math.max(0.4, (Number(c.end) || (oldS + 2)) - oldS);
                if (Math.abs(oldS - hit) <= 2.5) {
                  c.start = hit;
                  c.end = Number((hit + dur).toFixed(2));
                  snapped++;
                }
              }
            };
            (cuesObj.broll || []).forEach((c) => snap(c, false));
            (cuesObj.popups || []).forEach((c) => snap(c, false));
            (cuesObj.dynamicGfx || []).forEach((c) => snap(c, false));
            (cuesObj.cinematicFx || []).forEach((c) => snap(c, false));
            (cuesObj.sfx || []).forEach((c) => snap(c, true));
            return snapped;
          }
        };
      })();
    