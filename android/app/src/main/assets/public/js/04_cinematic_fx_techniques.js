
      // BATCH 2: window.CinematicFX + Built-in 2D/3D Techniques Dispatcher (WebView-safe Canvas2D!)
      (function () {
        const fxList = [];
        function renderCinematicFX(ctx, vx, vy, vw, vh, t) {
          if (!ctx || !fxList.length || vw <= 2 || vh <= 2) return;
          for (const fx of fxList) {
            if (!fx || t < fx.start || t > fx.end) continue;
            const dur = Math.max(0.05, fx.end - fx.start);
            const lt = Math.max(0, t - fx.start);
            const rem = Math.max(0, fx.end - t);
            const fade = Math.max(0.05, Number(fx.fade || 0.3));
            const aIn = Math.min(1, lt / fade);
            const aOut = Math.min(1, rem / fade);
            const env = Math.min(aIn, aOut);
            ctx.save();
            ctx.beginPath(); ctx.rect(vx, vy, vw, vh); ctx.clip();
            ctx.translate(vx, vy);
            if (fx.type === "letterbox") {
              const barH = vh * Math.max(0.04, Math.min(0.18, Number(fx.ratio || 0.1))) * env;
              ctx.fillStyle = "#000000";
              ctx.fillRect(0, 0, vw, barH);
              ctx.fillRect(0, vh - barH, vw, barH);
            } else if (fx.type === "spotlight") {
              const cx = (fx.xPct != null ? Number(fx.xPct) : 0.5) * vw;
              const cy = (fx.yPct != null ? Number(fx.yPct) : 0.48) * vh;
              const rad = (fx.radiusPct != null ? Number(fx.radiusPct) : 0.24) * Math.min(vw, vh);
              const al = Math.max(0.1, Math.min(0.85, Number(fx.alpha || 0.5))) * env;
              const g = ctx.createRadialGradient(cx, cy, rad * 0.45, cx, cy, Math.hypot(vw, vh) * 0.65);
              g.addColorStop(0, "rgba(0,0,0,0)");
              g.addColorStop(1, `rgba(0,0,0,${al.toFixed(3)})`);
              ctx.fillStyle = g;
              ctx.fillRect(0, 0, vw, vh);
            } else if (fx.type === "grain") {
              const inten = Math.max(0.01, Math.min(0.18, Number(fx.intensity || 0.05))) * env;
              ctx.fillStyle = `rgba(255,255,255,${(inten * 0.6).toFixed(3)})`;
              const step = 44;
              const seed = Math.floor(t * 24);
              for (let y = 0; y < vh; y += step) {
                for (let x = 0; x < vw; x += step) {
                  const n = Math.sin((x * 12.9898 + y * 78.233 + seed * 43.1)) * 43758.5453;
                  if ((n - Math.floor(n)) > 0.72) ctx.fillRect(x, y, 2, 2);
                }
              }
            } else if (fx.type === "annotation") {
              const drawDur = Math.max(0.12, Number(fx.drawDur || 0.45));
              const p = Math.max(0, Math.min(1, lt / drawDur));
              ctx.strokeStyle = fx.color || "#facc15";
              ctx.lineWidth = Math.max(3, Math.round(Math.min(vw, vh) * 0.009));
              ctx.lineCap = "round"; ctx.lineJoin = "round";
              ctx.globalAlpha = env;
              const x1 = (fx.xPct != null ? Number(fx.xPct) : 0.5) * vw;
              const y1 = (fx.yPct != null ? Number(fx.yPct) : 0.5) * vh;
              if (fx.shape === "circle") {
                const r = (fx.rPct != null ? Number(fx.rPct) : 0.13) * Math.min(vw, vh);
                ctx.beginPath(); ctx.arc(x1, y1, r, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * p); ctx.stroke();
              } else if (fx.shape === "underline" || fx.shape === "highlight") {
                const x2 = (fx.x2Pct != null ? Number(fx.x2Pct) : 0.72) * vw;
                if (fx.shape === "highlight") { ctx.globalAlpha = 0.34 * env; ctx.lineWidth *= 3.2; }
                ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 + (x2 - x1) * p, y1); ctx.stroke();
              } else if (fx.shape === "arrow") {
                const x2 = (fx.x2Pct != null ? Number(fx.x2Pct) : 0.68) * vw;
                const y2 = (fx.y2Pct != null ? Number(fx.y2Pct) : 0.38) * vh;
                const cx2 = x1 + (x2 - x1) * p, cy2 = y1 + (y2 - y1) * p;
                ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(cx2, cy2); ctx.stroke();
                if (p > 0.75) {
                  const ang = Math.atan2(y2 - y1, x2 - x1), hl = 16;
                  ctx.beginPath();
                  ctx.moveTo(cx2, cy2); ctx.lineTo(cx2 - hl * Math.cos(ang - 0.5), cy2 - hl * Math.sin(ang - 0.5));
                  ctx.moveTo(cx2, cy2); ctx.lineTo(cx2 - hl * Math.cos(ang + 0.5), cy2 - hl * Math.sin(ang + 0.5));
                  ctx.stroke();
                }
              }
            }
            ctx.restore();
          }
        }
        window.CinematicFX = {
          list: fxList,
          ingest: (arr, append) => {
            if (!append) fxList.length = 0;
            if (!Array.isArray(arr)) return;
            arr.forEach((x) => {
              if (!x || !x.type) return;
              const st = Math.max(0, Number(x.start) || 0);
              const en = Number(x.end) > st ? Number(x.end) : st + 3;
              fxList.push(Object.assign({}, x, { start: st, end: en }));
            });
          },
          renderAt: renderCinematicFX,
        };

        // Built-in 2D + Canvas2D-projected 3D techniques (zero black-screen WebGL risk!)
        const TECHNIQUES = {
          timeline_scrubber: (ctx, t, dur, w, h, p) => {
            const safeDur = Math.max(0.1, Number(dur) || 1);
            const prog = Math.max(0, Math.min(1, t / safeDur));
            const acc = p.accent || "#38bdf8";
            const txt = p.textColor || "#ffffff";
            const title = String(p.title || p.headline || p.heading || p.label || "").trim();
            const subtitle = String(p.subtitle || p.caption || p.subtext || "").trim();
            const rawLabels = Array.isArray(p.labels) && p.labels.length ? p.labels
              : (Array.isArray(p.milestones) && p.milestones.length ? p.milestones
              : (Array.isArray(p.items) && p.items.length ? p.items : []));
            const rawVals = Array.isArray(p.values) ? p.values : [];
            const labels = rawLabels.map((it) => (it && typeof it === "object")
              ? String(it.label || it.title || it.text || it.name || "").trim()
              : String(it == null ? "" : it).trim()
            ).filter(Boolean);
            const hasLabels = labels.length > 0;

            const minDim = Math.min(w, h);
            const y = h * (hasLabels ? 0.79 : 0.80);
            const x0 = w * 0.12, x1 = w * 0.88, spanW = x1 - x0;
            const headX = x0 + spanW * prog;
            const _gStartT = Number(p._gfxStart) || 0;
            const _enterArrT = Array.isArray(p.enterTimes) ? p.enterTimes : null;

            ctx.save();
            // Subtle lower-third readability scrim so white text pops on bright backgrounds without covering the face
            const scrimTop = h * (subtitle ? 0.56 : 0.62);
            const scrim = ctx.createLinearGradient(0, scrimTop, 0, h);
            scrim.addColorStop(0, "rgba(2,6,23,0)");
            scrim.addColorStop(0.45, "rgba(2,6,23,0.48)");
            scrim.addColorStop(1, "rgba(2,6,23,0.78)");
            ctx.fillStyle = scrim;
            ctx.fillRect(0, scrimTop, w, h - scrimTop);

            // Title & Subtitle cleanly stacked above the scrubber line
            const subFs = Math.max(11, Math.round(minDim * 0.032));
            const titleFs = Math.max(13, Math.round(minDim * 0.048));
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.shadowColor = "rgba(0,0,0,0.72)";
            ctx.shadowBlur = 10;
            ctx.shadowOffsetY = 2;
            const titleY = subtitle ? (y - subFs * 1.45 - Math.max(16, minDim * 0.038)) : (y - Math.max(18, minDim * 0.042));
            if (title) {
              ctx.fillStyle = txt;
              ctx.font = `800 ${titleFs}px system-ui,sans-serif`;
              ctx.fillText(title, w * 0.5, titleY, w * 0.84);
            }
            if (subtitle) {
              ctx.fillStyle = "rgba(241,245,249,0.90)";
              ctx.font = `600 ${subFs}px system-ui,sans-serif`;
              ctx.fillText(subtitle, w * 0.5, y - Math.max(14, minDim * 0.034), w * 0.84);
            }
            ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

            // Track background & active progress fill
            const lineW = Math.max(4, Math.round(minDim * 0.011));
            ctx.lineCap = "round";
            ctx.strokeStyle = "rgba(255,255,255,0.28)";
            ctx.lineWidth = lineW;
            ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();

            ctx.strokeStyle = acc;
            ctx.lineWidth = lineW;
            ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(headX, y); ctx.stroke();

            // Milestone ticks + labels (word-synced via enterAt/enterTimes if provided, else scrubber progress)
            if (hasLabels) {
              const n = labels.length;
              const lblFs = Math.max(10, Math.round(minDim * 0.031));
              const valFs = Math.max(9, Math.round(minDim * 0.026));
              const tickR = Math.max(5, Math.round(minDim * 0.013));
              labels.forEach((lbl, i) => {
                const frac = n === 1 ? 0.5 : (i / (n - 1));
                const mx = x0 + spanW * frac;
                let reachT = frac * safeDur;
                const rawItem = rawLabels[i];
                let explicitT = (rawItem && typeof rawItem === "object")
                  ? (rawItem.enterAt ?? rawItem.revealAt ?? rawItem.wordAt ?? rawItem.at ?? rawItem.time)
                  : (_enterArrT && _enterArrT[i] != null ? _enterArrT[i] : null);
                if (explicitT != null && explicitT !== "" && Number.isFinite(Number(explicitT))) {
                  let ev = Number(explicitT);
                  if (_gStartT > 0 && ev >= _gStartT && ev <= _gStartT + safeDur + 0.5) ev -= _gStartT;
                  reachT = Math.max(0, Math.min(safeDur, ev));
                }
                const active = explicitT != null && explicitT !== ""
                  ? (t >= reachT - 0.05)
                  : (prog >= frac - 0.03);
                const revAlpha = active ? 1.0 : 0.42;

                // Tick circle on track
                ctx.save();
                ctx.globalAlpha *= active ? 1 : 0.65;
                ctx.fillStyle = active ? acc : "#0f172a";
                ctx.strokeStyle = active ? "#ffffff" : "rgba(255,255,255,0.55)";
                ctx.lineWidth = Math.max(2, minDim * 0.004);
                ctx.beginPath(); ctx.arc(mx, y, tickR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.restore();

                // Label text below tick (clamp edge alignment so outer labels never clip)
                ctx.save();
                ctx.globalAlpha *= revAlpha;
                ctx.shadowColor = "rgba(0,0,0,0.85)";
                ctx.shadowBlur = 8;
                ctx.fillStyle = active ? "#ffffff" : "rgba(226,232,240,0.85)";
                ctx.font = `${active ? 800 : 600} ${lblFs}px system-ui,sans-serif`;
                ctx.textAlign = (n > 1 && i === 0) ? "left" : ((n > 1 && i === n - 1) ? "right" : "center");
                ctx.textBaseline = "top";
                const maxLblW = n > 1 ? Math.max(60, (spanW / (n - 1)) * 0.88) : w * 0.72;
                ctx.fillText(lbl, mx, y + tickR + Math.max(8, minDim * 0.018), maxLblW);
                const subVal = (rawVals[i] != null && typeof rawVals[i] !== "object" && String(rawVals[i]).trim() && String(rawVals[i]).trim() !== lbl)
                  ? String(rawVals[i]).trim()
                  : ((rawItem && typeof rawItem === "object" && rawItem.value != null) ? String(rawItem.value).trim() : "");
                if (subVal) {
                  ctx.fillStyle = acc;
                  ctx.font = `700 ${valFs}px system-ui,sans-serif`;
                  ctx.fillText(subVal, mx, y + tickR + Math.max(8, minDim * 0.018) + lblFs * 1.22, maxLblW);
                }
                ctx.restore();
              });
            }

            // Moving scrubber playhead dot
            const headR = Math.max(8, Math.round(minDim * 0.020));
            ctx.shadowColor = acc;
            ctx.shadowBlur = 12;
            ctx.fillStyle = acc;
            ctx.beginPath(); ctx.arc(headX, y, headR, 0, Math.PI * 2); ctx.fill();
            ctx.shadowBlur = 0;
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = Math.max(2, minDim * 0.005);
            ctx.stroke();
            ctx.restore();
          },
          hero_brush_word: (ctx, t, dur, w, h, p) => {
            const e = 1 - Math.pow(1 - Math.min(1, t / 0.32), 3);
            const acc = p.accent || "#f59e0b";
            let isBright = false;
            const mHex = /^#?([0-9a-f]{6})$/i.exec(String(acc).trim());
            if (mHex) {
              const r = parseInt(mHex[1].slice(0, 2), 16), g = parseInt(mHex[1].slice(2, 4), 16), b = parseInt(mHex[1].slice(4, 6), 16);
              isBright = (0.299 * r + 0.587 * g + 0.114 * b) > 150;
            }
            let _txtLum = 1;
            const _tHex = /^#?([0-9a-f]{6})$/i.exec(String(p.textColor || "").trim());
            if (_tHex) {
              const _tr = parseInt(_tHex[1].slice(0, 2), 16), _tg = parseInt(_tHex[1].slice(2, 4), 16), _tb = parseInt(_tHex[1].slice(4, 6), 16);
              _txtLum = (0.299 * _tr + 0.587 * _tg + 0.114 * _tb) / 255;
            }
            const txt = p.textColor && !(isBright && _txtLum > 0.62) && !(!isBright && _txtLum < 0.35)
              ? p.textColor
              : (isBright ? "#0f1016" : "#ffffff");
            const word = String(p.title || p.headline || p.heading || p.text || p.word || p.label || p.caption || p.content || p.hook || p.value || p.subtitle || "").trim();
            const sub = String(p.subtitle || p.caption || "").trim();
            const showSub = sub && sub.toLowerCase() !== word.toLowerCase();
            if (!word) return;
            // Face-safe lower-third default (0.80) instead of dead-center mouth (0.50)
            const cy = h * (p.yPct != null ? Math.max(0.14, Math.min(0.88, Number(p.yPct))) : 0.80);
            const cx = w * 0.5;
            const fs = Math.round(Math.min(w, h) * 0.082);
            ctx.save();
            ctx.font = `900 ${fs}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            const tw = Math.min(w * 0.86, ctx.measureText(word).width + fs * 0.9);
            const bh = fs * 1.32;
            const bx = cx - tw * 0.5, by = cy - bh * 0.5;
            ctx.save();
            ctx.beginPath();
            ctx.rect(bx, by - 4, tw * e, bh + 8);
            ctx.clip();
            ctx.shadowColor = "rgba(0,0,0,0.38)"; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
            ctx.fillStyle = acc;
            ctx.fillRect(bx, by, tw, bh);
            ctx.shadowColor = "transparent";
            ctx.fillStyle = txt;
            ctx.fillText(word, cx, cy + 1, w * 0.82);
            ctx.restore();
            if (showSub) {
              const subFs = Math.max(12, Math.round(Math.min(w, h) * 0.036));
              const subAlpha = Math.max(0, Math.min(1, (t - 0.14) / 0.25));
              const subY = Math.min(h - subFs * 0.95, by + bh + subFs * 0.95);
              ctx.save();
              ctx.globalAlpha *= subAlpha;
              ctx.font = `700 ${subFs}px system-ui,sans-serif`;
              ctx.textAlign = "center"; ctx.textBaseline = "middle";
              const sw = Math.min(w * 0.86, ctx.measureText(sub).width + subFs * 0.95);
              const sh = subFs * 1.48;
              ctx.fillStyle = "rgba(15,16,22,0.82)";
              ctx.beginPath();
              if (ctx.roundRect) ctx.roundRect(cx - sw * 0.5, subY - sh * 0.5, sw, sh, 8);
              else ctx.rect(cx - sw * 0.5, subY - sh * 0.5, sw, sh);
              ctx.fill();
              ctx.fillStyle = "#f8fafc";
              ctx.fillText(sub, cx, subY + 0.5, w * 0.82);
              ctx.restore();
            }
            ctx.restore();
          },
          paper_match_cut: (ctx, t, dur, w, h, p) => {
            const word = p.highlightWord || p.title || p.label || "FACT";
            const hi = p.highlightColor || "#facc15";
            const theme = p.paperTheme || "cream";
            const bg = theme === "dark" ? "#15181f" : theme === "blueprint" ? "#13294b" : "#f5efe0";
            const ink = (theme === "dark" || theme === "blueprint") ? "#f8fafc" : "#1e293b";
            const step = Math.max(0.14, Math.min(0.4, Number(p.cutInterval) || 0.22));
            const idx = Math.floor(t / step);
            ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = "rgba(100,116,139,0.22)"; ctx.lineWidth = 2;
            const off = (idx % 3 - 1) * 18;
            for (let yy = h * 0.14; yy < h * 0.88; yy += h * 0.055) {
              ctx.beginPath(); ctx.moveTo(w * 0.1 + off, yy); ctx.lineTo(w * 0.9 + off, yy); ctx.stroke();
            }
            const fs = Math.round(Math.min(w, h) * 0.09);
            ctx.font = `900 ${fs}px Georgia,serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            const tw = Math.min(w * 0.78, ctx.measureText(word).width + 32);
            ctx.fillStyle = hi; ctx.fillRect(w * 0.5 - tw * 0.5, h * 0.5 - fs * 0.6, tw, fs * 1.2);
            ctx.fillStyle = "#111318"; ctx.fillText(word, w * 0.5, h * 0.5, w * 0.75);
            if (p.subtitle) {
              ctx.fillStyle = ink;
              ctx.font = `600 ${Math.max(12, Math.round(Math.min(w, h) * 0.034))}px system-ui,sans-serif`;
              ctx.fillText(String(p.subtitle), w * 0.5, h * 0.5 + fs * 1.05, w * 0.80);
            }
          },
          "3d_pillar_chart": (ctx, t, dur, w, h, p) => {
            // Crisp editorial 2D bar chart (no fake-3D extruded boxes) with staggered wipe-up + dissolve reveals
            const vals = Array.isArray(p.values) && p.values.length ? p.values : [35, 68, 92];
            const labels = Array.isArray(p.labels) ? p.labels : [];
            const unit = String(p.unit || "");
            const maxV = Math.max(1, ...vals.map((v) => Number(v && v.value != null ? v.value : v) || 0));
            const bg = p.backdropColor || "#0d1522", acc = p.accent || "#38bdf8", sec = p.secondaryColor || "#fbbf24";
            if (!p.transparentBg) {
              ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            }
            const baseY = h * 0.80, maxH = h * 0.48, n = vals.length;
            const leftX = w * 0.10, rightX = w * 0.90;
            // Subtle horizontal gridlines + baseline
            ctx.save();
            ctx.strokeStyle = "rgba(255,255,255,0.09)"; ctx.lineWidth = Math.max(1, h * 0.002);
            for (let g = 1; g <= 3; g++) {
              const gy = baseY - (maxH * g / 3);
              ctx.beginPath(); ctx.moveTo(leftX, gy); ctx.lineTo(rightX, gy); ctx.stroke();
            }
            ctx.strokeStyle = "rgba(255,255,255,0.28)"; ctx.lineWidth = Math.max(2, h * 0.0035);
            ctx.beginPath(); ctx.moveTo(leftX, baseY); ctx.lineTo(rightX, baseY); ctx.stroke();
            ctx.restore();

            const slotW = (rightX - leftX) / n;
            const bw = Math.min(126, slotW * 0.54);
            const r = Math.min(14, bw * 0.22);
            const valFs = Math.round(Math.min(w, h) * 0.056);
            const lblFs = Math.round(Math.min(w, h) * 0.036);
            const _gStartB = Number(p._gfxStart) || 0;
            const _enterArrB = Array.isArray(p.enterTimes) ? p.enterTimes : null;
            const _normEnterB = (raw, idx, fallback) => {
              let v = (raw && typeof raw === "object")
                ? (raw.enterAt ?? raw.revealAt ?? raw.wordAt ?? raw.at ?? raw.time)
                : (_enterArrB && _enterArrB[idx] != null ? _enterArrB[idx] : null);
              if (v == null || v === "" || !Number.isFinite(Number(v))) return fallback;
              v = Number(v);
              if (_gStartB > 0 && v >= _gStartB && v <= _gStartB + dur + 0.5) v = v - _gStartB;
              return Math.max(0, Math.min(Math.max(0, dur - 0.12), v));
            };
            const stepDur = Math.max(0.28, Math.min(0.62, dur / Math.max(2.2, n + 1.0)));
            const stagger = Math.max(0.20, Math.min(0.55, (dur * 0.62) / Math.max(1, n)));
            const titleIn = 1 - Math.pow(1 - Math.min(1, t / 0.35), 3);

            const drawRoundTopBar = (x, y, barW, barH, rad) => {
              const rr = Math.min(rad, barW * 0.5, barH * 0.5);
              ctx.beginPath();
              ctx.moveTo(x, y + barH);
              ctx.lineTo(x, y + rr);
              ctx.quadraticCurveTo(x, y, x + rr, y);
              ctx.lineTo(x + barW - rr, y);
              ctx.quadraticCurveTo(x + barW, y, x + barW, y + rr);
              ctx.lineTo(x + barW, y + barH);
              ctx.closePath();
            };

            vals.forEach((raw, i) => {
              const v = Number(raw && raw.value != null ? raw.value : raw) || 0;
              const lbl = (raw && typeof raw === "object" && raw.label) ? String(raw.label) : (labels[i] ? String(labels[i]) : `#${i + 1}`);
              const enterAtB = _normEnterB(raw, i, i * stagger);
              const localP = Math.max(0, Math.min(1, (t - enterAtB) / stepDur));
              if (localP <= 0.001) return;
              const eased = 1 - Math.pow(1 - localP, 3);
              const bh = Math.max(6, (v / maxV) * maxH * eased);
              const bx = leftX + i * slotW + (slotW - bw) * 0.5;
              const by = baseY - bh;
              const clr = (raw && raw.color) ? raw.color : (i % 2 === 0 ? acc : sec);

              ctx.save();
              ctx.globalAlpha *= Math.min(1, localP * 1.45);
              // Soft flat rounded bar with clean vertical gradient
              const grad = ctx.createLinearGradient(bx, by, bx, baseY);
              grad.addColorStop(0, clr);
              grad.addColorStop(1, "rgba(15,23,42,0.52)");
              drawRoundTopBar(bx, by, bw, bh, r);
              ctx.fillStyle = grad; ctx.fill();
              // Crisp 1px top highlight edge
              ctx.strokeStyle = "rgba(255,255,255,0.28)";
              ctx.lineWidth = 1.5;
              ctx.stroke();

              // Crisp animated value above bar
              ctx.fillStyle = "#ffffff";
              ctx.font = `800 ${valFs}px system-ui,sans-serif`;
              ctx.textAlign = "center"; ctx.textBaseline = "bottom";
              ctx.fillText(`${Math.round(v * eased)}${unit}`, bx + bw * 0.5, by - Math.max(8, h * 0.015));

              // Clean category label below baseline
              ctx.fillStyle = "rgba(226,232,240,0.95)";
              ctx.font = `600 ${lblFs}px system-ui,sans-serif`;
              ctx.textBaseline = "top";
              ctx.fillText(lbl, bx + bw * 0.5, baseY + h * 0.025, slotW * 0.92);
              ctx.restore();
            });

            if (p.title || p.subtitle) {
              ctx.save();
              ctx.globalAlpha *= titleIn;
              ctx.textAlign = "center"; ctx.textBaseline = "middle";
              if (p.title) {
                ctx.fillStyle = "#ffffff";
                ctx.font = `800 ${Math.round(Math.min(w, h) * 0.068)}px system-ui,sans-serif`;
                ctx.fillText(String(p.title), w * 0.5, h * (0.12 + (1 - titleIn) * 0.03), w * 0.88);
              }
              if (p.subtitle) {
                ctx.fillStyle = "rgba(226,232,240,0.88)";
                ctx.font = `600 ${Math.max(12, Math.round(Math.min(w, h) * 0.034))}px system-ui,sans-serif`;
                ctx.fillText(String(p.subtitle), w * 0.5, h * ((p.title ? 0.195 : 0.13) + (1 - titleIn) * 0.02), w * 0.86);
              }
              ctx.restore();
            }
          },
          "camera_table_pan": (ctx, t, dur, w, h, p) => {
            // Virtual tabletop 3D camera pan & zoom across staggered stations (cutouts/vectors/images reveal via wipe/dissolve)
            const bg = p.backdropColor || "#101622";
            const acc = p.accent || "#38bdf8";
            const _fbLabels = Array.isArray(p.labels) && p.labels.length ? p.labels : null;
            const rawItems = Array.isArray(p.items) && p.items.length ? p.items : (_fbLabels
              ? _fbLabels.map((lb, li) => ({ label: String(lb || ""), caption: "", assetKey: "", x: 0.18 + (li / Math.max(1, _fbLabels.length - 1)) * 0.64, y: (li % 2 === 0 ? 0.50 : 0.44), w: 0.26, h: 0.34, reveal: li % 2 === 0 ? "wipe" : "dissolve" }))
              : [
                { label: p.title || "Part 1", caption: p.subtitle || "", assetKey: "", x: 0.20, y: 0.50, w: 0.28, h: 0.36, reveal: "wipe" },
                { label: "Part 2", caption: "", assetKey: "", x: 0.52, y: 0.44, w: 0.28, h: 0.36, reveal: "dissolve" },
                { label: "Part 3", caption: "", assetKey: "", x: 0.82, y: 0.54, w: 0.28, h: 0.36, reveal: "wipe" }
              ]);
            const n = rawItems.length;
            const boardW = w * Math.max(1.55, 0.95 + n * 0.48);
            const boardH = h * 1.18;
            const easeIO = (u) => u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;

            const _gStartC = Number(p._gfxStart) || 0;
            const _enterArrC = Array.isArray(p.enterTimes) ? p.enterTimes : null;
            const enterTimes = rawItems.map((it, idx) => {
              let v = (it && typeof it === "object")
                ? (it.enterAt ?? it.revealAt ?? it.wordAt ?? it.at ?? it.time)
                : null;
              if ((v == null || v === "") && _enterArrC && _enterArrC[idx] != null) v = _enterArrC[idx];
              if (v == null || v === "" || !Number.isFinite(Number(v))) {
                return idx * (dur * 0.65 / Math.max(1, n));
              }
              v = Number(v);
              if (_gStartC > 0 && v >= _gStartC && v <= _gStartC + dur + 0.5) v = v - _gStartC;
              return Math.max(0, Math.min(Math.max(0, dur - 0.15), v));
            });

            // Hold camera on station i until station i+1's spoken-word enterAt hits, then smooth easeInOutCubic pan
            const normT = Math.max(0, Math.min(1, dur > 0 ? t / dur : 0));
            let idxA = 0, idxB = 0, blend = 0;
            for (let s = 0; s < n - 1; s++) {
              const targetT = enterTimes[s + 1];
              const prevT = enterTimes[s];
              const panDur = Math.max(0.32, Math.min(0.68, Math.max(0.32, (targetT - prevT) * 0.55)));
              const panStart = Math.max(prevT, targetT - panDur * 0.72);
              const panEnd = panStart + panDur;
              if (t >= panEnd) {
                idxA = s + 1; idxB = s + 1; blend = 0;
              } else if (t > panStart) {
                idxA = s; idxB = s + 1;
                blend = easeIO((t - panStart) / Math.max(0.01, panEnd - panStart));
                break;
              } else {
                idxA = s; idxB = s; blend = 0;
                break;
              }
            }
            const itA = rawItems[idxA], itB = rawItems[idxB];
            const ax = Number(itA.x != null ? itA.x : (idxA + 0.5) / n);
            const ay = Number(itA.y != null ? itA.y : 0.5);
            const bx = Number(itB.x != null ? itB.x : (idxB + 0.5) / n);
            const by = Number(itB.y != null ? itB.y : 0.5);
            const camX = (ax + (bx - ax) * blend) * boardW;
            const camY = (ay + (by - ay) * blend) * boardH;
            const zA = Number(itA.focusZoom) || 1.06;
            const zB = Number(itB.focusZoom) || 1.06;
            const camZoom = (zA + (zB - zA) * blend) + 0.025 * Math.sin(normT * Math.PI * 2);
            const tilt = ((bx - ax) * (0.5 - Math.abs(blend - 0.5))) * 0.03;

            if (!p.transparentBg) {
              ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            }

            ctx.save();
            ctx.translate(w * 0.5, h * 0.5);
            ctx.rotate(tilt);
            ctx.scale(camZoom, camZoom);
            ctx.translate(-camX, -camY);

            // Subtle tabletop grid so camera movement reads clearly as one physical desk
            if (!p.transparentBg) {
              ctx.strokeStyle = "rgba(255,255,255,0.05)";
              ctx.lineWidth = 1.5;
              const step = Math.max(48, Math.round(Math.min(w, h) * 0.09));
              for (let gx = 0; gx <= boardW; gx += step) {
                ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, boardH); ctx.stroke();
              }
              for (let gy = 0; gy <= boardH; gy += step) {
                ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(boardW, gy); ctx.stroke();
              }
            }

            const assets = (window.DynamicEngine && window.DynamicEngine.state && window.DynamicEngine.state.assets) || {};
            rawItems.forEach((it, i) => {
              const enterAt = enterTimes[i];
              const revDur = Math.max(0.32, Math.min(0.65, dur * 0.22));
              const localP = Math.max(0, Math.min(1, (t - enterAt) / revDur));
              if (localP <= 0.001) return;
              const e = 1 - Math.pow(1 - localP, 3);
              const ix = Number(it.x != null ? it.x : (i + 0.5) / n) * boardW;
              const iy = Number(it.y != null ? it.y : 0.5) * boardH;
              const iw = Number(it.w || 0.28) * w;
              const ih = Number(it.h || 0.36) * h;
              const left = ix - iw * 0.5;
              const top = iy - ih * 0.5;
              const mode = String(it.reveal || "wipe").toLowerCase();

              ctx.save();
              ctx.globalAlpha *= e;
              if (mode === "wipe") {
                ctx.beginPath();
                ctx.rect(left, top, iw * e, ih + 40);
                ctx.clip();
              } else if (mode === "rise") {
                ctx.translate(0, (1 - e) * h * 0.08);
              }

              // Soft elevation drop shadow on the table
              ctx.fillStyle = "rgba(0,0,0,0.34)";
              ctx.beginPath();
              ctx.roundRect ? ctx.roundRect(left + 8, top + 12, iw, ih, 18) : ctx.rect(left + 8, top + 12, iw, ih);
              ctx.fill();

              const imgObj = it.assetKey ? assets[it.assetKey] : null;
              const _adj = (p.assetAdjust && it.assetKey && p.assetAdjust[it.assetKey]) ? p.assetAdjust[it.assetKey] : null;
              if (imgObj && imgObj.complete && imgObj.naturalWidth > 0) {
                const ar = imgObj.naturalWidth / imgObj.naturalHeight;
                let dw = iw, dh = iw / ar;
                if (dh > ih) { dh = ih; dw = ih * ar; }
                const _sc = (_adj && Number.isFinite(Number(_adj.scale))) ? Math.max(0.2, Math.min(3.0, Number(_adj.scale))) : 1;
                const _ox = (_adj && Number.isFinite(Number(_adj.ox))) ? (Number(_adj.ox) / 100) * iw : 0;
                const _oy = (_adj && Number.isFinite(Number(_adj.oy))) ? (Number(_adj.oy) / 100) * ih : 0;
                const _op = (_adj && Number.isFinite(Number(_adj.opacity))) ? Math.max(0, Math.min(1, Number(_adj.opacity))) : 1;
                dw *= _sc; dh *= _sc;
                ctx.save();
                ctx.globalAlpha *= _op;
                ctx.drawImage(imgObj, ix + _ox - dw * 0.5, iy + _oy - dh * 0.5, dw, dh);
                ctx.restore();
              } else {
                // Clean editorial card fallback when Gemini cutout/image isn't uploaded yet
                const cardGrad = ctx.createLinearGradient(left, top, left, top + ih);
                cardGrad.addColorStop(0, "rgba(30,41,59,0.94)");
                cardGrad.addColorStop(1, "rgba(15,23,42,0.94)");
                ctx.fillStyle = cardGrad;
                ctx.beginPath();
                ctx.roundRect ? ctx.roundRect(left, top, iw, ih, 18) : ctx.rect(left, top, iw, ih);
                ctx.fill();
                ctx.strokeStyle = acc; ctx.lineWidth = 2; ctx.stroke();
              }

              if (it.label) {
                ctx.fillStyle = "#ffffff";
                ctx.font = `800 ${Math.round(Math.min(w, h) * 0.044)}px system-ui,sans-serif`;
                ctx.textAlign = "center"; ctx.textBaseline = "top";
                ctx.fillText(String(it.label), ix, top + ih + 10, iw * 1.08);
              }
              if (it.caption) {
                ctx.fillStyle = "rgba(226,232,240,0.88)";
                ctx.font = `500 ${Math.round(Math.min(w, h) * 0.030)}px system-ui,sans-serif`;
                ctx.textAlign = "center"; ctx.textBaseline = "top";
                ctx.fillText(String(it.caption), ix, top + ih + 10 + Math.round(Math.min(w, h) * 0.052), iw * 1.12);
              }
              ctx.restore();
            });

            ctx.restore();

            if (p.title || p.subtitle) {
              ctx.save();
              ctx.globalAlpha *= Math.min(1, t / 0.35);
              ctx.textAlign = "center"; ctx.textBaseline = "top";
              if (p.title) {
                ctx.fillStyle = "#ffffff";
                ctx.font = `800 ${Math.round(Math.min(w, h) * 0.056)}px system-ui,sans-serif`;
                ctx.fillText(String(p.title), w * 0.5, h * 0.045, w * 0.88);
              }
              if (p.subtitle) {
                ctx.fillStyle = "rgba(226,232,240,0.88)";
                ctx.font = `600 ${Math.max(12, Math.round(Math.min(w, h) * 0.030))}px system-ui,sans-serif`;
                ctx.fillText(String(p.subtitle), w * 0.5, h * (p.title ? 0.115 : 0.05), w * 0.86);
              }
              ctx.restore();
            }
          },
          "3d_floating_card": (ctx, t, dur, w, h, p) => {
            const bg = p.backdropColor || "#0d1522", acc = p.accent || "#38bdf8";
            if (!p.transparentBg) {
              ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            }
            const enter = 1 - Math.pow(1 - Math.min(1, t / 0.42), 3);
            const bobY = Math.sin(t * 2.1) * (h * 0.014);
            const tilt = Math.sin(t * 1.3) * 0.025;
            const cw = Math.min(w * 0.72, 620), ch = Math.min(h * 0.42, 300);
            const cx = w * 0.5, cy = h * (p.transparentBg ? 0.72 : 0.5) + bobY;

            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(tilt);
            ctx.scale(0.86 + 0.14 * enter, 0.86 + 0.14 * enter);
            ctx.globalAlpha *= enter;

            // Shadow + glowing 3D depth card
            ctx.fillStyle = "rgba(0,0,0,0.42)";
            ctx.beginPath(); ctx.roundRect(-cw * 0.5 + 10, -ch * 0.5 + 14, cw, ch, 24); ctx.fill();
            const g = ctx.createLinearGradient(-cw * 0.5, -ch * 0.5, cw * 0.5, ch * 0.5);
            g.addColorStop(0, "rgba(30,41,59,0.96)");
            g.addColorStop(1, "rgba(15,23,42,0.96)");
            ctx.fillStyle = g;
            ctx.strokeStyle = acc; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.roundRect(-cw * 0.5, -ch * 0.5, cw, ch, 24); ctx.fill(); ctx.stroke();

            // Moving sheen highlight across card
            ctx.save();
            ctx.beginPath(); ctx.roundRect(-cw * 0.5, -ch * 0.5, cw, ch, 24); ctx.clip();
            const sx = -cw * 0.8 + ((t * 0.55) % 1.4) * cw * 1.4;
            const sg = ctx.createLinearGradient(sx, -ch * 0.5, sx + 90, ch * 0.5);
            sg.addColorStop(0, "rgba(255,255,255,0)");
            sg.addColorStop(0.5, "rgba(255,255,255,0.14)");
            sg.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = sg; ctx.fillRect(-cw * 0.5, -ch * 0.5, cw, ch);
            ctx.restore();

            const mainTxt = String(p.title || p.headline || p.heading || p.text || p.word || p.label || p.value || p.caption || p.content || p.hook || "").trim();
            const subTxt = String(p.subtitle || p.caption || "").trim();
            const rawItems = (Array.isArray(p.items) && p.items.length) ? p.items : (Array.isArray(p.labels) ? p.labels : []);
            const cardItems = rawItems.map((it) => (it && typeof it === "object")
              ? { label: String(it.label || it.title || it.text || it.name || "").trim(), enterAt: (it.enterAt ?? it.revealAt ?? it.wordAt ?? it.at ?? it.time) }
              : { label: String(it == null ? "" : it).trim(), enterAt: null }
            ).filter((it) => it.label);
            const _gStartF = Number(p._gfxStart) || 0;
            const _enterArrF = Array.isArray(p.enterTimes) ? p.enterTimes : null;

            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            if (cardItems.length) {
              const titleFs = Math.round(Math.min(w, h) * 0.062);
              ctx.fillStyle = acc;
              ctx.font = `900 ${titleFs}px system-ui,sans-serif`;
              ctx.fillText(mainTxt, 0, -ch * 0.30, cw * 0.86);

              const n = cardItems.length;
              const startY = -ch * 0.06;
              const availH = ch * 0.44;
              const rowStep = n > 1 ? Math.min(availH / (n - 1), ch * 0.22) : 0;
              const itemFs = Math.max(12, Math.round(Math.min(w, h) * (n >= 4 ? 0.036 : 0.044)));
              cardItems.forEach((it, i) => {
                let ent = it.enterAt != null && it.enterAt !== "" ? it.enterAt : (_enterArrF && _enterArrF[i] != null ? _enterArrF[i] : null);
                let entSec = (ent != null && Number.isFinite(Number(ent))) ? Number(ent) : (i * (Math.max(0.5, dur) * 0.55 / Math.max(1, n)));
                if (_gStartF > 0 && entSec >= _gStartF && entSec <= _gStartF + dur + 0.5) entSec -= _gStartF;
                const localP = Math.max(0, Math.min(1, (t - entSec) / 0.28));
                if (localP <= 0.001) return;
                const e = 1 - Math.pow(1 - localP, 3);
                const iy = startY + (n === 1 ? ch * 0.14 : i * rowStep) + (1 - e) * 10;
                ctx.save();
                ctx.globalAlpha *= e;
                ctx.fillStyle = "rgba(248,250,252,0.95)";
                ctx.font = `700 ${itemFs}px system-ui,sans-serif`;
                ctx.fillText(it.label, 0, iy, cw * 0.84);
                ctx.restore();
              });
            } else {
              ctx.fillStyle = acc;
              ctx.font = `900 ${Math.round(Math.min(w, h) * 0.082)}px system-ui,sans-serif`;
              ctx.fillText(mainTxt, 0, subTxt ? -ch * 0.09 : 0, cw * 0.86);
              if (subTxt) {
                ctx.fillStyle = "rgba(241,245,249,0.90)";
                ctx.font = `600 ${Math.round(Math.min(w, h) * 0.042)}px system-ui,sans-serif`;
                ctx.fillText(subTxt, 0, ch * 0.18, cw * 0.84);
              }
            }
            ctx.restore();
          },
          "3d_card_flip": (ctx, t, dur, w, h, p) => {
            const bg = p.backdropColor || "#111827", acc = p.accent || "#10b981";
            ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            const flipT = Math.max(0, Math.min(1, (t - dur * 0.35) / 0.55));
            const cosA = Math.cos(flipT * Math.PI);
            const isBack = cosA < 0;
            const cw = Math.min(w * 0.72, 520), ch = Math.min(h * 0.44, 300);
            ctx.save();
            ctx.translate(w * 0.5, h * 0.5);
            ctx.scale(Math.max(0.06, Math.abs(cosA)), 1);
            ctx.fillStyle = isBack ? acc : "#f8fafc";
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(-cw * 0.5, -ch * 0.5, cw, ch, 20); else ctx.rect(-cw * 0.5, -ch * 0.5, cw, ch);
            ctx.fill();
            ctx.fillStyle = isBack ? "#ffffff" : "#111827";
            ctx.font = `800 ${Math.round(Math.min(w, h) * 0.055)}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            const _flA = Array.isArray(p.labels) ? p.labels : [];
            const _fTxt = isBack ? (p.backTitle || p.subtitle || _flA[1] || "FACT") : (p.frontTitle || p.title || _flA[0] || "MYTH");
            ctx.fillText(String(_fTxt), 0, 0, cw * 0.85);
            ctx.restore();
          },
          "3d_sphere_globe": (ctx, t, dur, w, h, p) => {
            const bg = p.backdropColor || "#0b1220", acc = p.accent || "#38bdf8";
            ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
            const r = Math.min(w, h) * 0.24, cx = w * 0.5, cy = h * 0.5;
            const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
            g.addColorStop(0, acc); g.addColorStop(1, "#0f172a");
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 2;
            const rot = t * 1.4;
            for (let i = 0; i < 4; i++) {
              const rx = Math.abs(Math.cos(rot + i * Math.PI / 4)) * r;
              ctx.beginPath(); ctx.ellipse(cx, cy, Math.max(4, rx), r, 0, 0, Math.PI * 2); ctx.stroke();
            }
            ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.42, r * 0.32, -0.25, 0, Math.PI * 2); ctx.stroke();
            if (p.title) { ctx.fillStyle = "#fff"; ctx.font = `700 ${Math.round(Math.min(w, h) * 0.048)}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.fillText(p.title, cx, cy + r * 1.35, w * 0.82); }
            if (p.subtitle) { ctx.fillStyle = "rgba(226,232,240,0.86)"; ctx.font = `600 ${Math.round(Math.min(w, h) * 0.032)}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.fillText(String(p.subtitle), cx, cy + r * 1.35 + Math.round(Math.min(w, h) * 0.052), w * 0.82); }
          },
        };
        // Aliases so every built-in 2D/3D technique ID renders cleanly instead of falling blank
        ["source_evidence_card", "corner_status_tag", "callout_pin_card", "map_route_overlay", "torn_paper_reveal", "card_shatter_frame"].forEach((id) => {
          TECHNIQUES[id] = (ctx, t, dur, w, h, p) => TECHNIQUES.hero_brush_word(ctx, t, dur, w, h, Object.assign({ accent: "#1b4d5c" }, p));
        });
        TECHNIQUES["2d_bar_chart"] = (ctx, t, dur, w, h, p) => TECHNIQUES["3d_pillar_chart"](ctx, t, dur, w, h, p);
        ["3d_cube_showcase", "3d_parallax_scene", "3d_scene"].forEach((id) => {
          TECHNIQUES[id] = (ctx, t, dur, w, h, p) => TECHNIQUES["camera_table_pan"](ctx, t, dur, w, h, p);
        });
        ["3d_ring_orbit", "3d_map_flyover"].forEach((id) => {
          TECHNIQUES[id] = (ctx, t, dur, w, h, p) => TECHNIQUES["3d_sphere_globe"](ctx, t, dur, w, h, p);
        });

        // Wrap DynamicEngine.renderAt to dispatch item.technique cleanly if customCanvasJs is empty
        if (window.DynamicEngine && window.DynamicEngine.state) {
          window.DynamicEngine.techniques = TECHNIQUES;
          const _origRenderAt = window.DynamicEngine.renderAt;
          window.DynamicEngine.renderAt = function (ctx, vx, vy, vw, vh, globalT, bucketFilter) {
            const list = window.DynamicEngine.state.gfxList || [];
            list.forEach((it) => {
              if (it) {
                it.params = (it.params && typeof it.params === "object") ? it.params : {};
                if (!it.params.title && it.title) it.params.title = it.title;
                if (!it.params.headline && it.headline) it.params.headline = it.headline;
                if (!it.params.text && it.text) it.params.text = it.text;
                if (!it.params.label && it.label) it.params.label = it.label;
                if (!it.params.subtitle && it.subtitle) it.params.subtitle = it.subtitle;
                if (!it.params.caption && it.caption) it.params.caption = it.caption;
                ["labels", "values", "items", "milestones", "unit", "enterTimes", "yPct", "transparentBg", "accent", "secondaryColor", "textColor", "backdropColor"].forEach((k) => {
                  if (it.params[k] === undefined && it[k] !== undefined) it.params[k] = it[k];
                });
                if (it.technique && (!it.customCanvasJs || !it.customCanvasJs.trim()) && TECHNIQUES[it.technique]) {
                  const _tr = String(it.transition || "fade").toLowerCase();
                  it.customCanvasJs = `const fn = window.DynamicEngine && window.DynamicEngine.techniques && window.DynamicEngine.techniques[${JSON.stringify(it.technique)}]; if (fn) { const _tr = ${JSON.stringify(_tr)}; const _inD = (_tr === "none" || _tr === "cut") ? 0 : Math.min(0.14, Math.max(0.06, dur * 0.08)); const _outD = (_tr === "none" || _tr === "cut") ? 0 : Math.min(0.18, Math.max(0.08, dur * 0.10)); let _a = 1; if (_inD > 0 && t < _inD) _a = 1 - Math.pow(1 - Math.max(0, t / _inD), 3); else if (_outD > 0 && t > dur - _outD) _a = Math.max(0, (dur - t) / _outD); if (_a < 0.999) { ctx.save(); ctx.globalAlpha *= _a; fn(ctx, t, dur, w, h, params); ctx.restore(); } else { fn(ctx, t, dur, w, h, params); } }`;
                }
              }
            });
            return _origRenderAt.call(this, ctx, vx, vy, vw, vh, globalT, bucketFilter);
          };
        }
      })();
    