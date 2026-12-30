
      (function () {
        const CHUNK_LINES = 900;   // Allow compact Whisper timestamp lines to fit cleanly in 2–3 parts
        const CHUNK_CHARS = 28000; // Safe Android WebView clipboard & Gemini input cap per part
        const MAX_PROMPT_PARTS = 3; // Never shatter one prompt into 6–8 tiny parts
        const $el = (id) => document.getElementById(id);
        window._pvState = { parts: [], idx: 0, rawFull: "" };

        function splitPromptIntoParts(fullText, maxChars, maxLines) {
          const text = String(fullText || "").trim();
          const charLimit = Math.max(4000, Number(maxChars) || CHUNK_CHARS);
          const lineLimit = Math.max(80, Number(maxLines) || CHUNK_LINES);
          if (!text) return [""];
          const allLines = text.split("\n");
          if (allLines.length <= lineLimit && text.length <= charLimit) return [text];

          const rawChunks = [];
          let curLines = [];
          let curChars = 0;

          for (let i = 0; i < allLines.length; i++) {
            const line = allLines[i];
            if (curLines.length > 0 && (curLines.length >= lineLimit || (curChars + line.length + 1) > charLimit)) {
              // Prefer breaking cleanly on a section heading (### ) or blank line instead of slicing an example mid-rule
              let breakAt = -1;
              const minKeep = Math.max(1, Math.floor(curLines.length * 0.55));
              for (let k = curLines.length - 1; k >= minKeep; k--) {
                const ln = curLines[k];
                if (ln.trim() === "" || /^###\s+/.test(ln.trim())) {
                  breakAt = k;
                  break;
                }
              }
              if (breakAt > 0 && breakAt < curLines.length) {
                const head = curLines.slice(0, breakAt);
                const tail = curLines.slice(breakAt).filter((x, xi) => !(xi === 0 && x.trim() === ""));
                rawChunks.push(head.join("\n"));
                curLines = tail;
                curChars = tail.reduce((s, x) => s + x.length + 1, 0);
              } else {
                rawChunks.push(curLines.join("\n"));
                curLines = [];
                curChars = 0;
              }
            }
            if (line.length > charLimit) {
              // Rare single mega-line: split cleanly on spaces
              let rem = line;
              while (rem.length > charLimit) {
                let cut = rem.lastIndexOf(" ", charLimit);
                if (cut < Math.floor(charLimit * 0.6)) cut = charLimit;
                rawChunks.push(rem.slice(0, cut).trim());
                rem = rem.slice(cut).trim();
              }
              if (rem) { curLines.push(rem); curChars = rem.length; }
            } else {
              curLines.push(line);
              curChars += line.length + 1;
            }
          }
          if (curLines.length) rawChunks.push(curLines.join("\n"));

          // Hard cap: auto-rebalance into at most MAX_PROMPT_PARTS (3) clean parts
          let finalChunks = rawChunks;
          if (finalChunks.length > MAX_PROMPT_PARTS) {
            const targetChars = Math.ceil(text.length / MAX_PROMPT_PARTS);
            const balanced = [];
            let bucket = [];
            let bucketLen = 0;
            for (let i = 0; i < allLines.length; i++) {
              const ln = allLines[i];
              const nextLen = bucketLen + ln.length + 1;
              if (bucket.length > 0 && balanced.length < MAX_PROMPT_PARTS - 1 && nextLen > targetChars) {
                balanced.push(bucket.join("\n"));
                bucket = [ln];
                bucketLen = ln.length + 1;
              } else {
                bucket.push(ln);
                bucketLen = nextLen;
              }
            }
            if (bucket.length) balanced.push(bucket.join("\n"));
            finalChunks = balanced;
          }

          const total = finalChunks.length;
          if (total <= 1) return finalChunks;
          return finalChunks.map((chunk, i) => {
            const num = i + 1;
            const remaining = total - num;
            if (num < total) {
              return `[PROMPT PART ${num}/${total} — ${remaining} MORE PART(S) COMING. READ & WAIT, DO NOT OUTPUT EDIT YET.]\n\n${chunk}\n\n[END OF PROMPT PART ${num}/${total} — ${num} RECEIVED, ${remaining} LEFT. Reply only "Got Part ${num}/${total} (${remaining} left)" and wait for Part ${num + 1}/${total}.]`;
            }
            return `[PROMPT PART ${num}/${total} — FINAL PART (0 LEFT).]\n\n${chunk}\n\n[COMPLETE PROMPT RECEIVED — ALL ${total}/${total} PARTS DONE (0 LEFT). NOW EXECUTE STEP 1..3.]`;
          });
        }

        function renderViewerPart(idx) {
          const st = window._pvState;
          if (!st.parts.length) return;
          st.idx = Math.max(0, Math.min(st.parts.length - 1, Number(idx) || 0));
          const ta = $el("promptViewerText");
          const meta = $el("promptViewerPartMeta");
          const bar = $el("promptViewerPartsBar");
          const copyBtn = $el("promptViewerCopyBtn");
          const prevBtn = $el("promptViewerPrevBtn");
          const nextBtn = $el("promptViewerNextBtn");

          const activeTxt = st.parts[st.idx] || "";
          if (ta) {
            ta.value = activeTxt;
            ta.scrollTop = 0;
          }
          const total = st.parts.length;
          if (meta) {
            const lnCnt = activeTxt ? activeTxt.split("\n").length : 0;
            meta.textContent = total > 1
              ? `Part ${st.idx + 1}/${total} • ${lnCnt} lines • ${activeTxt.length.toLocaleString()} chars`
              : `${lnCnt} lines • ${activeTxt.length.toLocaleString()} chars`;
          }
          if (copyBtn) {
            copyBtn.textContent = total > 1 ? `Copy Part ${st.idx + 1}` : "Copy Prompt";
          }
          if (prevBtn) {
            prevBtn.style.display = total > 1 ? "inline-flex" : "none";
            prevBtn.disabled = st.idx <= 0;
            prevBtn.style.opacity = st.idx <= 0 ? "0.45" : "1";
          }
          if (nextBtn) {
            nextBtn.style.display = total > 1 ? "inline-flex" : "none";
            nextBtn.disabled = st.idx >= total - 1;
            nextBtn.style.opacity = st.idx >= total - 1 ? "0.45" : "1";
          }
          if (bar) {
            bar.style.display = total > 1 ? "flex" : "none";
            bar.replaceChildren();
            if (total > 1) {
              const lbl = document.createElement("span");
              lbl.style.cssText = "font-size:10.5px;font-weight:700;color:#fde047;white-space:nowrap;flex-shrink:0;margin-right:2px;";
              lbl.textContent = `${total} Parts:`;
              bar.appendChild(lbl);
              st.parts.forEach((_, i) => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "btn";
                const isAct = i === st.idx;
                btn.textContent = `Part ${i + 1}`;
                btn.style.cssText = isAct
                  ? "padding:4px 10px;font-size:11px;font-weight:700;white-space:nowrap;flex-shrink:0;background:var(--accent,#fde047);color:#0f1016;border-color:var(--accent,#fde047);"
                  : "padding:4px 10px;font-size:11px;white-space:nowrap;flex-shrink:0;background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.18);";
                btn.addEventListener("click", () => renderViewerPart(i));
                bar.appendChild(btn);
              });
            }
          }
        }

        window.openPromptViewerWithParts = function (fullText) {
          window._pvState.rawFull = String(fullText || "");
          window._pvState.parts = splitPromptIntoParts(fullText, CHUNK_CHARS);
          renderViewerPart(0);
        };

        function bindNav() {
          const prevBtn = $el("promptViewerPrevBtn");
          const nextBtn = $el("promptViewerNextBtn");
          if (prevBtn && !prevBtn._bound) {
            prevBtn._bound = true;
            prevBtn.addEventListener("click", () => renderViewerPart(window._pvState.idx - 1));
          }
          if (nextBtn && !nextBtn._bound) {
            nextBtn._bound = true;
            nextBtn.addEventListener("click", () => renderViewerPart(window._pvState.idx + 1));
          }
        }
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindNav);
        else bindNav();
      })();
    