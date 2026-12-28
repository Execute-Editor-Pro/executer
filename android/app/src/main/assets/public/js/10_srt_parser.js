
      (function () {
        function parseSrtBlocks(srtText) {
          const out = [];
          const t = String(srtText || "").trim();
          if (!t) return out;
          const re = /(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*\n([\s\S]*?)(?=\n\s*\n|$)/g;
          let m;
          while ((m = re.exec(t)) !== null) {
            const start = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
            const end = (+m[5]) * 3600 + (+m[6]) * 60 + (+m[7]) + (+m[8]) / 1000;
            const text = m[9].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().toLowerCase();
            if (text && end > start) out.push({ start, end, text });
          }
          return out;
        }

        function findWordTime(anchor, blocks) {
          const needle = String(anchor || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").trim();
          if (!needle || needle.length < 2) return null;
          for (let i = 0; i < blocks.length; i++) {
            const b = blocks[i];
            const hay = b.text.replace(/[^\p{L}\p{N}\s]/gu, " ");
            const pos = hay.indexOf(needle);
            if (pos !== -1) {
              // Interpolate proportional word position inside the SRT block
              const frac = Math.max(0, Math.min(0.92, pos / Math.max(1, hay.length)));
              return Number((b.start + (b.end - b.start) * frac).toFixed(2));
            }
          }
          return null;
        }

        window.autoSnapCuesToSrt = function (srtText, cuesObj) {
          const blocks = parseSrtBlocks(srtText);
          if (!blocks.length) return { snapped: 0, reason: "no_srt" };
          let snapped = 0;
          const shiftCue = (c, isPoint) => {
            if (!c || !c.anchorWord) return;
            const hit = findWordTime(c.anchorWord, blocks);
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
          if (cuesObj) {
            (cuesObj.broll || []).forEach((c) => shiftCue(c, false));
            (cuesObj.popups || []).forEach((c) => shiftCue(c, false));
            (cuesObj.dynamicGfx || []).forEach((c) => shiftCue(c, false));
            (cuesObj.cinematicFx || []).forEach((c) => shiftCue(c, false));
            (cuesObj.sfx || []).forEach((c) => shiftCue(c, true));
          }
          return { snapped, blocks: blocks.length };
        };
      })();
    