
      (function () {
        const DYN_STORE_KEY = "executor_dyn_v2_state";
        const dyn = {
          gfxList: [],
          overrides: {},
          assetMap: {},
          partsQueue: [],
          compiled: new Map(),
        };

        function loadDynState() {
          try {
            const raw = localStorage.getItem(DYN_STORE_KEY);
            if (!raw) return;
            const d = JSON.parse(raw);
            if (Array.isArray(d.gfxList)) dyn.gfxList = d.gfxList;
            if (d.overrides && typeof d.overrides === "object") dyn.overrides = d.overrides;
            if (Array.isArray(d.partsQueue)) dyn.partsQueue = d.partsQueue;
          } catch (e) { console.warn("DynamicEngine load:", e); }
        }
        function saveDynState() {
          try {
            localStorage.setItem(DYN_STORE_KEY, JSON.stringify({
              gfxList: dyn.gfxList,
              overrides: dyn.overrides,
              partsQueue: dyn.partsQueue,
            }));
          } catch (e) {
            console.warn("DynamicEngine save:", e);
            if (typeof showToast === "function") showToast("GFX storage limit full — please export/save project.");
          }
        }

        function updateFabVisibility() {
          const btn = document.getElementById("openDynamicParamsBtn");
          if (btn) btn.style.display = dyn.gfxList.length ? "flex" : "none";
        }

        function getLayerBucket(item) {
          const lyr = String(item.layer || "").toLowerCase();
          if (lyr === "bg" || Number(item.zIndex) === 0) return "bg";
          if (lyr === "text" || Number(item.zIndex) >= 2) return "text";
          return "anim";
        }

        function isFullFrameItem(item) {
          if (!item) return false;
          if (item.isFullScreen === true || item.fullscreen === true) return true;
          if (String(item.layout || "").toLowerCase() === "fullscreen") return true;
          if (String(item.layer || "").toLowerCase() === "bg" || Number(item.zIndex) === 0) return true;
          return false;
        }


        // ═══════════════════════════════════════════════════════════════
        // MGKit — Composable Motion Graphics Primitives (Zero-Lag, Token-Light)
        // Supports pure JSON `layers[]` mode AND short `customCanvasJs` calls
        // Automatically honors all 5 individual color pickers
        // ═══════════════════════════════════════════════════════════════
        const MGKit = (function () {
          const clamp01 = (v) => (v < 0 ? 0 : (v > 1 ? 1 : v));
          const ease = {
            linear: (x) => clamp01(x),
            outCubic: (x) => { x = clamp01(x); return 1 - Math.pow(1 - x, 3); },
            outQuart: (x) => { x = clamp01(x); return 1 - Math.pow(1 - x, 4); },
            inOutCubic: (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; },
            outBack: (x) => { x = clamp01(x); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); },
            spring: (x) => { x = clamp01(x); return x === 0 || x === 1 ? x : Math.pow(2, -9 * x) * Math.sin((x * 9 - 0.75) * ((2 * Math.PI) / 3)) + 1; },
          };

          function beat(t, delay, dur, mode) {
            const p = clamp01((Number(t || 0) - Number(delay || 0)) / Math.max(0.05, Number(dur || 0.5)));
            const fn = ease[mode || "outCubic"] || ease.outCubic;
            return fn(p);
          }

          function hexToRgb(hex) {
            const m = String(hex || "").trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
            if (!m) return [45, 212, 191];
            let h = m[1];
            if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
          }
          function rgba(hex, a) {
            const c = hexToRgb(hex);
            return `rgba(${c[0]},${c[1]},${c[2]},${clamp01(a).toFixed(3)})`;
          }

          // ===============================================================
          // Algorithmic HSL Color Family Engine (Unlimited, Zero Random!)
          // ===============================================================
          const HARMONY_RULES = ["Monochromatic", "Analogous", "Complementary", "Split-Comp", "Triadic"];
          const ALL_APP_FONTS = [
            "Anton", "Archivo Black", "Bangers", "Bebas Neue", "Black Ops One",
            "Caveat", "Cinzel", "Cormorant Garamond", "DM Sans", "DM Serif Display",
            "Inter", "JetBrains Mono", "Lora", "Manrope", "Montserrat",
            "Oswald", "Outfit", "Pacifico", "Permanent Marker", "Playfair Display",
            "Plus Jakarta Sans", "Poppins", "Righteous", "Roboto Condensed", "Rubik",
            "Russo One", "Sora", "Space Grotesk", "Space Mono", "Syne", "Teko"
          ];
          const FONT_FAMILIES = [
            { id: "editorial", name: "Editorial", display: "Montserrat", body: "Inter" },
            { id: "cinema", name: "Cinema", display: "Bebas Neue", body: "Montserrat" },
            { id: "luxury", name: "Luxury", display: "Playfair Display", body: "DM Sans" },
            { id: "impact", name: "Impact Doc", display: "Anton", body: "Manrope" },
            { id: "bold", name: "Bold Title", display: "Archivo Black", body: "Plus Jakarta Sans" },
            { id: "modern", name: "Modern Pop", display: "Syne", body: "Poppins" },
            { id: "tech", name: "Tech Clean", display: "Space Grotesk", body: "Inter" },
            { id: "poster", name: "Poster", display: "Oswald", body: "Roboto Condensed" },
            { id: "classic", name: "Serif Classic", display: "Cinzel", body: "Lora" },
            { id: "mono", name: "Tech Mono", display: "JetBrains Mono", body: "Space Mono" },
            { id: "script", name: "Script Accent", display: "Caveat", body: "Outfit" },
            { id: "gaming", name: "Energetic", display: "Russo One", body: "Rubik" },
          ];
          function _hslToHex(h, s, l) {
            h = ((Number(h) % 360) + 360) % 360;
            s = Math.max(0, Math.min(100, Number(s))) / 100;
            l = Math.max(0, Math.min(100, Number(l))) / 100;
            const a = s * Math.min(l, 1 - l);
            const f = (n) => {
              const k = (n + h / 30) % 12;
              const col = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
              return Math.round(255 * col).toString(16).padStart(2, "0");
            };
            return `#${f(0)}${f(8)}${f(4)}`;
          }
          function generateColorFamily(baseHue, ruleName, mode) {
            const h = ((Number(baseHue) % 360) + 360) % 360;
            const rule = String(ruleName || "Monochromatic");
            const isLight = mode === "light";
            let accentH = h;
            let labelH = h;
            if (rule === "Analogous") { accentH = h + 28; labelH = h - 28; }
            else if (rule === "Complementary") { accentH = h + 180; labelH = h; }
            else if (rule === "Split-Comp") { accentH = h + 150; labelH = h + 210; }
            else if (rule === "Triadic") { accentH = h + 120; labelH = h + 240; }

            if (isLight) {
              return {
                hue: h, rule, mode: "light",
                bgColor: _hslToHex(h, 28, 96),
                cardBg: _hslToHex(h, 22, 100),
                animColor: _hslToHex(accentH, 72, 38),
                highlightColor: _hslToHex(accentH, 72, 38),
                secondaryAccent: _hslToHex(labelH, 76, 42),
                titleColor: _hslToHex(h, 30, 12),
                subtitleColor: _hslToHex(h, 18, 30),
                labelColor: _hslToHex(labelH, 78, 32),
                textColor: _hslToHex(h, 30, 12),
              };
            }
            return {
              hue: h, rule, mode: "dark",
              bgColor: _hslToHex(h, 48, 7),
              cardBg: _hslToHex(h, 42, 12),
              animColor: _hslToHex(accentH, 78, 58),
              highlightColor: _hslToHex(accentH, 78, 58),
              secondaryAccent: _hslToHex(labelH, 84, 66),
              titleColor: _hslToHex(h, 18, 97),
              subtitleColor: _hslToHex(h, 16, 80),
              labelColor: _hslToHex(labelH, 82, 66),
              textColor: _hslToHex(h, 18, 97),
            };
          }

          function colors(p) {
            p = p || {};
            const anim = String(p.animColor || p.accent || p.accentColor || p.primary || "#2dd4bf");
            return {
              bg: String(p.bgColor || p.bg || "#07181a"),
              anim,
              accent: anim,
              title: String(p.titleColor || p.textColor || "#f8fafc"),
              sub: String(p.subtitleColor || p.textColor || "#cbd5e1"),
              label: String(p.labelColor || anim || "#5eead4"),
            };
          }

          function rr(ctx, x, y, w, h, r) {
            const rad = Math.max(0, Math.min(r || 0, w * 0.5, h * 0.5));
            ctx.beginPath();
            ctx.moveTo(x + rad, y);
            ctx.lineTo(x + w - rad, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
            ctx.lineTo(x + w, y + h - rad);
            ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
            ctx.lineTo(x + rad, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
            ctx.lineTo(x, y + rad);
            ctx.quadraticCurveTo(x, y, x + rad, y);
            ctx.closePath();
          }

          function hash(n) {
            const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
            return s - Math.floor(s);
          }

          function bg(ctx, w, h, t, opts, pal) {
            opts = opts || {};
            const c = pal || colors(opts);
            const mode = String(opts.style || opts.mode || "aurora").toLowerCase();
            const bgCol = opts.color || c.bg;
            const acc = opts.accent || c.anim;
            const alpha = opts.opacity != null ? clamp01(opts.opacity) : 1;

            ctx.save();
            ctx.globalAlpha *= alpha;
            if (mode !== "particles") {
              ctx.fillStyle = bgCol;
              ctx.fillRect(0, 0, w, h);
            }
            if (mode === "aurora" || mode === "mesh") {
              const bx1 = w * (0.28 + 0.14 * Math.sin(t * 0.55));
              const by1 = h * (0.25 + 0.12 * Math.cos(t * 0.42));
              const g1 = ctx.createRadialGradient(bx1, by1, 0, bx1, by1, Math.max(w, h) * 0.65);
              g1.addColorStop(0, rgba(acc, 0.28));
              g1.addColorStop(1, rgba(acc, 0));
              ctx.fillStyle = g1;
              ctx.fillRect(0, 0, w, h);

              const bx2 = w * (0.76 + 0.12 * Math.cos(t * 0.48));
              const by2 = h * (0.78 + 0.10 * Math.sin(t * 0.52));
              const g2 = ctx.createRadialGradient(bx2, by2, 0, bx2, by2, Math.max(w, h) * 0.55);
              g2.addColorStop(0, rgba(opts.color2 || acc, 0.18));
              g2.addColorStop(1, rgba(opts.color2 || acc, 0));
              ctx.fillStyle = g2;
              ctx.fillRect(0, 0, w, h);
            } else if (mode === "spotlight") {
              const sx = w * (0.5 + 0.08 * Math.sin(t * 0.6));
              const g = ctx.createRadialGradient(sx, 0, 0, sx, h * 0.45, Math.max(w, h) * 0.8);
              g.addColorStop(0, rgba(acc, 0.30));
              g.addColorStop(1, rgba(acc, 0));
              ctx.fillStyle = g;
              ctx.fillRect(0, 0, w, h);
            }
            if (mode === "grid" || opts.grid) {
              const step = Math.max(18, Math.round(Math.min(w, h) * 0.075));
              const ox = (t * 8) % step;
              ctx.fillStyle = rgba(acc, 0.14);
              for (let gx = ox; gx < w; gx += step) {
                for (let gy = step * 0.5; gy < h; gy += step) {
                  ctx.beginPath();
                  ctx.arc(gx, gy, Math.max(0.8, step * 0.045), 0, Math.PI * 2);
                  ctx.fill();
                }
              }
            }
            if (mode === "particles" || opts.particles !== false) {
              const cnt = Math.min(28, Number(opts.count) || 16);
              for (let i = 0; i < cnt; i++) {
                const px = ((hash(i + 1.3) + t * (0.012 + hash(i + 7.1) * 0.018)) % 1) * w;
                const py = ((hash(i + 3.7) - t * (0.010 + hash(i + 9.2) * 0.014)) % 1 + 1) % 1 * h;
                const pr = Math.max(1, (0.004 + hash(i + 5.5) * 0.008) * Math.min(w, h));
                const pa = 0.08 + 0.16 * (0.5 + 0.5 * Math.sin(t * 1.4 + i));
                ctx.fillStyle = rgba(acc, pa);
                ctx.beginPath();
                ctx.arc(px, py, pr, 0, Math.PI * 2);
                ctx.fill();
              }
            }
            ctx.restore();
          }

          function glass(ctx, x, y, cw, ch, t, opts, pal) {
            opts = opts || {};
            const c = pal || colors(opts);
            const p = opts.progress != null ? clamp01(opts.progress) : 1;
            const active = Boolean(opts.active);
            const rad = opts.radius != null ? opts.radius : Math.min(cw, ch) * 0.10;
            const pulse = active ? (0.5 + 0.5 * Math.sin(t * 3.8)) : 0;
            const acc = opts.accent || c.anim;
            const lw = Math.max(1.2, Math.min(cw, ch) * (active ? 0.022 : 0.011));
            const dy = (1 - ease.outCubic(p)) * Math.min(24, ch * 0.18);
            const sc = 0.94 + 0.06 * ease.outBack(p);

            ctx.save();
            ctx.globalAlpha *= clamp01(p * 1.2);
            ctx.translate(x + cw * 0.5, y + ch * 0.5 + dy);
            ctx.scale(sc, sc);
            ctx.translate(-cw * 0.5, -ch * 0.5);

            // Soft drop shadow
            ctx.shadowColor = active ? rgba(acc, 0.35 + pulse * 0.2) : "rgba(0,0,0,0.48)";
            ctx.shadowBlur = active ? Math.max(12, Math.min(cw, ch) * 0.22) : Math.max(8, Math.min(cw, ch) * 0.16);
            ctx.shadowOffsetY = Math.max(3, ch * 0.055);
            rr(ctx, 0, 0, cw, ch, rad);
            ctx.fillStyle = opts.fill || "rgba(255,255,255,0.065)";
            ctx.fill();
            ctx.shadowColor = "transparent";
            ctx.shadowBlur = 0;
            ctx.shadowOffsetY = 0;

            // Glossy inner gradient + animated sheen sweep
            ctx.save();
            rr(ctx, 0, 0, cw, ch, rad);
            ctx.clip();
            const ig = ctx.createLinearGradient(0, 0, 0, ch);
            ig.addColorStop(0, "rgba(255,255,255,0.14)");
            ig.addColorStop(0.45, "rgba(255,255,255,0.02)");
            ig.addColorStop(1, "rgba(0,0,0,0.18)");
            ctx.fillStyle = ig;
            ctx.fillRect(0, 0, cw, ch);
            if (opts.sheen !== false) {
              const sw = cw * 0.32;
              const sx = -sw + ((t * 0.35 + (opts.sheenOffset || 0)) % 1.9) * (cw + sw);
              const sg = ctx.createLinearGradient(sx, 0, sx + sw, ch * 0.35);
              sg.addColorStop(0, "rgba(255,255,255,0)");
              sg.addColorStop(0.5, "rgba(255,255,255,0.11)");
              sg.addColorStop(1, "rgba(255,255,255,0)");
              ctx.fillStyle = sg;
              ctx.fillRect(sx, 0, sw, ch);
            }
            ctx.restore();

            // Crisp border
            rr(ctx, 0, 0, cw, ch, rad);
            ctx.lineWidth = lw;
            ctx.strokeStyle = active ? rgba(acc, 0.85 + 0.15 * pulse) : rgba(acc, 0.30);
            ctx.stroke();
            ctx.restore();
          }

          const SAFE_SANS = '"Montserrat", "Inter", "Roboto", "Helvetica Neue", Arial, sans-serif';
          function drawTextLine(ctx, txt, x, y, maxW, fontPx, weight, color, align) {
            ctx.save();
            ctx.font = `${weight || 700} ${Math.max(11, Math.round(fontPx))}px ${SAFE_SANS}`;
            ctx.fillStyle = color;
            ctx.textAlign = align || "center";
            ctx.textBaseline = "middle";
            if (window.__execTransparentSceneText) {
              ctx.shadowColor = "rgba(0,0,0,0.68)";
              ctx.shadowBlur = Math.max(4, fontPx * 0.22);
              ctx.shadowOffsetY = 1.5;
            }
            const _sTxt = String(txt || "");
            const _fsPx = Math.max(11, Math.round(fontPx));
            const _isAllCaps = _fsPx >= 20 && /[A-Z]/.test(_sTxt) && _sTxt === _sTxt.toUpperCase();
            const _optY = _isAllCaps ? (y + _fsPx * 0.045) : y;
            ctx.fillText(_sTxt, x, _optY, maxW);
            ctx.restore();
          }

          // Word-by-word staggered reveal with fixed full-line width so centered text never jumps sideways
          function drawTextWords(ctx, txt, x, y, maxW, fontPx, weight, color, align, p, opts) {
            const _sTxt = String(txt || "").trim();
            if (!_sTxt) return;
            const _words = _sTxt.split(/\s+/).filter(Boolean);
            const _prog = clamp01(p == null ? 1 : p);
            if (_words.length <= 1 || _prog >= 0.999) {
              drawTextLine(ctx, _sTxt, x, y, maxW, fontPx, weight, color, align);
              return;
            }
            if (_prog <= 0.001) return;
            const _fsPx = Math.max(11, Math.round(fontPx));
            const _isAllCaps = _fsPx >= 20 && /[A-Z]/.test(_sTxt) && _sTxt === _sTxt.toUpperCase();
            const _optY = _isAllCaps ? (y + _fsPx * 0.045) : y;
            const _lift = (opts && opts.wordLift != null) ? Number(opts.wordLift) : Math.max(6, _fsPx * 0.28);
            ctx.save();
            ctx.font = `${weight || 700} ${_fsPx}px ${SAFE_SANS}`;
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            const _spaceW = ctx.measureText(" ").width;
            const _widths = _words.map((wd) => ctx.measureText(wd).width);
            const _totalW = _widths.reduce((a, b) => a + b, 0) + _spaceW * Math.max(0, _words.length - 1);
            const _scale = (maxW > 0 && _totalW > maxW) ? (maxW / _totalW) : 1;
            const _scaledTotal = _totalW * _scale;
            const _al = align || "center";
            let _startX = x - _scaledTotal * 0.5;
            if (_al === "left") _startX = x;
            else if (_al === "right") _startX = x - _scaledTotal;
            if (window.__execTransparentSceneText) {
              ctx.shadowColor = "rgba(0,0,0,0.68)";
              ctx.shadowBlur = Math.max(4, fontPx * 0.22);
              ctx.shadowOffsetY = 1.5;
            }
            ctx.fillStyle = color;
            const _n = _words.length;
            const _span = Math.min(0.62, Math.max(0.28, 1.4 / _n));
            const _step = _n > 1 ? ((1 - _span) / (_n - 1)) : 0;
            let _cursorX = _startX;
            for (let i = 0; i < _n; i++) {
              const _wStart = i * _step;
              const _wp = ease.outCubic(clamp01((_prog - _wStart) / _span));
              const _ww = _widths[i] * _scale;
              if (_wp > 0.005) {
                ctx.save();
                ctx.globalAlpha *= _wp;
                const _dy = (1 - _wp) * _lift;
                if (_scale < 0.999) {
                  ctx.translate(_cursorX, _optY + _dy);
                  ctx.scale(_scale, 1);
                  ctx.fillText(_words[i], 0, 0);
                } else {
                  ctx.fillText(_words[i], _cursorX, _optY + _dy);
                }
                ctx.restore();
              }
              _cursorX += _ww + _spaceW * _scale;
            }
            ctx.restore();
          }

          const viz = {
            counter(ctx, x, y, w, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const rawText = opts.text != null ? String(opts.text).trim() : "";
              const from = Number(opts.from || 0);
              const m = rawText ? rawText.match(/^([^\d+-]*)([+-]?\d+(?:\.\d+)?)(.*)$/) : null;
              let to = 100;
              if (opts.to != null && Number.isFinite(Number(opts.to))) to = Number(opts.to);
              else if (opts.value != null && Number.isFinite(Number(opts.value))) to = Number(opts.value);
              else if (m) to = parseFloat(m[2]);
              // Single-pass extraction prevents doubling non-digit text like "MCG/DAY400MCG/DAY"
              const autoPrefix = (!opts.prefix && m) ? m[1] : "";
              const autoSuffix = (!opts.suffix)
                ? (m ? m[3] : (rawText ? (" " + rawText) : ""))
                : "";
              const dec = Number(opts.decimals || 0);
              const val = (from + (to - from) * ease.outQuart(p)).toFixed(dec);
              const pref = opts.prefix != null ? String(opts.prefix) : autoPrefix;
              const suff = opts.suffix != null ? String(opts.suffix) : autoSuffix;
              const txt = `${pref}${val}${suff}`.trim();
              const fs = opts.size || Math.max(24, w * 0.34);
              drawTextLine(ctx, txt, x, y, w * 0.92, fs, 800, opts.color || c.label, opts.align || "center");
            },
            ring(ctx, cx, cy, r, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const val = clamp01(opts.value != null ? opts.value : 0.75) * ease.outQuart(p);
              const lw = Math.max(3, r * 0.16);
              const startA = -Math.PI * 0.5;
              const endA = startA + Math.PI * 2 * val;
              ctx.save();
              ctx.lineCap = "round";
              ctx.lineWidth = lw;
              ctx.strokeStyle = "rgba(255,255,255,0.12)";
              ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
              ctx.strokeStyle = opts.color || c.anim;
              ctx.shadowColor = rgba(opts.color || c.anim, 0.55);
              ctx.shadowBlur = lw * 1.8;
              ctx.beginPath(); ctx.arc(cx, cy, r, startA, endA); ctx.stroke();
              ctx.restore();
              if (opts.text != null) {
                drawTextLine(ctx, opts.text, cx, cy, r * 1.6, opts.size || r * 0.44, 800, opts.textColor || c.title, "center");
              }
            },
            bars(ctx, x, y, bw, bh, t, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const rawItems = Array.isArray(opts.items) ? opts.items
                : (Array.isArray(opts.data) ? opts.data
                : (Array.isArray(opts.values) ? opts.values
                : (Array.isArray(opts.bars) ? opts.bars
                : (Array.isArray(opts.series) ? opts.series : []))));
              let items = rawItems.length ? rawItems.map((it, idx) => (it && typeof it === "object") ? it : { label: "B" + (idx + 1), value: Number(it) || 0, valText: String(it) }) : [];
              if (!items.length && typeof opts.text === "string" && opts.text.trim()) {
                items = opts.text.split(/[|;\n]+/).map((seg, idx) => {
                  const parts = seg.split(":").map((s) => s.trim()).filter(Boolean);
                  if (!parts.length) return null;
                  if (parts.length >= 3) {
                    const num = parseFloat(parts[parts.length - 1].replace(/[^\d.-]/g, "")) || 50;
                    return { label: parts[0], valText: parts[1], value: num };
                  }
                  if (parts.length === 2) {
                    const num2 = parseFloat(parts[1].replace(/[^\d.-]/g, ""));
                    return Number.isFinite(num2) ? { label: parts[0], valText: parts[1], value: num2 } : { label: parts[0], valText: parts[1], value: Math.max(20, 90 - idx * 20) };
                  }
                  return { label: parts[0], valText: "", value: Math.max(20, 90 - idx * 20) };
                }).filter(Boolean);
              }
              if (!items.length) return;
              const maxV = Math.max(1, ...items.map((it) => Number(it.value || it.v || 0)));
              const gap = bw * 0.06;
              const colW = (bw - gap * (items.length - 1)) / items.length;
              items.forEach((it, idx) => {
                const bp = beat(t, (opts.delay || 0) + idx * 0.12, 0.65, "outBack");
                const frac = clamp01(Number(it.value || it.v || 0) / maxV) * bp;
                const hBar = Math.max(2, bh * 0.78 * frac);
                const bx = x + idx * (colW + gap);
                const by = y + bh * 0.82 - hBar;
                ctx.save();
                const gg = ctx.createLinearGradient(0, by, 0, by + hBar);
                gg.addColorStop(0, it.color || c.anim);
                gg.addColorStop(1, rgba(it.color || c.anim, 0.35));
                rr(ctx, bx, by, colW, hBar, Math.min(colW * 0.3, 8));
                ctx.fillStyle = gg;
                ctx.fill();
                ctx.restore();
                if (it.label) drawTextLine(ctx, it.label, bx + colW * 0.5, y + bh * 0.93, colW * 1.1, Math.max(8, bh * 0.08), 600, c.label, "center");
                if (it.valText != null) drawTextLine(ctx, it.valText, bx + colW * 0.5, by - bh * 0.08, colW * 1.2, Math.max(9, bh * 0.085), 700, c.title, "center");
              });
            },
            timeline(ctx, x, y, tw, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const _parsePipeSteps = (str) => {
                if (typeof str !== "string" || !str.trim()) return [];
                return str.split(/[|;\n]+/).map((seg) => seg.trim()).filter(Boolean).map((seg) => {
                  const parts = seg.split(":").map((s) => s.trim()).filter(Boolean);
                  let pct = null;
                  if (parts.length >= 2 && /^\d+(?:\.\d+)?%?$/.test(parts[parts.length - 1])) {
                    pct = parseFloat(parts.pop());
                  }
                  return {
                    label: parts[0] || "",
                    value: parts.length >= 2 ? parts.slice(1).join(" · ") : "",
                    pct,
                  };
                }).filter((s) => s.label);
              };
              const _rawArr = Array.isArray(opts.steps) ? opts.steps
                : (Array.isArray(opts.items) ? opts.items
                : (Array.isArray(opts.nodes) ? opts.nodes
                : (Array.isArray(opts.points) ? opts.points
                : (Array.isArray(opts.milestones) ? opts.milestones
                : (Array.isArray(opts.stages) ? opts.stages
                : (Array.isArray(opts.labels) ? opts.labels
                : (Array.isArray(opts._pItems) ? opts._pItems : [])))))));
              let steps = _rawArr.length
                ? _rawArr.map((st, idx) => (st && typeof st === "object")
                    ? {
                        label: String(st.label || st.title || st.name || st.text || st.year || ("Step " + (idx + 1))),
                        value: st.value != null ? String(st.value) : "",
                        note: st.note != null ? String(st.note) : "",
                        enterAt: (st.enterAt != null && Number.isFinite(Number(st.enterAt))) ? Number(st.enterAt) : null,
                        color: st.color || "",
                      }
                    : { label: String(st), value: "", note: "", enterAt: null, color: "" })
                : [];
              if (!steps.length) {
                const _pipeSrc = [opts.items, opts.steps, opts.text, opts.labels].find((v) => typeof v === "string" && v.trim());
                if (_pipeSrc) steps = _parsePipeSteps(_pipeSrc);
              }
              if (!steps.length) steps = [{ label: "Step 1", value: "" }, { label: "Step 2", value: "" }, { label: "Step 3", value: "" }];
              // Merge enterAt / color / value hints from scene params.items when indices match
              if (Array.isArray(opts._pItems) && opts._pItems.length === steps.length) {
                steps = steps.map((st, i) => {
                  const pi = opts._pItems[i];
                  if (!pi || typeof pi !== "object") return st;
                  return Object.assign({}, st, {
                    value: st.value || (pi.value != null ? String(pi.value) : ""),
                    note: st.note || (pi.note != null ? String(pi.note) : ""),
                    enterAt: st.enterAt != null ? st.enterAt : ((pi.enterAt != null && Number.isFinite(Number(pi.enterAt))) ? Number(pi.enterAt) : null),
                    color: st.color || pi.color || "",
                  });
                });
              }
              const _tLive = (opts._t != null && Number.isFinite(Number(opts._t))) ? Number(opts._t) : 0;
              const _durLive = (opts._dur != null && Number.isFinite(Number(opts._dur)) && Number(opts._dur) > 0) ? Number(opts._dur) : 1;
              const _hasEnterAt = steps.some((st) => st.enterAt != null);
              let prog = ease.outCubic(clamp01(p));
              if (_hasEnterAt) {
                const _lastAt = Math.max(0.5, ...steps.map((st, i) => st.enterAt != null ? st.enterAt : (i * _durLive * 0.25)));
                const _staggerSpan = Math.min(_durLive, _lastAt + 0.8);
                prog = ease.outCubic(clamp01(_tLive / Math.max(0.4, _staggerSpan)));
              }
              ctx.save();
              ctx.lineWidth = Math.max(2, tw * 0.008);
              ctx.strokeStyle = "rgba(255,255,255,0.16)";
              ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + tw, y); ctx.stroke();
              ctx.strokeStyle = c.anim;
              ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + tw * prog, y); ctx.stroke();
              // Subtle live traveling shimmer pulse along completed track so long scenes never look locked
              if (prog > 0.15) {
                const _phase = (_tLive * 0.35) % 1;
                const _px = x + tw * prog * _phase;
                const _pw = Math.max(28, tw * 0.12);
                const _grad = ctx.createLinearGradient(_px - _pw, y, _px + _pw, y);
                _grad.addColorStop(0, "rgba(255,255,255,0)");
                _grad.addColorStop(0.5, rgba(c.title || "#ffffff", 0.72));
                _grad.addColorStop(1, "rgba(255,255,255,0)");
                ctx.save();
                ctx.strokeStyle = _grad;
                ctx.lineWidth = Math.max(3, tw * 0.011);
                ctx.beginPath();
                ctx.moveTo(Math.max(x, _px - _pw), y);
                ctx.lineTo(Math.min(x + tw * prog, _px + _pw), y);
                ctx.stroke();
                ctx.restore();
              }
              const r = Math.max(5, tw * 0.018);
              steps.forEach((st, i) => {
                const frac = steps.length === 1 ? 0.5 : i / (steps.length - 1);
                const sx = x + tw * frac;
                const _nodeP = (_hasEnterAt && st.enterAt != null)
                  ? ease.outCubic(clamp01((_tLive - st.enterAt) / 0.55))
                  : clamp01((prog - frac * 0.85) / 0.25);
                const lit = _nodeP > 0.05;
                const _nodeCol = st.color || c.anim;
                if (lit) {
                  const _halo = 1.4 + 0.35 * Math.sin(_tLive * 3.0 + i * 1.4);
                  ctx.save();
                  ctx.fillStyle = rgba(_nodeCol, 0.22 * _nodeP);
                  ctx.beginPath(); ctx.arc(sx, y, r * _halo, 0, Math.PI * 2); ctx.fill();
                  ctx.restore();
                }
                ctx.fillStyle = lit ? _nodeCol : "rgba(255,255,255,0.22)";
                ctx.beginPath(); ctx.arc(sx, y, lit ? r * (0.95 + 0.22 * _nodeP) : r * 0.82, 0, Math.PI * 2); ctx.fill();
                const _lblW = tw / Math.max(1, steps.length);
                const _lblAlign = (steps.length > 1 && i === 0) ? "left" : ((steps.length > 1 && i === steps.length - 1) ? "right" : "center");
                const _lblX = Math.max(x, Math.min(x + tw, sx));
                const _fsMain = Math.max(10, tw * 0.025);
                const _fsSub = Math.max(9, tw * 0.022);
                const _lblAlpha = lit ? Math.max(0.25, _nodeP) : 0.35;
                ctx.save();
                ctx.globalAlpha *= _lblAlpha;
                drawTextWords(ctx, String(st.label || ""), _lblX, y + r * 3.0, Math.max(24, _lblW * 0.94), _fsMain, 700, lit ? c.title : c.sub, _lblAlign, _hasEnterAt ? _nodeP : clamp01(p * 1.15 - i * 0.12));
                if (st.value) {
                  drawTextWords(ctx, String(st.value), _lblX, y + r * 3.0 + _fsMain * 1.25, Math.max(24, _lblW * 0.94), _fsSub, 700, _nodeCol, _lblAlign, _hasEnterAt ? _nodeP : clamp01(p * 1.1 - i * 0.15));
                }
                ctx.restore();
              });
              ctx.restore();
            },
            pulse(ctx, cx, cy, r, t, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const col = opts.color || c.anim;
              ctx.save();
              for (let k = 0; k < 2; k++) {
                const ph = (t * 0.9 + k * 0.5) % 1;
                ctx.strokeStyle = rgba(col, (1 - ph) * 0.65);
                ctx.lineWidth = Math.max(1.5, r * 0.08);
                ctx.beginPath(); ctx.arc(cx, cy, r * (0.4 + ph * 0.95), 0, Math.PI * 2); ctx.stroke();
              }
              ctx.fillStyle = col;
              ctx.beginPath(); ctx.arc(cx, cy, Math.max(3, r * 0.24), 0, Math.PI * 2); ctx.fill();
              ctx.restore();
            },
          };

          const text = {
            kicker(ctx, txt, x, y, w, p, opts, pal) {
              const c = pal || colors(opts);
              const ref = (opts && opts._ref) || w;
              ctx.save();
              drawTextWords(ctx, String(txt || "").toUpperCase(), x, y, w * 0.94, (opts && opts.size) || Math.max(12, ref * 0.036), 800, (opts && opts.color) || c.label, (opts && opts.align) || "center", p, opts);
              ctx.restore();
            },
            headline(ctx, txt, x, y, w, p, opts, pal) {
              const c = pal || colors(opts);
              const ref = (opts && opts._ref) || w;
              ctx.save();
              drawTextWords(ctx, txt, x, y, w * 0.94, (opts && opts.size) || Math.max(20, ref * 0.088), 900, (opts && opts.color) || c.title, (opts && opts.align) || "center", p, opts);
              ctx.restore();
            },
            subtitle(ctx, txt, x, y, w, p, opts, pal) {
              const c = pal || colors(opts);
              const ref = (opts && opts._ref) || w;
              ctx.save();
              drawTextWords(ctx, txt, x, y, w * 0.92, (opts && opts.size) || Math.max(14, ref * 0.044), 600, (opts && opts.color) || c.sub, (opts && opts.align) || "center", p, opts);
              ctx.restore();
            },
            badge(ctx, txt, x, y, w, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const refB = opts._ref || w; const fs = opts.size || Math.max(13, refB * 0.038);
              const _maxBadgeW = Math.max(48, (opts._maxW != null ? Number(opts._maxW) : w * 0.90));
              const bw = Math.min(_maxBadgeW, Math.max(fs * 3.5, String(txt || "").length * fs * 0.65 + fs * 1.6));
              const bh = fs * 1.95;
              const ep = ease.outBack(p);
              ctx.save();
              ctx.globalAlpha *= clamp01(p * 1.3);
              ctx.translate(x, y);
              ctx.scale(0.85 + 0.15 * ep, 0.85 + 0.15 * ep);
              rr(ctx, -bw * 0.5, -bh * 0.5, bw, bh, bh * 0.5);
              ctx.fillStyle = rgba(opts.color || c.anim, 0.18);
              ctx.fill();
              ctx.lineWidth = Math.max(1, bh * 0.06);
              ctx.strokeStyle = rgba(opts.color || c.anim, 0.72);
              ctx.stroke();
              drawTextLine(ctx, txt, 0, 0, bw * 0.9, fs, 700, opts.color || opts.textColor || c.label, "center");
              ctx.restore();
            },
            callout(ctx, x1, y1, x2, y2, txt, w, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const _hasTarget = opts.x2 != null || opts.y2 != null;
              if (!_hasTarget) {
                // No explicit pointer target: render as clean inline centered label (prevents diagonal line across speaker)
                const _ref = opts._ref || w;
                const _maxW = opts._maxW || (w * 0.38);
                ctx.save();
                drawTextWords(ctx, txt, x1, y1, _maxW, opts.size || Math.max(12, _ref * 0.034), 700, opts.color || c.title, opts.align || "center", p, opts);
                ctx.restore();
                return;
              }
              const ep = ease.outCubic(p);
              const ex = x1 + (x2 - x1) * ep;
              const ey = y1 + (y2 - y1) * ep;
              ctx.save();
              ctx.strokeStyle = opts.color || c.anim;
              ctx.lineWidth = Math.max(1.5, w * 0.004);
              ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(ex, ey); ctx.stroke();
              ctx.fillStyle = opts.color || c.anim;
              ctx.beginPath(); ctx.arc(x1, y1, Math.max(3, w * 0.009), 0, Math.PI * 2); ctx.fill();
              if (ep > 0.65) {
                ctx.globalAlpha *= (ep - 0.65) / 0.35;
                const _isRight = x2 >= x1;
                const _pad = w * 0.04;
                const _tx = Math.max(_pad, Math.min(w - _pad, x2));
                const _availW = _isRight ? Math.max(24, w - _pad - _tx) : Math.max(24, _tx - _pad);
                drawTextLine(ctx, txt, _tx, y2 - w * 0.025, Math.min(w * 0.42, _availW), Math.max(9, w * 0.026), 700, opts.color || c.title, _isRight ? "left" : "right");
              }
              ctx.restore();
            },
            lowerThird(ctx, x, y, lw, lh, t, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const titleTxt = String(opts.title || opts.text || opts._pTitle || "").trim();
              const subTxt = String(opts.subtitle || opts.sub || opts._pSub || "").trim();
              const hasCta = Boolean(opts.cta);
              const maxTw = lw * (hasCta ? 0.64 : 0.88);
              glass(ctx, x, y, lw, lh, t, { progress: p, active: true, radius: Math.min(lh * 0.5, 42), accent: c.anim, sheen: true }, c);
              ctx.save();
              ctx.globalAlpha *= ease.outCubic(p);
              if (titleTxt) drawTextLine(ctx, titleTxt, x + lw * 0.06, y + lh * (subTxt ? 0.36 : 0.5), maxTw, lh * (subTxt ? 0.34 : 0.38), 900, c.title, "left");
              if (subTxt) drawTextLine(ctx, subTxt, x + lw * 0.06, y + lh * 0.71, maxTw, lh * 0.24, 600, c.sub, "left");
              if (hasCta) text.badge(ctx, opts.cta, x + lw * 0.84, y + lh * 0.5, lw, p, { size: lh * 0.23, color: c.anim }, c);
              ctx.restore();
            },
          };

          function _mergeEditableLayers(layers, itemOv) {
            const base = Array.isArray(layers) ? layers : [];
            const lOvMap = (itemOv && itemOv.layers && typeof itemOv.layers === "object") ? itemOv.layers : {};
            const added = (itemOv && Array.isArray(itemOv.addedLayers)) ? itemOv.addedLayers : [];
            const entries = [];
            for (let i = 0; i < base.length; i++) {
              const raw = base[i];
              if (!raw || typeof raw !== "object") continue;
              const lov = (lOvMap[i] && typeof lOvMap[i] === "object") ? lOvMap[i] : {};
              entries.push({ idx: i, isAdded: false, raw, ov: lov, data: Object.assign({}, raw, lov), hidden: Boolean(lov.hidden) });
            }
            for (let j = 0; j < added.length; j++) {
              const raw = added[j];
              if (!raw || typeof raw !== "object") continue;
              const idx = 1000 + j;
              const lov = (lOvMap[idx] && typeof lOvMap[idx] === "object") ? lOvMap[idx] : {};
              entries.push({ idx, isAdded: true, raw, ov: lov, data: Object.assign({}, raw, lov), hidden: Boolean(lov.hidden) });
            }
            const order = (itemOv && Array.isArray(itemOv.layerOrder)) ? itemOv.layerOrder : null;
            if (order && order.length) {
              const pos = new Map();
              order.forEach((idVal, pIdx) => pos.set(Number(idVal), pIdx));
              entries.sort((a, b) => {
                const pa = pos.has(a.idx) ? pos.get(a.idx) : (10000 + a.idx);
                const pb = pos.has(b.idx) ? pos.get(b.idx) : (10000 + b.idx);
                return pa - pb;
              });
            } else {
              // Auto-safety: keep backdrop layers (bg/meshbg) strictly behind content by default
              entries.sort((a, b) => {
                const ta = String((a.data && a.data.type) || "").toLowerCase();
                const tb = String((b.data && b.data.type) || "").toLowerCase();
                const ba = (ta === "bg" || ta === "meshbg") ? 0 : 1;
                const bb = (tb === "bg" || tb === "meshbg") ? 0 : 1;
                if (ba !== bb) return ba - bb;
                return a.idx - b.idx;
              });
            }
            return entries;
          }

          function _estimateLayerBox(L, w, h) {
            const type = String(L.type || "").toLowerCase();
            if (type === "bg" || type === "meshbg" || type === "bokeh" || type === "grain" || type === "lightsweep") {
              return { x1: 0, y1: 0, x2: 1, y2: 1, cx: 0.5, cy: 0.5, isBackdrop: true };
            }
            const nx = L.x != null ? Number(L.x) : 0.5;
            const ny = L.y != null ? Number(L.y) : 0.5;
            const sc = L.scale != null ? Number(L.scale) : 1;
            let nw = (L.w != null ? Number(L.w) : (type === "badge" ? 0.22 : (type === "kicker" || type === "headline" || type === "title" || type === "subtitle" || type === "sub" || type === "kinetic" ? 0.52 : (type === "ring" || type === "gauge" || type === "pulse" ? 0.24 : 0.34)))) * sc;
            let nh = (L.h != null ? Number(L.h) : (type === "badge" ? 0.08 : (type === "kicker" ? 0.07 : (type === "headline" || type === "title" || type === "kinetic" ? 0.14 : (type === "subtitle" || type === "sub" ? 0.09 : (type === "ring" || type === "gauge" || type === "pulse" ? 0.30 : 0.28)))))) * sc;
            if (type === "connector" || type === "callout") {
              const nx2 = L.x2 != null ? Number(L.x2) : 0.72;
              const ny2 = L.y2 != null ? Number(L.y2) : 0.48;
              return {
                x1: Math.max(0, Math.min(nx, nx2) - 0.03),
                y1: Math.max(0, Math.min(ny, ny2) - 0.03),
                x2: Math.min(1, Math.max(nx, nx2) + 0.03),
                y2: Math.min(1, Math.max(ny, ny2) + 0.03),
                cx: (nx + nx2) * 0.5,
                cy: (ny + ny2) * 0.5,
                isBackdrop: false,
              };
            }
            return {
              x1: Math.max(0, nx - nw * 0.5),
              y1: Math.max(0, ny - nh * 0.5),
              x2: Math.min(1, nx + nw * 0.5),
              y2: Math.min(1, ny + nh * 0.5),
              cx: nx,
              cy: ny,
              isBackdrop: false,
            };
          }

          // 2D Editorial Collage primitives: gridbg (graph paper), highlighter (marker sweep), sketcharc (curved arc/underline/circle)
          function _hexLum255(hx) {
            const s = String(hx || "").trim().replace(/^#/, "");
            const full = s.length === 3 ? s[0]+s[0]+s[1]+s[1]+s[2]+s[2] : s;
            if (!/^[0-9a-f]{6}$/i.test(full)) return 40;
            const r = parseInt(full.slice(0,2), 16), g = parseInt(full.slice(2,4), 16), b = parseInt(full.slice(4,6), 16);
            return 0.299 * r + 0.587 * g + 0.114 * b;
          }
          // === Phase A Editorial Light / Wall-Color Adaptive Motion Pack ===
        window.__execWallColorCache = { src: "", data: null };
        window.__execSampleWallColor = function (force) {
          try {
            const mv = document.getElementById("mainVideo");
            if (!mv || mv.readyState < 2 || !mv.videoWidth || !mv.videoHeight) return null;
            const key = (mv.currentSrc || mv.src || "") + "|" + mv.videoWidth + "x" + mv.videoHeight;
            if (!force && window.__execWallColorCache.src === key && window.__execWallColorCache.data) {
              return window.__execWallColorCache.data;
            }
            const sw = 64, sh = 64;
            const cv = document.createElement("canvas");
            cv.width = sw; cv.height = sh;
            const c = cv.getContext("2d");
            c.drawImage(mv, 0, 0, sw, sh);
            const img = c.getImageData(0, 0, sw, sh).data;
            const rs = [], gs = [], bs = [];
            // Sample upper wall regions (left, center-top, right) avoiding lower torso/desk
            for (let y = 2; y < 22; y++) {
              for (let x = 2; x < sw - 2; x++) {
                if (x >= 20 && x <= 44 && y >= 10) continue; // skip head center area
                const i = (y * sw + x) * 4;
                if (img[i + 3] < 200) continue;
                rs.push(img[i]); gs.push(img[i + 1]); bs.push(img[i + 2]);
              }
            }
            if (rs.length < 12) return null;
            const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length * 0.5)]; };
            const r = med(rs), g = med(gs), b = med(bs);
            const toHex = (v) => v.toString(16).padStart(2, "0");
            const hex = "#" + toHex(r) + toHex(g) + toHex(b);
            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            const isLight = lum > 0.56;
            const data = {
              hex, r, g, b, lum, isLight,
              ink: isLight ? "#111827" : "#f8fafc",
              subInk: isLight ? "#475569" : "#cbd5e1",
              cardBg: isLight ? "rgba(255,255,255,0.96)" : "rgba(17,24,39,0.92)",
              border: isLight ? "rgba(15,23,42,0.12)" : "rgba(248,250,252,0.18)",
              shadow: isLight ? "rgba(15,23,42,0.14)" : "rgba(0,0,0,0.42)",
            };
            window.__execWallColorCache = { src: key, data };
            return data;
          } catch { return null; }
        };

        function _resolveWallPal(L, pal) {
          const wall = (L && L.matchWall !== false && typeof window.__execSampleWallColor === "function")
            ? window.__execSampleWallColor(false) : null;
          const accent = (L && (L.accent || L.color)) || (pal && (pal.anim || pal.accent)) || "#dc0e2e";
          if (wall) {
            return {
              wallHex: wall.hex,
              isLight: wall.isLight,
              accent,
              ink: (L && L.textColor) || wall.ink,
              subInk: (L && L.subColor) || wall.subInk,
              cardBg: (L && L.bgColor) || wall.cardBg,
              border: wall.border,
              shadow: wall.shadow,
            };
          }
          const titleC = (pal && pal.title) || "#f8fafc";
          return {
            wallHex: (pal && pal.bg) || "#0f172a",
            isLight: false,
            accent,
            ink: (L && L.textColor) || titleC,
            subInk: (L && L.subColor) || (pal && pal.subtitle) || "#94a3b8",
            cardBg: (L && L.bgColor) || "rgba(17,24,39,0.92)",
            border: "rgba(255,255,255,0.18)",
            shadow: "rgba(0,0,0,0.36)",
          };
        }

        function _drawGlowReveal(ctx, txt, x, y, maxW, p, L, pal, refPx) {
          const wp = _resolveWallPal(L, pal);
          const s = String(txt || "").trim();
          if (!s) return;
          const words = s.split(/\s+/);
          const fs = Math.max(14, Number(L.size || refPx * 0.068));
          const isIt = Boolean(L.italic);
          const isSerif = Boolean(L.serif);
          const fam = L.font || (isSerif ? '"Playfair Display", "DM Serif Display", Georgia, serif' : '"Inter", "Montserrat", sans-serif');
          const wt = L.weight || (isSerif ? "600" : "800");
          ctx.save();
          ctx.font = `${isIt ? "italic " : ""}${wt} ${Math.round(fs)}px ${fam}`;
          ctx.textBaseline = "middle";
          ctx.textAlign = "left";
          const spaceW = ctx.measureText(" ").width;
          const ws = words.map((wd) => ctx.measureText(wd).width);
          const totalW = ws.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, words.length - 1);
          const sc = (maxW > 40 && totalW > maxW) ? (maxW / totalW) : 1;
          ctx.translate(x, y);
          if (sc < 1) ctx.scale(sc, sc);
          let curX = -totalW * 0.5;
          const n = words.length;
          const accentIdx = L.accentIndex != null ? Number(L.accentIndex) : -1;
          for (let i = 0; i < n; i++) {
            const wStart = (i / Math.max(1, n)) * 0.65;
            const wpProg = clamp01((p - wStart) / 0.35);
            if (wpProg > 0.01) {
              const sharp = ease.outCubic(wpProg);
              const isHero = (i === accentIdx) || (L.accentLast && i === n - 1);
              ctx.save();
              ctx.globalAlpha *= sharp;
              // Soft glow-bloom on entering active word that snaps sharp
              const blurGlow = Math.max(0, (1 - sharp) * fs * 0.42);
              if (blurGlow > 0.6) {
                ctx.shadowColor = wp.accent;
                ctx.shadowBlur = blurGlow;
                ctx.fillStyle = wp.accent;
              } else {
                ctx.shadowBlur = 0;
                ctx.fillStyle = isHero ? wp.accent : wp.ink;
              }
              const yOff = (1 - sharp) * fs * 0.14;
              ctx.fillText(words[i], curX, yOff);
              // Optional strike-through bar on hero word
              if (L.strike && sharp > 0.72 && (isHero || accentIdx === -1)) {
                const stP = clamp01((sharp - 0.72) / 0.28);
                ctx.fillStyle = L.strikeColor || wp.ink;
                ctx.fillRect(curX - 2, -fs * 0.05, (ws[i] + 4) * stP, Math.max(3, fs * 0.095));
              }
              ctx.restore();
            }
            curX += ws[i] + spaceW;
          }
          ctx.restore();
        }

        function _drawArcText(ctx, txt, x, y, p, L, pal, refPx) {
          const wp = _resolveWallPal(L, pal);
          const s = String(txt || "");
          if (!s) return;
          const r = Number(L.radius != null ? L.radius : 0.26) * refPx;
          const fs = Math.max(12, Number(L.size || refPx * 0.042));
          const span = (Number(L.spanDeg != null ? L.spanDeg : 110) * Math.PI) / 180;
          const centerAng = (Number(L.startDeg != null ? L.startDeg : -90) * Math.PI) / 180;
          ctx.save();
          ctx.translate(x, y + r * 0.35);
          ctx.font = `${L.italic ? "italic " : ""}${L.weight || "700"} ${Math.round(fs)}px ${L.font || '"Inter", sans-serif'}`;
          ctx.fillStyle = L.color || wp.ink;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const ep = ease.outCubic(p);
          const visible = Math.max(1, Math.round(s.length * ep));
          const startA = centerAng - span * 0.5;
          const stepA = s.length > 1 ? span / (s.length - 1) : 0;
          for (let i = 0; i < visible; i++) {
            const a = startA + i * stepA;
            ctx.save();
            ctx.rotate(a + Math.PI * 0.5);
            ctx.fillText(s[i], 0, -r);
            ctx.restore();
          }
          ctx.restore();
        }

        function _drawOvalDraw(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const rx = Math.max(16, lw * 0.54), ry = Math.max(12, lh * 0.58);
          const endA = ease.outCubic(p) * Math.PI * 2.08;
          ctx.save();
          ctx.translate(x, y);
          ctx.strokeStyle = L.color || wp.accent;
          ctx.lineWidth = Math.max(2.5, Math.min(lw, lh) * 0.032);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, -0.04, -Math.PI * 0.9, -Math.PI * 0.9 + endA);
          ctx.stroke();
          if (p > 0.45) {
            const p2 = ease.outCubic((p - 0.45) / 0.55);
            ctx.globalAlpha *= 0.65;
            ctx.lineWidth *= 0.65;
            ctx.beginPath();
            ctx.ellipse(2, 2, rx * 1.03, ry * 1.04, 0.03, -Math.PI * 0.85, -Math.PI * 0.85 + p2 * Math.PI * 1.98);
            ctx.stroke();
          }
          ctx.restore();
        }

        function _drawSearchBar(ctx, x, y, lw, lh, p, L, pal, t, isComment) {
          const wp = _resolveWallPal(L, pal);
          const bw = Math.max(120, lw), bh = Math.max(36, Math.min(lh, bw * 0.19));
          const ep = ease.outCubic(p);
          const rad = bh * 0.5;
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(0.88 + 0.12 * ep, 0.88 + 0.12 * ep);
          ctx.shadowColor = wp.shadow;
          ctx.shadowBlur = 18;
          ctx.shadowOffsetY = 6;
          ctx.fillStyle = wp.cardBg;
          rr(ctx, -bw * 0.5, -bh * 0.5, bw, bh, rad);
          ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.strokeStyle = wp.border;
          ctx.lineWidth = 1.5;
          rr(ctx, -bw * 0.5, -bh * 0.5, bw, bh, rad);
          ctx.stroke();

          // Left mini avatar circle if initial given
          let textLeft = -bw * 0.5 + bh * 0.42;
          if (L.avatar || L.initial) {
            const ar = bh * 0.34;
            const ax = -bw * 0.5 + bh * 0.52;
            ctx.fillStyle = wp.isLight ? "#e2e8f0" : "#334155";
            ctx.beginPath(); ctx.arc(ax, 0, ar, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = wp.ink;
            ctx.font = `700 ${Math.round(ar * 0.95)}px "Inter", sans-serif`;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(String(L.initial || "A").slice(0, 1).toUpperCase(), ax, 1);
            textLeft = ax + ar + bh * 0.24;
          }

          // Right accent circular action button
          const btnR = bh * 0.38;
          const bx = bw * 0.5 - bh * 0.52;
          ctx.fillStyle = wp.accent;
          ctx.beginPath(); ctx.arc(bx, 0, btnR, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = Math.max(2, btnR * 0.14);
          ctx.lineCap = "round";
          if (isComment) {
            ctx.beginPath();
            ctx.moveTo(bx, btnR * 0.36); ctx.lineTo(bx, -btnR * 0.34);
            ctx.moveTo(bx - btnR * 0.28, -btnR * 0.08); ctx.lineTo(bx, -btnR * 0.34); ctx.lineTo(bx + btnR * 0.28, -btnR * 0.08);
            ctx.stroke();
          } else {
            ctx.beginPath(); ctx.arc(bx - btnR * 0.08, -btnR * 0.08, btnR * 0.3, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(bx + btnR * 0.15, btnR * 0.15); ctx.lineTo(bx + btnR * 0.38, btnR * 0.38); ctx.stroke();
          }

          // Typed query text + blinking cursor
          const rawTxt = String(L.text || (isComment ? "EDIT" : "why some videos work?"));
          const visLen = Math.max(1, Math.round(rawTxt.length * clamp01((p - 0.12) / 0.72)));
          const showTxt = rawTxt.slice(0, visLen);
          const fs = Math.max(12, bh * (isComment ? 0.42 : 0.32));
          ctx.font = `${isComment ? "800" : "600"} ${Math.round(fs)}px "Inter", sans-serif`;
          ctx.fillStyle = isComment ? wp.accent : wp.ink;
          ctx.textAlign = "left"; ctx.textBaseline = "middle";
          ctx.fillText(showTxt, textLeft, 1);
          if (isComment && Math.floor(t * 2.5) % 2 === 0) {
            const tw = ctx.measureText(showTxt).width;
            ctx.fillRect(textLeft + tw + 3, -fs * 0.5, 2, fs);
          }
          if (L.handle) {
            ctx.font = `600 ${Math.round(bh * 0.24)}px "Inter", sans-serif`;
            ctx.fillStyle = wp.subInk;
            ctx.textAlign = "center";
            ctx.fillText(String(L.handle), 0, bh * 0.85);
          }
          ctx.restore();
        }

        function _drawCommentBubbles(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const items = Array.isArray(L.items) && L.items.length ? L.items : [
            { name: "Riya", time: "2m", text: "Wait, what is this?", dx: -0.26, dy: -0.22 },
            { name: "Kabir", time: "5m", text: "Got lost in 2 sec", dx: 0.26, dy: -0.14 },
            { name: "Aman", time: "8m", text: "Too much going on!", dx: -0.24, dy: 0.22 },
            { name: "Meera", time: "9m", text: "What's the point?", dx: 0.24, dy: 0.20 },
          ];
          const cw = Math.max(115, lw * 0.46), ch = Math.max(46, lh * 0.26);
          ctx.save();
          items.forEach((it, idx) => {
            const sp = ease.outBack(clamp01((p - idx * 0.12) / 0.45));
            if (sp <= 0.01) return;
            const bx = x + (it.dx != null ? Number(it.dx) : (idx % 2 ? 0.25 : -0.25)) * lw;
            const by = y + (it.dy != null ? Number(it.dy) : (idx < 2 ? -0.2 : 0.2)) * lh;
            ctx.save();
            ctx.translate(bx, by);
            ctx.scale(sp, sp);
            ctx.shadowColor = wp.shadow; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;
            ctx.fillStyle = wp.cardBg;
            rr(ctx, -cw * 0.5, -ch * 0.5, cw, ch, 12);
            ctx.fill();
            ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
            ctx.strokeStyle = wp.border; ctx.lineWidth = 1;
            rr(ctx, -cw * 0.5, -ch * 0.5, cw, ch, 12);
            ctx.stroke();
            const ar = ch * 0.26;
            const ax = -cw * 0.5 + ch * 0.4;
            ctx.fillStyle = wp.isLight ? "#e2e8f0" : "#334155";
            ctx.beginPath(); ctx.arc(ax, 0, ar, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = wp.ink;
            ctx.font = `700 ${Math.round(ar * 0.9)}px "Inter", sans-serif`;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(String(it.name || "U")[0].toUpperCase(), ax, 0);
            ctx.textAlign = "left";
            ctx.font = `700 ${Math.round(ch * 0.21)}px "Inter", sans-serif`;
            ctx.fillStyle = wp.ink;
            ctx.fillText(`${it.name || "User"} `, ax + ar + 8, -ch * 0.14);
            ctx.font = `400 ${Math.round(ch * 0.19)}px "Inter", sans-serif`;
            ctx.fillStyle = wp.subInk;
            ctx.fillText(String(it.text || ""), ax + ar + 8, ch * 0.14, cw - (ax + ar + 8 - (-cw * 0.5)) - 8);
            ctx.restore();
          });
          ctx.restore();
        }

        function _drawOrbitRing(ctx, x, y, r, p, L, pal, t) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outCubic(p);
          const nodes = Array.isArray(L.nodes) && L.nodes.length ? L.nodes : ["1", "2", "3"];
          ctx.save();
          ctx.translate(x, y);
          ctx.strokeStyle = wp.border;
          ctx.lineWidth = Math.max(2, r * 0.025);
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = wp.accent;
          ctx.lineWidth = Math.max(3, r * 0.045);
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI * 0.5, -Math.PI * 0.5 + ep * Math.PI * 2); ctx.stroke();
          const nr = Math.max(12, r * 0.18);
          nodes.forEach((lbl, i) => {
            const ang = -Math.PI * 0.5 + (i / nodes.length) * Math.PI * 2 + (L.spin ? t * 0.25 : 0);
            const nx = Math.cos(ang) * r, ny = Math.sin(ang) * r;
            const np = ease.outBack(clamp01((p - i * 0.15) / 0.4));
            if (np <= 0.01) return;
            ctx.save();
            ctx.translate(nx, ny);
            ctx.scale(np, np);
            ctx.fillStyle = (i === 0) ? wp.accent : (wp.isLight ? "#111827" : "#f8fafc");
            ctx.shadowColor = wp.shadow; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
            ctx.beginPath(); ctx.arc(0, 0, nr, 0, Math.PI * 2); ctx.fill();
            ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
            ctx.fillStyle = (i === 0 || wp.isLight) ? "#ffffff" : "#0f172a";
            ctx.font = `800 ${Math.round(nr * 0.9)}px "Inter", sans-serif`;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(String(lbl).slice(0, 2), 0, 1);
            ctx.restore();
          });
          ctx.restore();
        }

        // === Phase B Rhythm, Motion & Video-4 Kinetic Pack ===
        function _drawWaveform(ctx, x, y, lw, lh, p, L, pal, t) {
          const wp = _resolveWallPal(L, pal);
          const n = Math.max(9, Math.min(41, Number(L.bars || 21)));
          const gap = lw / n;
          const bw = Math.max(2, gap * 0.56);
          const ph = clamp01((t * 0.35) % 1);
          ctx.save();
          ctx.translate(x, y);
          for (let i = 0; i < n; i++) {
            const u = i / Math.max(1, n - 1);
            const env = 0.25 + 0.75 * Math.sin(u * Math.PI);
            const wave = 0.45 + 0.55 * Math.abs(Math.sin(t * 4.2 + i * 0.68));
            const hBar = Math.max(4, lh * env * wave * ease.outCubic(p));
            const bx = -lw * 0.5 + i * gap + (gap - bw) * 0.5;
            const passed = u <= (L.progress != null ? Number(L.progress) : ph);
            ctx.fillStyle = passed ? wp.accent : (wp.isLight ? "#1e293b" : "#94a3b8");
            ctx.globalAlpha *= passed ? 1 : 0.65;
            rr(ctx, bx, -hBar * 0.5, bw, hBar, bw * 0.5);
            ctx.fill();
            ctx.globalAlpha = 1;
          }
          const px = -lw * 0.5 + (L.progress != null ? Number(L.progress) : ph) * lw;
          ctx.strokeStyle = wp.accent; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(px, -lh * 0.58); ctx.lineTo(px, lh * 0.58); ctx.stroke();
          ctx.restore();
        }

        function _drawEcg(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outCubic(p);
          const pts = [
            [0, 0], [0.22, 0], [0.29, -0.18], [0.35, 0.14], [0.42, -0.48],
            [0.49, 0.46], [0.56, -0.14], [0.64, 0], [1, 0]
          ];
          ctx.save();
          ctx.translate(x - lw * 0.5, y);
          ctx.beginPath(); ctx.rect(0, -lh * 0.65, lw * ep, lh * 1.3); ctx.clip();
          ctx.strokeStyle = wp.accent;
          ctx.lineWidth = Math.max(2.5, lh * 0.06);
          ctx.lineJoin = "round"; ctx.lineCap = "round";
          ctx.beginPath();
          pts.forEach((pt, idx) => {
            const px = pt[0] * lw, py = pt[1] * lh;
            if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          });
          ctx.stroke();
          ctx.restore();
        }

        function _drawStepTrack(ctx, x, y, lw, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const steps = Array.isArray(L.steps) && L.steps.length ? L.steps : ["0s", "2s", "4s", "6s"];
          const ep = ease.outCubic(p);
          ctx.save();
          ctx.translate(x, y);
          ctx.strokeStyle = wp.border; ctx.lineWidth = 4; ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(-lw * 0.5, 0); ctx.lineTo(lw * 0.5, 0); ctx.stroke();
          ctx.strokeStyle = wp.accent; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.moveTo(-lw * 0.5, 0); ctx.lineTo(-lw * 0.5 + lw * ep, 0); ctx.stroke();
          steps.forEach((lbl, i) => {
            const u = steps.length > 1 ? i / (steps.length - 1) : 0.5;
            const sx = -lw * 0.5 + u * lw;
            const lit = ep >= u - 0.01;
            ctx.fillStyle = lit ? wp.accent : wp.cardBg;
            ctx.strokeStyle = lit ? wp.accent : wp.subInk;
            ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(sx, 0, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = lit ? wp.ink : wp.subInk;
            ctx.font = '700 12px "Inter", sans-serif';
            ctx.textAlign = "center"; ctx.textBaseline = "top";
            ctx.fillText(String(lbl), sx, 14);
          });
          ctx.restore();
        }

        function _drawPauseBars(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outCubic(p);
          const bw = Math.max(8, lw * 0.032);
          ctx.save();
          ctx.translate(x, y);
          ctx.fillStyle = L.color || wp.accent;
          const off = lw * 0.44 * (0.86 + 0.14 * ep);
          const hCur = lh * ep;
          rr(ctx, -off - bw * 0.5, -hCur * 0.5, bw, hCur, bw * 0.5); ctx.fill();
          rr(ctx, off - bw * 0.5, -hCur * 0.5, bw, hCur, bw * 0.5); ctx.fill();
          ctx.restore();
        }

        function _drawMiniTimeline(ctx, x, y, lw, lh, p, L, pal, t) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outCubic(p);
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(0.92 + 0.08 * ep, 0.92 + 0.08 * ep);
          ctx.shadowColor = wp.shadow; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
          ctx.fillStyle = wp.cardBg;
          rr(ctx, -lw * 0.5, -lh * 0.5, lw, lh, 14); ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.strokeStyle = wp.border; ctx.lineWidth = 1.5;
          rr(ctx, -lw * 0.5, -lh * 0.5, lw, lh, 14); ctx.stroke();
          const blocks = [
            { r: 0, x: -0.44, w: 0.34 }, { r: 0, x: -0.06, w: 0.50 },
            { r: 1, x: -0.44, w: 0.52 }, { r: 1, x: 0.12, w: 0.32 },
            { r: 2, x: -0.32, w: 0.42 }, { r: 2, x: 0.14, w: 0.28 },
          ];
          const bh = lh * 0.16;
          blocks.forEach((b, idx) => {
            const by = -lh * 0.24 + b.r * (bh + lh * 0.08);
            ctx.fillStyle = idx % 3 === 0 ? wp.ink : (wp.isLight ? "#cbd5e1" : "#475569");
            rr(ctx, b.x * lw, by, b.w * lw, bh, 5); ctx.fill();
          });
          const phx = -lw * 0.44 + ((t * 0.35) % 1) * (lw * 0.88);
          ctx.strokeStyle = wp.accent; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(phx, -lh * 0.36); ctx.lineTo(phx, lh * 0.36); ctx.stroke();
          ctx.restore();
        }

        function _drawClipSwap(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const swapP = ease.inOutCubic(clamp01((p - 0.18) / 0.65));
          const pillW = lw * 0.44, pillH = Math.max(30, lh * 0.58);
          const leftX = -lw * 0.24, rightX = lw * 0.24;
          const ax = leftX + (rightX - leftX) * swapP;
          const bx = rightX + (leftX - rightX) * swapP;
          ctx.save();
          ctx.translate(x, y);
          // Background track bar
          ctx.fillStyle = wp.isLight ? "rgba(15,23,42,0.06)" : "rgba(255,255,255,0.08)";
          rr(ctx, -lw * 0.5, -pillH * 0.68, lw, pillH * 1.36, 14); ctx.fill();
          // Pill A (old intro)
          ctx.fillStyle = wp.isLight ? "#e2e8f0" : "#334155";
          rr(ctx, ax - pillW * 0.5, -pillH * 0.5, pillW, pillH, 10); ctx.fill();
          ctx.fillStyle = wp.ink;
          ctx.font = `600 ${Math.round(pillH * 0.34)}px "Inter", sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(String(L.fromLabel || "Hello, I'm..."), ax, 1, pillW - 12);
          // Pill B (accent hook)
          ctx.fillStyle = wp.accent;
          ctx.shadowColor = wp.shadow; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
          rr(ctx, bx - pillW * 0.5, -pillH * 0.5 - Math.sin(swapP * Math.PI) * 14, pillW, pillH, 10); ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.fillStyle = "#ffffff";
          ctx.font = `700 ${Math.round(pillH * 0.34)}px "Inter", sans-serif`;
          ctx.fillText(String(L.toLabel || "Shocking line"), bx, 1 - Math.sin(swapP * Math.PI) * 14, pillW - 12);
          ctx.restore();
        }

        function _drawFocusBrackets(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outBack(clamp01(p));
          const cw = lw * 0.5 * (1.16 - 0.16 * ep);
          const ch = lh * 0.5 * (1.16 - 0.16 * ep);
          const arm = Math.max(12, Math.min(lw, lh) * 0.14);
          ctx.save();
          ctx.translate(x, y);
          ctx.strokeStyle = L.color || wp.accent;
          ctx.lineWidth = Math.max(3, Math.min(lw, lh) * 0.016);
          ctx.lineCap = "round";
          const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
          corners.forEach(([sx, sy]) => {
            ctx.beginPath();
            ctx.moveTo(sx * cw, sy * (ch - arm));
            ctx.lineTo(sx * cw, sy * ch);
            ctx.lineTo(sx * (cw - arm), sy * ch);
            ctx.stroke();
          });
          ctx.restore();
        }

        function _drawCtaMorph(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const clicked = p >= 0.52;
          const bw = Math.max(120, lw * 0.72), bh = Math.max(38, Math.min(lh, bw * 0.32));
          ctx.save();
          ctx.translate(x, y);
          const press = (p > 0.44 && p < 0.58) ? 0.92 : 1.0;
          ctx.scale(press, press);
          ctx.shadowColor = wp.shadow; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
          ctx.fillStyle = clicked ? "#111827" : wp.accent;
          rr(ctx, -bw * 0.5, -bh * 0.5, bw, bh, bh * 0.5); ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.fillStyle = "#ffffff";
          ctx.font = `800 ${Math.round(bh * 0.40)}px "Inter", sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(clicked ? String(L.doneLabel || "✓ Following") : String(L.label || L.text || "Follow"), 0, 1);
          // Animated pointer cursor approaching button
          const cp = ease.outCubic(clamp01(p / 0.48));
          const cx = bw * (0.42 - 0.16 * cp), cy = bh * (0.85 - 0.62 * cp);
          ctx.fillStyle = "#111827"; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 20); ctx.lineTo(cx + 6, cy + 15);
          ctx.lineTo(cx + 12, cy + 23); ctx.lineTo(cx + 15, cy + 21); ctx.lineTo(cx + 9, cy + 13);
          ctx.lineTo(cx + 16, cy + 12); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.restore();
        }

        function _drawHexBadge(ctx, x, y, r, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outBack(clamp01(p));
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(ep, ep);
          ctx.shadowColor = wp.shadow; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
          ctx.fillStyle = L.color || wp.accent;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = (Math.PI / 3) * i - Math.PI / 6;
            const hx = Math.cos(a) * r, hy = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
          }
          ctx.closePath(); ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = "#ffffff";
          ctx.font = `800 ${Math.round(r * 0.62)}px "Inter", sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const iconMap = { eye: "◉", shield: "◆", user: "●", star: "★", check: "✓" };
          const sym = iconMap[String(L.icon || "").toLowerCase()] || String(L.label || "★").slice(0, 2);
          ctx.fillText(sym, 0, 2);
          if (L.text) {
            ctx.strokeStyle = wp.ink; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(0, -r * 1.05); ctx.lineTo(0, -r * 1.48); ctx.stroke();
            ctx.fillStyle = wp.ink;
            ctx.font = `700 ${Math.round(r * 0.36)}px "Inter", sans-serif`;
            ctx.fillText(String(L.text), 0, -r * 1.66);
          }
          ctx.restore();
        }

        function _drawPillGrid(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const items = Array.isArray(L.items) && L.items.length ? L.items : ["They're clear", "They're sharp", "Every cut", "Has a reason"];
          const isStack = String(L.layout || "grid").toLowerCase() === "stack";
          const cols = isStack ? 1 : 2;
          const rows = Math.ceil(items.length / cols);
          const gap = 10;
          const pw = (lw - gap * (cols - 1)) / cols;
          const ph = Math.min(44, (lh - gap * (rows - 1)) / rows);
          ctx.save();
          ctx.translate(x - lw * 0.5, y - (rows * ph + (rows - 1) * gap) * 0.5);
          items.forEach((lbl, i) => {
            const sp = ease.outBack(clamp01((p - i * 0.11) / 0.42));
            if (sp <= 0.01) return;
            const cIdx = i % cols, rIdx = Math.floor(i / cols);
            const px = cIdx * (pw + gap), py = rIdx * (ph + gap);
            const isAcc = i % 2 === 0;
            ctx.save();
            ctx.translate(px + pw * 0.5, py + ph * 0.5);
            ctx.scale(sp, sp);
            ctx.shadowColor = wp.shadow; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
            ctx.fillStyle = isAcc ? wp.accent : wp.cardBg;
            rr(ctx, -pw * 0.5, -ph * 0.5, pw, ph, ph * 0.5); ctx.fill();
            ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
            ctx.strokeStyle = isAcc ? "transparent" : wp.border; ctx.lineWidth = 1.5;
            rr(ctx, -pw * 0.5, -ph * 0.5, pw, ph, ph * 0.5); ctx.stroke();
            ctx.fillStyle = isAcc ? "#ffffff" : wp.ink;
            ctx.font = `700 ${Math.round(ph * 0.36)}px "Inter", sans-serif`;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(String(lbl), 0, 1, pw - 14);
            ctx.restore();
          });
          ctx.restore();
        }

        function _drawTallHeroText(ctx, txt, x, y, lw, lh, p, L, pal, refPx) {
          const s = String(txt || "FOCUS").toUpperCase();
          const ep = ease.outCubic(p);
          const fs = Math.max(28, Number(L.size || refPx * 0.24));
          const cTop = L.colorTop || "#fde047";
          const cBot = L.colorBottom || L.color || "#ea580c";
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(0.88 + 0.12 * ep, 0.94 + 0.06 * ep);
          if (L.focusBox) {
            ctx.strokeStyle = "rgba(255,255,255,0.75)";
            ctx.lineWidth = 2;
            if (typeof ctx.setLineDash === "function") ctx.setLineDash([7, 5]);
            ctx.strokeRect(-lw * 0.5, -lh * 0.5, lw, lh);
            if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
          }
          ctx.font = `900 ${Math.round(fs)}px "Anton", "Bebas Neue", "Oswald", sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const grad = ctx.createLinearGradient(0, -fs * 0.5, 0, fs * 0.5);
          grad.addColorStop(0, cTop); grad.addColorStop(1, cBot);
          ctx.fillStyle = grad;
          ctx.fillText(s, 0, 2, lw * 1.05);
          ctx.strokeStyle = "rgba(255,255,255,0.65)"; ctx.lineWidth = 1.5;
          ctx.strokeText(s, 0, 2, lw * 1.05);
          ctx.restore();
        }

        function _drawSpotCone(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outCubic(p);
          ctx.save();
          ctx.translate(x, y);
          const grad = ctx.createLinearGradient(-lw * 0.5, 0, lw * 0.5, 0);
          grad.addColorStop(0, "rgba(255,255,255,0.85)");
          grad.addColorStop(1, "rgba(255,255,255,0.10)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(-lw * 0.5, 0);
          ctx.lineTo(lw * 0.5 * ep, -lh * 0.5 * ep);
          ctx.lineTo(lw * 0.5 * ep, lh * 0.5 * ep);
          ctx.closePath(); ctx.fill();
          for (let i = 0; i < 18; i++) {
            const u = ((i * 37) % 100) / 100;
            const v = (((i * 61) % 100) / 100 - 0.5) * 0.9;
            const px = -lw * 0.45 + u * lw * 0.92 * ep;
            const py = v * lh * u * ep;
            const dr = 4 + (i % 4) * 3;
            ctx.fillStyle = i % 2 === 0 ? wp.accent : "#ffffff";
            ctx.beginPath(); ctx.arc(px, py, dr * ep, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        }

        function _drawFocusCardGrid(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const labels = Array.isArray(L.items) && L.items.length ? L.items : ["BRAND A", "BRAND B", "BRAND C", "BRAND D"];
          const gap = 12;
          const cw = (lw - gap) * 0.5, ch = (lh - gap) * 0.5;
          const focusIdx = Math.min(3, Math.floor(clamp01(p) * 4));
          ctx.save();
          ctx.translate(x - lw * 0.5, y - lh * 0.5);
          for (let i = 0; i < 4; i++) {
            const col = i % 2, row = Math.floor(i / 2);
            const cx = col * (cw + gap), cy = row * (ch + gap);
            const isFoc = i === focusIdx;
            ctx.save();
            ctx.globalAlpha *= isFoc ? 1.0 : 0.42;
            ctx.fillStyle = isFoc ? (L.color || "#f59e0b") : wp.cardBg;
            rr(ctx, cx, cy, cw, ch, 14); ctx.fill();
            ctx.strokeStyle = isFoc ? "#ffffff" : wp.border; ctx.lineWidth = isFoc ? 2.5 : 1;
            rr(ctx, cx, cy, cw, ch, 14); ctx.stroke();
            ctx.fillStyle = isFoc ? "#111827" : wp.ink;
            ctx.font = `800 ${Math.round(ch * 0.22)}px "Inter", sans-serif`;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(String(labels[i] || ("ITEM " + (i + 1))), cx + cw * 0.5, cy + ch * 0.5, cw - 16);
            ctx.restore();
          }
          ctx.restore();
        }

        // === Camera Explainer Pack: dotstepper + checkgrid ===
        function _drawDotStepper(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const total = Math.max(2, Math.min(14, Number(L.total || 10)));
          const active = Math.max(1, Math.min(total, Number(L.active || 1)));
          const lbl = String(L.label || `Move ${active}`);
          const bh = Math.max(26, Math.min(40, lh));
          ctx.save();
          ctx.translate(x, y);
          ctx.shadowColor = wp.shadow; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
          ctx.fillStyle = wp.cardBg;
          rr(ctx, -lw * 0.5, -bh * 0.5, lw, bh, bh * 0.5); ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.strokeStyle = wp.border; ctx.lineWidth = 1.2;
          rr(ctx, -lw * 0.5, -bh * 0.5, lw, bh, bh * 0.5); ctx.stroke();
          ctx.fillStyle = wp.ink;
          ctx.font = `700 ${Math.round(bh * 0.42)}px "Inter", sans-serif`;
          ctx.textAlign = "left"; ctx.textBaseline = "middle";
          ctx.fillText(lbl, -lw * 0.5 + 14, 1);
          const dotsStart = -lw * 0.5 + Math.max(76, lw * 0.34);
          const dotsEnd = lw * 0.5 - 14;
          const step = total > 1 ? (dotsEnd - dotsStart) / (total - 1) : 0;
          for (let i = 0; i < total; i++) {
            const dx = dotsStart + i * step;
            const isCur = i + 1 === active;
            const isDone = i + 1 < active;
            ctx.fillStyle = isCur ? wp.accent : (isDone ? "#38bdf8" : wp.border);
            ctx.beginPath();
            ctx.arc(dx, 0, isCur ? 5.2 * (0.7 + 0.3 * ease.outBack(p)) : 3.4, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        function _drawDoodleBoil(ctx, cx, cy, lw, lh, p, t, L, pal) {
  const col = L.color || (pal && pal.accent) || "#ef4444";
  const w0 = Math.max(40, lw || 220);
  const h0 = Math.max(30, lh || 100);
  const x0 = cx - w0 / 2;
  const y0 = cy - h0 / 2;
  const step = Math.floor((Number(t) || 0) * 9); // 9 fps hand-drawn boil
  const jit = (idx) => Math.sin(step * 12.9898 + idx * 78.233) * (Number(L.amp) || 2.8);
  const ease = Math.max(0, Math.min(1, p * 2.2));
  ctx.save();
  ctx.globalAlpha = ease;
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(2, Number(L.strokeWidth) || 3.5);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const segs = 12;
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const px = x0 + w0 * f + jit(i);
    const py = y0 + jit(i + 30);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  for (let i = 1; i <= segs; i++) {
    const f = i / segs;
    ctx.lineTo(x0 + w0 + jit(i + 60), y0 + h0 * f + jit(i + 90));
  }
  for (let i = 1; i <= segs; i++) {
    const f = 1 - i / segs;
    ctx.lineTo(x0 + w0 * f + jit(i + 120), y0 + h0 + jit(i + 150));
  }
  for (let i = 1; i <= segs; i++) {
    const f = 1 - i / segs;
    ctx.lineTo(x0 + jit(i + 180), y0 + h0 * f + jit(i + 210));
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function _drawCoverStory(ctx, cx, cy, lw, lh, p, L, pal) {
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p * 2.4)), 3);
  const mast = String(L.title ?? L.text ?? "FEATURE").toUpperCase().trim();
  const issue = String(L.issue ?? L.kicker ?? "ISSUE 01").toUpperCase().trim();
  const sub = String(L.subtitle ?? "").trim();
  const col = L.color || "#f8fafc";
  const accent = L.accent || (pal && pal.accent) || "#ef4444";
  const bw = Math.min(lw || 360, 640);
  const bh = Math.min(lh || 200, 480);

  ctx.save();
  ctx.globalAlpha = ease;
  // Thin editorial magazine border frame
  ctx.strokeStyle = L.borderColor || "rgba(255,255,255,0.42)";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);

  // Issue badge top-left
  ctx.fillStyle = accent;
  ctx.font = `800 ${Math.max(10, Math.round(bw * 0.032))}px Inter, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(issue, cx - bw / 2 + 14, cy - bh / 2 + 12);

  // Giant masthead title
  let fs = Math.round(bw * 0.21);
  ctx.font = `900 ${fs}px Georgia, "Playfair Display", serif`;
  const maxW = bw * 0.90;
  const tw = ctx.measureText(mast).width;
  if (tw > maxW && tw > 0) {
    fs = Math.max(24, Math.floor(fs * (maxW / tw)));
    ctx.font = `900 ${fs}px Georgia, "Playfair Display", serif`;
  }
  ctx.fillStyle = col;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(mast, cx, cy - bh * 0.14 + (1 - ease) * 14);

  if (sub) {
    ctx.fillStyle = "rgba(248,250,252,0.85)";
    ctx.font = `600 ${Math.max(11, Math.round(bw * 0.042))}px Inter, sans-serif`;
    ctx.fillText(sub, cx, cy - bh * 0.14 + fs * 0.68);
  }
  ctx.restore();
}

function _drawGlassType(ctx, cx, cy, lw, lh, p, L, pal, refMin) {
  const txt = String(L.text ?? L.title ?? L.label ?? "GLASS").trim();
  if (!txt) return;
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p * 2.5)), 3);
  let fs = Math.round(Math.min(refMin * (Number(L.sizePct) || 0.15), (lw || refMin * 0.85) * 0.34));
  fs = Math.max(24, Math.min(168, fs));
  ctx.save();
  ctx.translate(cx, cy + (1 - ease) * 12);
  ctx.globalAlpha = ease;
  ctx.font = `800 ${fs}px Inter, Poppins, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const maxW = (lw || refMin * 0.90) * 0.94;
  const m = ctx.measureText(txt).width;
  if (m > maxW && m > 0) {
    fs = Math.max(20, Math.floor(fs * (maxW / m)));
    ctx.font = `800 ${fs}px Inter, Poppins, sans-serif`;
  }
  // Frosted gradient fill + moving sheen
  const sx = -maxW * 0.6 + (p * maxW * 1.2);
  const g = ctx.createLinearGradient(sx - 60, -fs / 2, sx + 60, fs / 2);
  g.addColorStop(0, "rgba(255,255,255,0.22)");
  g.addColorStop(0.5, "rgba(255,255,255,0.72)");
  g.addColorStop(1, "rgba(255,255,255,0.18)");
  ctx.fillStyle = g;
  ctx.shadowColor = "rgba(255,255,255,0.22)";
  ctx.shadowBlur = 14;
  ctx.fillText(txt, 0, 0);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,255,255,0.68)";
  ctx.lineWidth = Math.max(1.5, fs * 0.025);
  ctx.strokeText(txt, 0, 0);
  ctx.restore();
}

function _drawNodeHub(ctx, cx, cy, lw, lh, p, L, pal) {
  const accent = L.accent || L.color || "#b91c1c";
  const hubLabel = String(L.label ?? L.title ?? "CORE").trim();
  const items = Array.isArray(L.items) && L.items.length ? L.items : [{ label: "Script" }, { label: "Edit" }, { label: "Clips" }];
  const n = Math.max(2, Math.min(4, items.length));
  const rHub = Math.max(26, Math.min(lw || 320, lh || 240) * 0.19);
  const rNode = Math.max(20, rHub * 0.68);
  const dist = Math.min((lw || 340) * 0.36, (lh || 260) * 0.38);
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p * 2.2)), 3);

  ctx.save();
  // Dotted connectors first
  for (let i = 0; i < n; i++) {
    const sp = Math.max(0, Math.min(1, (p - 0.15 - i * 0.10) / 0.42));
    if (sp <= 0.01) continue;
    const ang = -Math.PI * 0.68 + (n === 1 ? 0 : (i / (n - 1)) * (Math.PI * 1.36));
    const nx = cx + Math.cos(ang) * dist * sp;
    const ny = cy + Math.sin(ang) * dist * sp;
    ctx.strokeStyle = "rgba(15,23,42,0.55)";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(nx, ny);
    ctx.stroke();
    ctx.setLineDash([]);

    // Satellite node
    ctx.save();
    ctx.translate(nx, ny);
    ctx.scale(sp, sp);
    ctx.fillStyle = items[i].color || (i === 0 ? accent : "#18181b");
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(0, 0, rNode, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.max(10, Math.round(rNode * 0.36))}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(items[i].label || "").slice(0, 8), 0, 0);
    ctx.restore();
  }

  // Central Hub
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.6 + 0.4 * ease, 0.6 + 0.4 * ease);
  ctx.globalAlpha = ease;
  const g = ctx.createRadialGradient(-rHub * 0.2, -rHub * 0.2, rHub * 0.1, 0, 0, rHub);
  g.addColorStop(0, "#ef4444");
  g.addColorStop(1, accent);
  ctx.fillStyle = g;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 22;
  ctx.beginPath();
  ctx.arc(0, 0, rHub, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,255,255,0.72)";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${Math.max(11, Math.round(rHub * 0.34))}px Inter, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(hubLabel.slice(0, 8), 0, 0);
  ctx.restore();
  ctx.restore();
}

function _drawStopwatchDial(ctx, cx, cy, lw, lh, p, L, pal) {
  const accent = L.accent || L.color || "#b91c1c";
  const fromVal = Number(L.fromVal != null ? L.fromVal : 0);
  const toVal = Number(L.toVal != null ? L.toVal : 9);
  const unit = String(L.unit ?? "hours").trim();
  const r = Math.max(46, Math.min(lw || 220, lh || 220) * 0.42);
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 3);
  const curVal = fromVal + (toVal - fromVal) * ease;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = Math.max(0, Math.min(1, p * 3.0));
  // Top crown button
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(-r * 0.16, -r * 1.18, r * 0.32, r * 0.18);
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(-r * 0.24, -r * 1.24, r * 0.48, r * 0.09);

  // Outer bezel + crisp white dial
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 18;
  ctx.fillStyle = "#e2e8f0";
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
  ctx.fill();

  // Red sweep arc
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(5, r * 0.09);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ease * 0.78);
  ctx.stroke();

  // Tick marks
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = i % 3 === 0 ? "#0f172a" : "#94a3b8";
    ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86);
    ctx.lineTo(Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93);
    ctx.stroke();
  }

  // Center numeric readout
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 ${Math.round(r * 0.56)}px Inter, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(Math.round(curVal)), 0, -r * 0.06);
  if (unit) {
    ctx.fillStyle = "#475569";
    ctx.font = `700 ${Math.max(10, Math.round(r * 0.19))}px Inter, sans-serif`;
    ctx.fillText(unit, 0, r * 0.34);
  }
  ctx.restore();
}

function _drawPillToggle(ctx, cx, cy, lw, lh, p, L, pal) {
  const accent = L.accent || L.color || "#b91c1c";
  const tabs = Array.isArray(L.items) && L.items.length ? L.items.map((x) => typeof x === "string" ? x : (x.label || "")) : ["Reel", "YouTube", "Podcast", "Film"];
  const n = Math.max(2, Math.min(5, tabs.length));
  const barW = Math.max(180, Math.min(lw || 360, 560));
  const barH = Math.max(44, Math.min(lh || 60, 74));
  const pad = 6;
  const tabW = (barW - pad * 2) / n;
  const activeIdx = L.active != null ? Math.max(0, Math.min(n - 1, Number(L.active))) : Math.min(n - 1, Math.floor(p * n));

  ctx.save();
  ctx.fillStyle = "#141417";
  ctx.shadowColor = "rgba(0,0,0,0.32)";
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.roundRect(cx - barW / 2, cy - barH / 2, barW, barH, barH * 0.28);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Sliding active pill
  const px = cx - barW / 2 + pad + activeIdx * tabW;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(px, cy - barH / 2 + pad, tabW, barH - pad * 2, (barH - pad * 2) * 0.26);
  ctx.fill();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.max(11, Math.round(barH * 0.26))}px Inter, sans-serif`;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i === activeIdx ? "#ffffff" : "rgba(226,232,240,0.72)";
    ctx.fillText(String(tabs[i]).slice(0, 10), cx - barW / 2 + pad + i * tabW + tabW / 2, cy + 1);
  }
  ctx.restore();
}

function _drawPhoneFrame(ctx, cx, cy, lw, lh, p, L, pal, assetsApi) {
  const accent = L.accent || L.color || "#b91c1c";
  const ph = Math.max(140, Math.min(lh || 320, (lw || 200) * 1.95));
  const pw = ph * 0.50;
  const rad = Math.max(14, pw * 0.14);
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p * 2.5)), 3);
  const tilt = (Number(L.rot) || 0) * Math.PI / 180;

  ctx.save();
  ctx.translate(cx, cy + (1 - ease) * 28);
  ctx.rotate(tilt);
  ctx.globalAlpha = ease;

  // Red glossy body
  ctx.shadowColor = "rgba(0,0,0,0.34)";
  ctx.shadowBlur = 22;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(-pw / 2, -ph / 2, pw, ph, rad);
  ctx.fill();
  ctx.shadowBlur = 0;

  // Inner screen
  const pad = Math.max(5, pw * 0.04);
  const sx = -pw / 2 + pad, sy = -ph / 2 + pad, sw = pw - pad * 2, sh = ph - pad * 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(sx, sy, sw, sh, Math.max(10, rad - 4));
  ctx.clip();
  ctx.fillStyle = "#18181b";
  ctx.fillRect(sx, sy, sw, sh);

  const img = (L.brollIndex != null && assetsApi && typeof assetsApi.get === "function") ? assetsApi.get(L.brollIndex) : null;
  if (img) {
    const iw = img.naturalWidth || img.width || sw;
    const ih = img.naturalHeight || img.height || sh;
    const sc = Math.max(sw / iw, sh / ih);
    ctx.drawImage(img, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc);
  } else {
    ctx.fillStyle = accent;
    ctx.fillRect(sx, sy, sw, sh);
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(sw * 0.56)}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(L.symbol || "?").slice(0, 3), 0, -sh * 0.04);
    if (L.label) {
      ctx.font = `700 ${Math.max(11, Math.round(sw * 0.12))}px Inter, sans-serif`;
      ctx.fillText(String(L.label).slice(0, 14), 0, sh * 0.24);
    }
  }
  ctx.restore();

  // Dynamic Island pill
  ctx.fillStyle = "#09090b";
  ctx.beginPath();
  ctx.roundRect(-pw * 0.16, -ph / 2 + pad + 5, pw * 0.32, Math.max(6, pw * 0.065), 99);
  ctx.fill();
  ctx.restore();
}

function _drawAvatarArc(ctx, cx, cy, lw, lh, p, L, pal, assetsApi) {
  const items = Array.isArray(L.items) && L.items.length ? L.items : (Array.isArray(L.brollIndices) ? L.brollIndices.map((bi) => ({ brollIndex: bi })) : [{}, {}, {}, {}, {}, {}, {}, {}]);
  const count = Math.max(2, Math.min(8, items.length));
  const rx = (lw || 360) * 0.42;
  const ry = (lh || 260) * 0.44;
  const r = Math.max(18, Math.min(rx, ry) * (Number(L.avatarScale) || 0.24));
  const borderCol = L.borderColor || "#f8fafc";
  ctx.save();
  for (let i = 0; i < count; i++) {
    const it = items[i] || {};
    const stagger = Math.max(0, Math.min(1, (p - i * 0.08) / 0.35));
    if (stagger <= 0.001) continue;
    const ease = 1 + 2.2 * Math.pow(stagger - 1, 3) + 1.2 * Math.pow(stagger - 1, 2); // subtle pop
    const ang = Math.PI * 1.08 - (i / Math.max(1, count - 1)) * (Math.PI * 1.16);
    const ax = cx + Math.cos(ang) * rx;
    const ay = cy - Math.sin(ang) * ry;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.scale(Math.max(0, ease), Math.max(0, ease));
    ctx.globalAlpha = Math.max(0, Math.min(1, stagger * 1.4));
    ctx.fillStyle = "rgba(18,18,22,0.92)";
    ctx.beginPath();
    ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = borderCol;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = "#1f2937";
    ctx.fill();
    const img = (it.brollIndex != null && assetsApi && typeof assetsApi.get === "function") ? assetsApi.get(it.brollIndex) : null;
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.clip();
      const iw = img.naturalWidth || img.width || r * 2;
      const ih = img.naturalHeight || img.height || r * 2;
      const sc = Math.max((r * 2) / iw, (r * 2) / ih);
      ctx.drawImage(img, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc);
      ctx.restore();
    } else if (it.label) {
      ctx.fillStyle = "#f8fafc";
      ctx.font = `700 ${Math.max(10, Math.round(r * 0.62))}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(it.label).slice(0, 2).toUpperCase(), 0, 1);
    }
    ctx.restore();
  }
  ctx.restore();
}

function _drawQuoteCard(ctx, cx, cy, lw, lh, p, L, pal, assetsApi) {
  const accent = L.accent || L.color || "#facc15";
  const rank = L.rank != null ? String(L.rank) : "1";
  const name = String(L.name ?? L.title ?? "").trim();
  const quote = String(L.quote ?? L.text ?? "").trim();
  const cardW = Math.min((lw || 360) * 0.78, (lh || 560) * 0.62);
  const imgH = cardW * (Number(L.imgAspect) || 0.86);
  const topY = cy - (lh || 560) * 0.42;
  const imgX = cx - cardW / 2;
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p * 3.2)), 3);

  ctx.save();
  // Portrait Card
  ctx.save();
  ctx.globalAlpha = ease;
  const rad = Math.max(12, cardW * 0.06);
  ctx.translate(cx, topY + imgH / 2 + (1 - ease) * 20);
  ctx.scale(0.94 + 0.06 * ease, 0.94 + 0.06 * ease);
  ctx.translate(-cx, -(topY + imgH / 2));
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 24;
  ctx.fillStyle = "#18181b";
  ctx.beginPath();
  ctx.roundRect(imgX, topY, cardW, imgH, rad);
  ctx.fill();
  ctx.shadowBlur = 0;

  const img = (L.brollIndex != null && assetsApi && typeof assetsApi.get === "function") ? assetsApi.get(L.brollIndex) : null;
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(imgX + 2, topY + 2, cardW - 4, imgH - 4, Math.max(8, rad - 2));
    ctx.clip();
    const iw = img.naturalWidth || img.width || cardW;
    const ih = img.naturalHeight || img.height || imgH;
    const sc = Math.max((cardW - 4) / iw, (imgH - 4) / ih);
    ctx.drawImage(img, cx - (iw * sc) / 2, topY + 2 + (imgH - 4 - ih * sc) * 0.25, iw * sc, ih * sc);
    ctx.restore();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.62)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(imgX, topY, cardW, imgH, rad);
  ctx.stroke();

  // Rank Badge (top-left corner)
  const br = Math.max(16, cardW * 0.095);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(imgX + br * 0.2, topY + br * 0.25, br, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#111827";
  ctx.font = `900 ${Math.round(br * 1.05)}px Inter, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(rank, imgX + br * 0.2, topY + br * 0.28);
  ctx.restore();

  // Name / Title
  let curY = topY + imgH + Math.max(22, cardW * 0.11);
  if (name) {
    ctx.fillStyle = accent;
    ctx.font = `800 ${Math.max(16, Math.round(cardW * 0.085))}px Inter, Poppins, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = ease;
    ctx.fillText(name, cx, curY);
    curY += Math.max(28, cardW * 0.13);
  }

  // Typewriter Quote with colored opening quote + blinking cursor
  if (quote) {
    const typeP = Math.max(0, Math.min(1, (p - 0.14) / 0.78));
    const full = quote;
    const shownCount = Math.floor(full.length * typeP);
    const shown = full.slice(0, shownCount);
    const fs = Math.max(15, Math.round(cardW * 0.082));
    const lineH = fs * 1.38;
    const maxW = Math.min((lw || 360) * 0.88, cardW * 1.18);
    const startX = cx - maxW / 2;
    ctx.font = `600 ${fs}px Georgia, "Playfair Display", serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.globalAlpha = 1;

    // Wrap lines
    const words = ("\u201c" + shown).split(" ");
    const lines = [];
    let line = "";
    for (let wi = 0; wi < words.length; wi++) {
      const test = line ? (line + " " + words[wi]) : words[wi];
      if (ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = words[wi];
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);

    lines.forEach((ln, li) => {
      const ly = curY + li * lineH;
      if (li === 0 && ln.startsWith("\u201c")) {
        ctx.fillStyle = accent;
        ctx.fillText("\u201c", startX, ly);
        const qw = ctx.measureText("\u201c").width;
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(ln.slice(1), startX + qw, ly);
      } else {
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(ln, startX, ly);
      }
      // Closing cursor / quote on last line
      if (li === lines.length - 1) {
        const lwLine = ctx.measureText(ln).width;
        if (typeP < 0.995) {
          const blink = Math.floor(p * 18) % 2 === 0;
          if (blink) {
            ctx.fillStyle = accent;
            ctx.fillRect(startX + lwLine + 3, ly + 2, 3, fs * 0.96);
          }
        } else {
          ctx.fillStyle = accent;
          ctx.fillText("\u201d", startX + lwLine, ly);
        }
      }
    });
  }
  ctx.restore();
}

function _drawCtaTrail(ctx, cx, cy, lw, lh, p, L, pal) {
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p * 2.0)), 3);
  const topTxt = String(L.topText ?? "Share this with").trim();
  const heroTxt = String(L.text ?? L.heroText ?? "your people").trim();
  const col = L.color || (pal && pal.accent) || "#d6c3a5";
  ctx.save();
  ctx.globalAlpha = ease;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const fsTop = Math.max(14, Math.round((lw || 320) * 0.068));
  const fsHero = Math.max(24, Math.round((lw || 320) * 0.145));
  ctx.fillStyle = "rgba(226,232,240,0.72)";
  ctx.font = `500 ${fsTop}px Georgia, "Playfair Display", serif`;
  ctx.fillText(topTxt, cx, cy - fsHero * 0.72);
  ctx.fillStyle = col;
  ctx.font = `700 ${fsHero}px Georgia, "Playfair Display", serif`;
  ctx.fillText(heroTxt, cx, cy);

  // Dashed trail + minimal paper plane
  const trailY = cy + fsHero * 0.72;
  const x0 = cx - (lw || 280) * 0.34;
  const x1 = cx + (lw || 280) * 0.28;
  const drawX = x0 + (x1 - x0) * Math.min(1, p * 1.35);
  ctx.strokeStyle = "rgba(248,250,252,0.55)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(x0, trailY + 12);
  ctx.quadraticCurveTo(cx - 20, trailY - 8, drawX, trailY);
  ctx.stroke();
  ctx.setLineDash([]);
  // Tiny plane triangle at tip
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.moveTo(drawX + 10, trailY - 2);
  ctx.lineTo(drawX - 8, trailY - 7);
  ctx.lineTo(drawX - 4, trailY + 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function _drawGlow3dText(ctx, cx, cy, lw, lh, p, L, pal, refMin) {
  const txt = String(L.text ?? L.title ?? L.label ?? "EDIT").trim();
  if (!txt) return;
  const col = L.color || (pal && pal.accent) || "#facc15";
  const depth = Math.max(2, Math.min(12, Math.round(Number(L.depth) || 6)));
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 3);
  const scale = 0.86 + 0.14 * ease;
  const fontFam = L.font || "Montserrat, Poppins, Impact, sans-serif";
  let fs = Math.round(Math.min(refMin * (Number(L.sizePct) || 0.16), (lw || refMin * 0.85) * 0.34));
  fs = Math.max(22, Math.min(180, fs));
  ctx.save();
  ctx.translate(cx, cy + (1 - ease) * refMin * 0.04);
  ctx.scale(scale, scale);
  ctx.globalAlpha = Math.max(0, Math.min(1, ease * 1.15));
  ctx.font = `900 ${fs}px ${fontFam}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Auto-fit width
  const maxW = (lw || refMin * 0.90) * 0.96;
  const m = ctx.measureText(txt).width;
  if (m > maxW && m > 0) {
    fs = Math.max(18, Math.floor(fs * (maxW / m)));
    ctx.font = `900 ${fs}px ${fontFam}`;
  }
  // 3D Extrusion depth
  ctx.fillStyle = "rgba(0,0,0,0.68)";
  for (let d = depth; d >= 1; d--) {
    ctx.fillText(txt, d * 1.1, d * 1.25);
  }
  // Radial Outer Glow + Main Face
  ctx.shadowColor = col;
  ctx.shadowBlur = Math.round(fs * 0.48);
  ctx.fillStyle = col;
  ctx.fillText(txt, 0, 0);
  // Crisp highlight pass
  ctx.shadowBlur = Math.round(fs * 0.14);
  ctx.fillStyle = L.innerColor || col;
  ctx.fillText(txt, 0, 0);
  ctx.restore();
}

function _drawCardFan(ctx, cx, cy, lw, lh, p, L, pal, assetsApi) {
  const items = Array.isArray(L.items) && L.items.length ? L.items : (Array.isArray(L.brollIndices) ? L.brollIndices.map((bi) => ({ brollIndex: bi })) : [{}, {}, {}, {}, {}]);
  const count = Math.max(3, Math.min(5, items.length));
  const rim = L.color || (pal && pal.accent) || "#ef4444";
  const cw = Math.max(46, Math.min((lw || 320) * 0.28, (lh || 180) * 0.68));
  const ch = cw * (Number(L.cardAspect) || 1.38);
  const spread = Math.min((lw || 340) * 0.34, cw * (count - 1) * 0.56);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const it = items[i] || {};
    const stagger = Math.max(0, Math.min(1, (p - i * 0.10) / 0.45));
    if (stagger <= 0.001) continue;
    const ease = 1 - Math.pow(1 - stagger, 3);
    const norm = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const ang = norm * ((Number(L.fanDeg) || 15) * Math.PI / 180);
    const ox = cx + norm * spread * ease;
    const oy = cy + Math.abs(norm) * ch * 0.12 + (1 - ease) * ch * 0.32;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(ang * ease);
    ctx.globalAlpha = ease;
    ctx.shadowColor = rim;
    ctx.shadowBlur = 16;
    ctx.fillStyle = "rgba(18,18,24,0.92)";
    ctx.strokeStyle = it.color || rim;
    ctx.lineWidth = Math.max(2, cw * 0.032);
    const r = Math.max(6, cw * 0.10);
    ctx.beginPath();
    ctx.roundRect(-cw / 2, -ch / 2, cw, ch, r);
    ctx.fill();
    const img = (it.brollIndex != null && assetsApi && typeof assetsApi.get === "function") ? assetsApi.get(it.brollIndex) : null;
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(-cw / 2 + 2, -ch / 2 + 2, cw - 4, ch - 4, Math.max(4, r - 2));
      ctx.clip();
      const iw = img.naturalWidth || img.width || cw;
      const ih = img.naturalHeight || img.height || ch;
      const sc = Math.max((cw - 4) / iw, (ch - 4) / ih);
      ctx.drawImage(img, -iw * sc / 2, -ih * sc / 2, iw * sc, ih * sc);
      ctx.restore();
    } else if (it.label) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#f8fafc";
      ctx.font = `700 ${Math.max(10, Math.round(cw * 0.14))}px Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(it.label).slice(0, 14), 0, 0);
    }
    ctx.beginPath();
    ctx.roundRect(-cw / 2, -ch / 2, cw, ch, r);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function _drawMoodWash(ctx, w, h, p, L, pal) {
  const col = L.color || (pal && pal.accent) || "#dc2626";
  const alpha = Math.max(0.08, Math.min(0.85, Number(L.alpha != null ? L.alpha : 0.42))) * Math.max(0, Math.min(1, p * 1.4));
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.65, col);
  g.addColorStop(1, "rgba(0,0,0,0.92)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function _drawCheckGrid(ctx, x, y, lw, lh, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const items = Array.isArray(L.items) && L.items.length ? L.items : [
            { label: "Pan", sub: "jagah" }, { label: "Tilt", sub: "height" },
            { label: "Push-in", sub: "important" }, { label: "Pull-out", sub: "poori kahani" }
          ];
          const cols = Math.max(1, Math.min(2, Number(L.cols || 2)));
          const rows = Math.ceil(items.length / cols);
          const pad = 14, gapX = 12, gapY = 8;
          ctx.save();
          ctx.translate(x, y);
          ctx.shadowColor = wp.shadow; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
          ctx.fillStyle = L.bgColor || "rgba(15,23,42,0.92)";
          rr(ctx, -lw * 0.5, -lh * 0.5, lw, lh, 16); ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.strokeStyle = "rgba(148,163,184,0.28)"; ctx.lineWidth = 1.5;
          rr(ctx, -lw * 0.5, -lh * 0.5, lw, lh, 16); ctx.stroke();
          let topY = -lh * 0.5 + pad;
          if (L.title) {
            ctx.fillStyle = "#f8fafc";
            ctx.font = '800 15px "Inter", sans-serif';
            ctx.textAlign = "center"; ctx.textBaseline = "top";
            ctx.fillText(String(L.title), 0, topY);
            topY += 26;
          }
          const availH = lh * 0.5 - pad - topY - (L.takeaway ? 32 : 0);
          const cellW = (lw - pad * 2 - gapX * (cols - 1)) / cols;
          const cellH = Math.max(24, (availH - gapY * (rows - 1)) / Math.max(1, rows));
          items.forEach((it, i) => {
            const obj = (typeof it === "string") ? { label: it, sub: "" } : it;
            const cIdx = i % cols, rIdx = Math.floor(i / cols);
            const cx = -lw * 0.5 + pad + cIdx * (cellW + gapX);
            const cy = topY + rIdx * (cellH + gapY);
            const tickP = ease.outBack(clamp01((p - i * 0.08) / 0.35));
            const checked = tickP > 0.4;
            ctx.fillStyle = checked ? "rgba(34,197,94,0.18)" : "rgba(148,163,184,0.16)";
            rr(ctx, cx, cy + cellH * 0.5 - 9, 18, 18, 5); ctx.fill();
            if (checked) {
              ctx.fillStyle = "#22c55e";
              ctx.font = '800 12px "Inter", sans-serif';
              ctx.textAlign = "center"; ctx.textBaseline = "middle";
              ctx.fillText("✓", cx + 9, cy + cellH * 0.5 + 1);
            }
            ctx.textAlign = "left"; ctx.textBaseline = "middle";
            ctx.fillStyle = "#f8fafc";
            ctx.font = '700 12px "Inter", sans-serif';
            ctx.fillText(String(obj.label || ""), cx + 25, cy + cellH * (obj.sub ? 0.36 : 0.5), cellW - 28);
            if (obj.sub) {
              ctx.fillStyle = "#94a3b8";
              ctx.font = '500 10px "Inter", sans-serif';
              ctx.fillText(String(obj.sub), cx + 25, cy + cellH * 0.72, cellW - 28);
            }
          });
          if (L.takeaway) {
            const ty = lh * 0.5 - pad - 12;
            ctx.fillStyle = "#22c55e";
            rr(ctx, -Math.min(lw * 0.42, 110), ty - 12, Math.min(lw * 0.84, 220), 24, 12); ctx.fill();
            ctx.fillStyle = "#052e16";
            ctx.font = '800 11px "Inter", sans-serif';
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText("✓ " + String(L.takeaway), 0, ty + 1);
          }
          ctx.restore();
        }

        function _drawLightSweepLogo(ctx, x, y, lw, lh, p, L, pal, refPx) {
          const s = String(L.text || L.title || "STUDIO").toUpperCase();
          const fs = Math.max(24, Number(L.size || refPx * 0.12));
          ctx.save();
          ctx.translate(x, y);
          if (L.darkBg !== false) {
            ctx.fillStyle = "rgba(0,0,0,0.92)";
            ctx.fillRect(-lw * 0.8, -lh * 0.8, lw * 1.6, lh * 1.6);
          }
          ctx.font = `900 ${Math.round(fs)}px "Montserrat", "Inter", sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const sw = clamp01(p) * 1.6 - 0.3;
          const grad = ctx.createLinearGradient(-lw * 0.5, 0, lw * 0.5, 0);
          grad.addColorStop(0, "#475569");
          grad.addColorStop(Math.max(0, Math.min(1, sw - 0.12)), L.color || "#ea580c");
          grad.addColorStop(Math.max(0, Math.min(1, sw)), "#ffffff");
          grad.addColorStop(Math.max(0, Math.min(1, sw + 0.12)), L.color || "#ea580c");
          grad.addColorStop(1, "#475569");
          ctx.fillStyle = grad;
          ctx.fillText(s, 0, -fs * 0.12, lw);
          if (L.sub || L.tagline) {
            ctx.fillStyle = "#e2e8f0";
            ctx.font = `600 ${Math.round(fs * 0.24)}px "Inter", sans-serif`;
            ctx.fillText(String(L.sub || L.tagline).toUpperCase(), 0, fs * 0.55, lw);
          }
          ctx.restore();
        }

        function _drawDonutCounter(ctx, x, y, r, p, L, pal) {
          const wp = _resolveWallPal(L, pal);
          const ep = ease.outCubic(p);
          const target = Number(L.value != null ? L.value : 12);
          const maxV = Math.max(1, Number(L.max != null ? L.max : Math.max(target, 100)));
          const lw = Math.max(8, r * 0.22);
          ctx.save();
          ctx.translate(x, y);
          ctx.strokeStyle = wp.border;
          ctx.lineWidth = lw;
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = wp.accent;
          ctx.lineWidth = lw;
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI * 0.5, -Math.PI * 0.5 + (target / maxV) * ep * Math.PI * 2); ctx.stroke();
          const curNum = Math.round(target * ep);
          ctx.fillStyle = wp.ink;
          ctx.font = `800 ${Math.round(r * 0.72)}px "Inter", sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(`${L.prefix || ""}${curNum}${L.suffix || ""}`, 0, 2);
          if (L.label || L.text) {
            ctx.font = `600 ${Math.round(r * 0.28)}px "Inter", sans-serif`;
            ctx.fillStyle = wp.subInk;
            ctx.fillText(String(L.label || L.text), 0, r + lw + r * 0.22);
          }
          ctx.restore();
        }

        function _drawGridBg(ctx, w, h, opts, pal) {
            opts = opts || {};
            const _bg = opts.bgColor || opts.color || opts.colorA || (pal && (pal.bg || pal.bgColor)) || "#14213d";
            const _isDark = _hexLum255(_bg) < 145;
            const _lineCol = opts.gridColor || (_isDark ? "rgba(255,255,255,0.085)" : "rgba(15,23,42,0.09)");
            const _step = Math.max(18, Math.round((opts.gridSize != null ? Number(opts.gridSize) : 0.048) * Math.min(w, h)));
            ctx.save();
            ctx.fillStyle = _bg;
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = _lineCol;
            ctx.lineWidth = Math.max(1, w * 0.0012);
            ctx.beginPath();
            for (let gx = 0; gx <= w; gx += _step) { ctx.moveTo(gx, 0); ctx.lineTo(gx, h); }
            for (let gy = 0; gy <= h; gy += _step) { ctx.moveTo(0, gy); ctx.lineTo(w, gy); }
            ctx.stroke();
            const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
            vg.addColorStop(0, "rgba(0,0,0,0)");
            vg.addColorStop(1, _isDark ? "rgba(0,0,0,0.34)" : "rgba(15,23,42,0.08)");
            ctx.fillStyle = vg;
            ctx.fillRect(0, 0, w, h);
            ctx.restore();
          }
          function _drawHighlighter(ctx, x, y, lw, lh, p, opts) {
            opts = opts || {};
            const _ep = ease.outCubic(clamp01(p));
            if (_ep <= 0.005) return;
            const _col = opts.color || "#fde047";
            const _alpha = opts.alpha != null ? Math.max(0.15, Math.min(0.85, Number(opts.alpha))) : 0.52;
            const _hw = Math.max(4, lw * _ep);
            const _hh = Math.max(6, lh);
            const _rad = Math.min(_hh * 0.28, 10);
            ctx.save();
            ctx.translate(x, y);
            ctx.globalAlpha *= _alpha;
            ctx.fillStyle = _col;
            rr(ctx, -lw * 0.5, -_hh * 0.5, _hw, _hh, _rad);
            ctx.fill();
            ctx.globalAlpha *= 0.28;
            ctx.fillRect(-lw * 0.5 + _rad * 0.4, _hh * 0.34, Math.max(0, _hw - _rad * 0.8), Math.max(1.5, _hh * 0.1));
            ctx.restore();
          }
          function _drawSketchArc(ctx, x, y, lw, lh, p, opts) {
            opts = opts || {};
            const _ep = ease.outCubic(clamp01(p));
            if (_ep <= 0.005) return;
            const _col = opts.color || "#ef4444";
            const _style = String(opts.style || opts.variant || opts.shape || "arc").toLowerCase();
            const _sw = Math.max(2, (opts.strokeWidth != null ? Number(opts.strokeWidth) : 0.0055) * Math.max(lw, lh * 2.2));
            ctx.save();
            ctx.strokeStyle = _col;
            ctx.lineWidth = Math.max(2.5, Math.min(10, _sw));
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            const _steps = 36;
            const _maxI = Math.max(1, Math.round(_steps * _ep));
            if (_style === "underline") {
              for (let i = 0; i <= _maxI; i++) {
                const u = i / _steps;
                const px = x - lw * 0.5 + lw * u;
                const py = y + Math.sin(u * Math.PI) * lh * 0.18 + Math.sin(u * Math.PI * 2.2) * 1.2;
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
              }
            } else if (_style === "circle") {
              const _rx = lw * 0.5, _ry = lh * 0.5;
              const _startA = -Math.PI * 0.58;
              const _sweep = Math.PI * 2.12 * _ep;
              for (let i = 0; i <= _maxI; i++) {
                const a = _startA + (i / _maxI) * _sweep;
                const wob = 1 + 0.03 * Math.sin(a * 3.0);
                const px = x + Math.cos(a) * _rx * wob;
                const py = y + Math.sin(a) * _ry * wob;
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
              }
            } else {
              for (let i = 0; i <= _maxI; i++) {
                const u = i / _steps;
                const px = x - lw * 0.5 + lw * u;
                const py = y + lh * 0.35 - Math.sin(u * Math.PI) * lh * 0.85;
                if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
              }
            }
            ctx.stroke();
            ctx.restore();
          }

          function renderLayers(ctx, t, dur, w, h, layers, params, meta) {
            const entries = _mergeEditableLayers(layers, meta && meta.itemOv);
            if (!entries.length) return;
            const pal = colors(params);
            const recordHits = Boolean(meta && meta.itemId && meta.recordHits !== false);
            const hitArr = [];
            // Equalize sibling card/glass dimensions in the same scene (ignoring outer container card & manual w/h overrides)
            const _cardEntries = entries.filter((e) => {
              if (e.hidden || !e.data) return false;
              const tp = String(e.data.type || "").toLowerCase();
              return tp === "card" || tp === "glass";
            });
            let _eqCardW = null, _eqCardH = null;
            const _siblingCardSet = new Set();
            if (_cardEntries.length >= 2) {
              const _metaCards = _cardEntries.map((e) => ({
                e,
                nx: e.data.x != null ? Number(e.data.x) : 0.5,
                ny: e.data.y != null ? Number(e.data.y) : 0.5,
                nw: e.data.w != null ? Number(e.data.w) : 0.4,
                nh: e.data.h != null ? Number(e.data.h) : 0.28,
              })).map((o) => Object.assign(o, { area: o.nw * o.nh }));
              const _minArea = Math.min(..._metaCards.map((o) => o.area));
              const _cands = _metaCards.filter((o) => !(o.area > _minArea * 2.2 && o.nw >= 0.72 && o.nh >= 0.42));
              const _siblings = _cands.filter((a) => _cands.some((b) => {
                if (a === b) return false;
                const sameRow = Math.abs(a.ny - b.ny) < 0.08 && Math.abs(a.nh - b.nh) < 0.14;
                const sameCol = Math.abs(a.nx - b.nx) < 0.08 && Math.abs(a.nw - b.nw) < 0.14;
                return sameRow || sameCol;
              }));
              if (_siblings.length >= 2) {
                const _med = (arr) => {
                  const s = arr.slice().sort((a, b) => a - b);
                  return s[Math.floor(s.length / 2)];
                };
                _eqCardW = Math.min(0.92, Math.max(0.12, _med(_siblings.map((o) => o.nw))));
                _eqCardH = Math.min(0.92, Math.max(0.08, _med(_siblings.map((o) => o.nh))));
                _siblings.forEach((o) => _siblingCardSet.add(o.e.idx));
              }
            }
            const _TEXT_SLOT_TYPES = new Set(["callout", "kicker", "headline", "title", "subtitle", "sub", "kinetic", "badge", "counter", "text", "lowerthird", "pill", "glowreveal", "arctext"]);
            // Auto same-slot exit timing: prevent delayed text/callout layers from stacking on top of each other
            const _autoExitMap = new Map();
            const _slotMeta = entries
              .filter((e) => !e.hidden && e.data && _TEXT_SLOT_TYPES.has(String(e.data.type || "").toLowerCase()))
              .map((e) => {
                const L0 = e.data;
                const tp0 = String(L0.type || "").toLowerCase();
                const sx = (tp0 === "callout" && L0.x2 != null) ? Number(L0.x2) : (L0.x != null ? Number(L0.x) : 0.5);
                const sy = (tp0 === "callout" && L0.y2 != null) ? Number(L0.y2) : (L0.y != null ? Number(L0.y) : 0.5);
                const d0 = Number(L0.delay != null ? L0.delay : (L0.tIn != null ? L0.tIn : 0));
                const persist = Boolean(L0.persist === true || L0.keepVisible === true);
                return { idx: e.idx, tp: tp0, sx, sy, d: d0, persist };
              });
            for (let i = 0; i < _slotMeta.length; i++) {
              const a = _slotMeta[i];
              if (a.persist) continue;
              let nextAt = Infinity;
              for (let j = 0; j < _slotMeta.length; j++) {
                if (i === j) continue;
                const b = _slotMeta[j];
                if (b.d - a.d >= 0.45 && Math.abs(b.sx - a.sx) < 0.10 && Math.abs(b.sy - a.sy) < 0.065) {
                  if (b.d < nextAt) nextAt = b.d;
                }
              }
              if (Number.isFinite(nextAt)) _autoExitMap.set(a.idx, nextAt);
            }

            // Auto center 1 OR 2+ text layers horizontally & vertically inside enclosing glass/card with zero overlap (even same timing)
            const _cardCenterMap = new Map();
            const _ccPort = h > w * 1.05;
            const _ccPadL = _ccPort ? 0.08 : 0.04, _ccPadR = _ccPort ? 0.14 : 0.04;
            const _ccPadT = _ccPort ? 0.12 : 0.04, _ccPadB = _ccPort ? 0.24 : 0.04;
            const _ccMaxW = _ccPort ? 0.78 : 0.92, _ccMaxH = _ccPort ? 0.64 : 0.92;
            const _validCards = _cardEntries.map((ce) => {
              const _rawCw = (ce.data.type && _siblingCardSet.has(ce.idx) && !(ce.ov && ce.ov.w != null)) ? _eqCardW : (ce.data.w != null ? Number(ce.data.w) : 0.4);
              const _rawCh = (ce.data.type && _siblingCardSet.has(ce.idx) && !(ce.ov && ce.ov.h != null)) ? _eqCardH : (ce.data.h != null ? Number(ce.data.h) : 0.28);
              const _cManW = Boolean(ce.ov && ce.ov.w != null);
              const _cManH = Boolean(ce.ov && ce.ov.h != null);
              const _cManX = Boolean(ce.ov && ce.ov.x != null);
              const _cManY = Boolean(ce.ov && ce.ov.y != null);
              const cwNorm = _cManW ? Math.max(0.02, _rawCw) : Math.min(_ccMaxW, Math.max(0.04, _rawCw));
              const chNorm = _cManH ? Math.max(0.02, _rawCh) : Math.min(_ccMaxH, Math.max(0.04, _rawCh));
              const _hw = Math.min(cwNorm * 0.5, (1 - _ccPadL - _ccPadR) * 0.5);
              const _hh = Math.min(chNorm * 0.5, (1 - _ccPadT - _ccPadB) * 0.5);
              const _rawCx = ce.data.x != null ? Number(ce.data.x) : 0.5;
              const _rawCy = ce.data.y != null ? Number(ce.data.y) : 0.5;
              const cxNorm = _cManX ? _rawCx : Math.max(_ccPadL + _hw, Math.min(1 - _ccPadR - _hw, _rawCx));
              const cyNorm = _cManY ? _rawCy : Math.max(_ccPadT + _hh, Math.min(1 - _ccPadB - _hh, _rawCy));
              return { ce, cx: cxNorm, cy: cyNorm, cw: cwNorm, ch: chNorm, area: cwNorm * chNorm };
            }).sort((a, b) => a.area - b.area);
            const _CARD_TXT_TYPES = new Set(["counter", "headline", "title", "subtitle", "sub", "kinetic", "kicker", "badge"]);
            const _estSlotH = (e, cardCh) => {
              const tp = String((e.data && e.data.type) || "").toLowerCase();
              const _base = (tp === "counter" || tp === "headline" || tp === "title" || tp === "kinetic") ? 0.088
                : (tp === "badge" ? 0.092 : (tp === "kicker" ? 0.054 : 0.060));
              return Math.min(_base, cardCh * 0.38);
            };
            const _claimedByCard = new Set();
            _validCards.forEach((cardObj) => {
              if (cardObj.cw >= 0.72 && cardObj.ch >= 0.42) return; // skip outer container card
              const inside = entries.filter((e) => {
                if (e.hidden || !e.data || _claimedByCard.has(e.idx)) return false;
                const tp = String(e.data.type || "").toLowerCase();
                const isInlineCallout = tp === "callout" && e.data.x2 == null && e.data.y2 == null;
                if (!_CARD_TXT_TYPES.has(tp) && !isInlineCallout) return false;
                const ex = e.data.x != null ? Number(e.data.x) : 0.5;
                const ey = e.data.y != null ? Number(e.data.y) : 0.5;
                return Math.abs(ex - cardObj.cx) <= cardObj.cw * 0.48 && Math.abs(ey - cardObj.cy) <= cardObj.ch * 0.48;
              });
              if (!inside.length) return;
              // Group layers that sit in the same horizontal band (or only vertical stack when <= 1 per row)
              inside.forEach((e) => _claimedByCard.add(e.idx));
              const _auto = inside.filter((e) => !(e.ov && (e.ov.x != null || e.ov.y != null)));
              // Keep sequential same-slot layers centered cleanly instead of stacking above/below each other
              const _isSeqSwap = _auto.length >= 2 && _auto.every((a, ai) =>
                _auto.every((b, bi) => {
                  if (ai === bi) return true;
                  const ax = a.data.x != null ? Number(a.data.x) : 0.5;
                  const ay = a.data.y != null ? Number(a.data.y) : 0.5;
                  const bx = b.data.x != null ? Number(b.data.x) : 0.5;
                  const by = b.data.y != null ? Number(b.data.y) : 0.5;
                  const da = Number(a.data.delay != null ? a.data.delay : (a.data.tIn != null ? a.data.tIn : 0));
                  const db = Number(b.data.delay != null ? b.data.delay : (b.data.tIn != null ? b.data.tIn : 0));
                  return Math.abs(ax - bx) < 0.10 && Math.abs(ay - by) < 0.065 && Math.abs(da - db) >= 0.45;
                })
              );
              if ((_auto.length === 1 && inside.length === 1) || _isSeqSwap) {
                _auto.forEach((e) => _cardCenterMap.set(e.idx, { cx: cardObj.cx, cy: cardObj.cy, maxW: cardObj.cw * 0.88 }));
              } else if (_auto.length >= 2) {
                const _sorted = _auto.slice().sort((a, b) => {
                  const ya = a.data.y != null ? Number(a.data.y) : 0.5;
                  const yb = b.data.y != null ? Number(b.data.y) : 0.5;
                  return Math.abs(ya - yb) > 0.008 ? (ya - yb) : (a.idx - b.idx);
                });
                // Check if layers are intentionally side-by-side (different x, very close y) vs stacked vertically
                const _xs = _sorted.map((e) => e.data.x != null ? Number(e.data.x) : cardObj.cx);
                const _ys = _sorted.map((e) => e.data.y != null ? Number(e.data.y) : cardObj.cy);
                const _xSpread = Math.max(..._xs) - Math.min(..._xs);
                const _ySpread = Math.max(..._ys) - Math.min(..._ys);
                const _isSideBySide = _xSpread > cardObj.cw * 0.30 && _ySpread < 0.03;
                if (_isSideBySide) {
                  // Distribute side-by-side columns cleanly inside card padding with guaranteed horizontal gap (no pill overlap)
                  const _xSorted = _sorted.slice().sort((a, b) => {
                    const xa = a.data.x != null ? Number(a.data.x) : cardObj.cx;
                    const xb = b.data.x != null ? Number(b.data.x) : cardObj.cx;
                    return Math.abs(xa - xb) > 0.005 ? (xa - xb) : (a.idx - b.idx);
                  });
                  const _nCols = _xSorted.length;
                  const _innerPad = Math.max(0.016, cardObj.cw * 0.045);
                  const _colGap = Math.max(0.016, cardObj.cw * 0.035);
                  const _availW = Math.max(0.08, cardObj.cw - _innerPad * 2 - _colGap * (_nCols - 1));
                  const _weights = _xSorted.map((e) => {
                    const tp = String((e.data && e.data.type) || "").toLowerCase();
                    if (tp === "badge") return 1.32;
                    const txtLen = String((e.data && (e.data.text || e.data.title || e.data.label)) || "").length;
                    return Math.max(0.78, Math.min(1.25, txtLen / 16));
                  });
                  const _wSum = _weights.reduce((s, v) => s + v, 0);
                  let _curX = (cardObj.cx - cardObj.cw * 0.5) + _innerPad;
                  _xSorted.forEach((e, i) => {
                    const _colW = _availW * (_weights[i] / _wSum);
                    _cardCenterMap.set(e.idx, { cx: _curX + _colW * 0.5, cy: cardObj.cy, maxW: _colW });
                    _curX += _colW + _colGap;
                  });
                } else {
                  const _heights = _sorted.map((e) => _estSlotH(e, cardObj.ch));
                  const _baseGap = Math.max(0.026, cardObj.ch * 0.095);
                  const _rawGaps = _sorted.slice(0, -1).map((e, i) => {
                    const tpA = String((e.data && e.data.type) || "").toLowerCase();
                    const tpB = String((_sorted[i + 1].data && _sorted[i + 1].data.type) || "").toLowerCase();
                    return _baseGap + ((tpA === "badge" || tpB === "badge") ? 0.022 : 0);
                  });
                  const _maxStackH = cardObj.ch * 0.86;
                  const _sumH = _heights.reduce((s, v) => s + v, 0);
                  const _sumGaps = _rawGaps.reduce((s, v) => s + v, 0);
                  const _rawTotal = _sumH + _sumGaps;
                  const _fit = _rawTotal > _maxStackH ? (_maxStackH / _rawTotal) : 1;
                  const _totalH = _sumH * _fit + _sumGaps * _fit;
                  let _curY = cardObj.cy - _totalH * 0.5;
                  _sorted.forEach((e, i) => {
                    const _eh = _heights[i] * _fit;
                    _cardCenterMap.set(e.idx, { cx: cardObj.cx, cy: _curY + _eh * 0.5, maxW: cardObj.cw * 0.88 });
                    _curY += _eh + (i < _rawGaps.length ? _rawGaps[i] * _fit : 0);
                  });
                }
              }
            });

            for (const entry of entries) {
              if (entry.hidden) continue;
              const L = entry.data;
              if (!L || typeof L !== "object") continue;
              const type = String(L.type || "").toLowerCase();
              const delay = Number(L.delay != null ? L.delay : (L.tIn != null ? L.tIn : 0));
              const lDur = Number(L.dur != null ? L.dur : (L.tDur != null ? L.tDur : 0.55));
              const _explicitExit = L.tOut != null ? Number(L.tOut) : (L.exitAt != null ? Number(L.exitAt) : (L.end != null ? Number(L.end) : null));
              const _autoExit = _autoExitMap.has(entry.idx) ? _autoExitMap.get(entry.idx) : null;
              const _exitAt = (_explicitExit != null && Number.isFinite(_explicitExit)) ? _explicitExit : _autoExit;
              if (_exitAt != null && t >= _exitAt && type !== "bg" && type !== "meshbg" && type !== "gridbg" && type !== "grain") continue;
              let _exitFade = 1;
              if (_exitAt != null && type !== "bg" && type !== "meshbg" && type !== "gridbg" && type !== "grain") {
                const _fadeWin = _explicitExit != null ? 0.22 : 0.18;
                const _rem = _exitAt - t;
                if (_rem < _fadeWin) _exitFade = Math.max(0, Math.min(1, _rem / _fadeWin));
              }
              const p = beat(t, delay, Math.max(0.05, lDur), L.ease || "outCubic");
              if (p <= 0.001 && type !== "bg" && type !== "meshbg" && type !== "grain") continue;
              const isBackdrop = (type === "bg" || type === "meshbg" || type === "gridbg" || type === "bokeh" || type === "grain" || type === "lightsweep");
              let _rawW = L.w != null ? Number(L.w) : (type === "badge" ? 0.22 : (type === "kicker" || type === "headline" || type === "title" || type === "subtitle" || type === "sub" || type === "kinetic" ? 0.52 : 0.4));
              const _defH = (type === "kicker") ? 0.06
                : (type === "badge" || type === "subtitle" || type === "sub") ? 0.08
                : (type === "headline" || type === "title" || type === "kinetic" || type === "counter") ? 0.12
                : (type === "timeline") ? 0.16
                : 0.28;
              let _rawH = L.h != null ? Number(L.h) : _defH;
              if ((type === "card" || type === "glass") && _siblingCardSet.has(entry.idx)) {
                const _hasManualW = Boolean(entry.ov && entry.ov.w != null);
                const _hasManualH = Boolean(entry.ov && entry.ov.h != null);
                if (!_hasManualW) _rawW = _eqCardW;
                if (!_hasManualH) _rawH = _eqCardH;
              }
              const _isPortraitSafe = h > w * 1.05;
              const _padL = _isPortraitSafe ? w * 0.08 : w * 0.04;
              const _padR = _isPortraitSafe ? w * 0.14 : w * 0.04;
              const _padT = _isPortraitSafe ? h * 0.12 : h * 0.04;
              const _padB = _isPortraitSafe ? h * 0.24 : h * 0.04;
              const _maxSafeWFrac = _isPortraitSafe ? 0.78 : 0.92;
              const _maxSafeHFrac = _isPortraitSafe ? 0.64 : 0.92;
              const _manW = Boolean(entry.ov && entry.ov.w != null);
              const _manH = Boolean(entry.ov && entry.ov.h != null);
              const _manX = Boolean(entry.ov && entry.ov.x != null);
              const _manY = Boolean(entry.ov && entry.ov.y != null);
              let lw = (isBackdrop ? _rawW : (_manW ? Math.max(0.02, _rawW) : Math.min(_maxSafeWFrac, Math.max(0.04, _rawW)))) * w;
              let lh = (isBackdrop ? _rawH : (_manH ? Math.max(0.02, _rawH) : Math.min(_maxSafeHFrac, Math.max(0.04, _rawH)))) * h;
              const _cc = _cardCenterMap.get(entry.idx);
              let x = (_cc ? _cc.cx : (L.x != null ? Number(L.x) : 0.5)) * w;
              let y = (_cc ? _cc.cy : (L.y != null ? Number(L.y) : 0.5)) * h;
              if (!isBackdrop && type !== "connector" && type !== "callout") {
                const _halfW = Math.min(lw * 0.5, (w - _padL - _padR) * 0.5);
                const _halfH = Math.min(lh * 0.5, (h - _padT - _padB) * 0.5);
                if (!_manX) x = Math.max(_padL + _halfW, Math.min(w - _padR - _halfW, x));
                if (!_manY) y = Math.max(_padT + _halfH, Math.min(h - _padB - _halfH, y));
              }
              const lScale = L.scale != null ? Number(L.scale) : 1;
              const lRot = L.rot != null ? (Number(L.rot) * Math.PI / 180) : 0;
              const lOp = L.opacity != null ? Math.max(0, Math.min(1, Number(L.opacity))) : 1;

              const _prevLockClr = Boolean(window.__execLockLayerColor);
              if (L.lockColor || (entry.ov && entry.ov.color)) window.__execLockLayerColor = true;
              ctx.save();
              // Optional scene-level 2D virtual camera pan/zoom (moves collage layers smoothly together!)
              const _camCfg = (params && params.camera && typeof params.camera === "object") ? params.camera : null;
              if (_camCfg && !isBackdrop) {
                const _camP = ease.outCubic(clamp01(t / Math.max(0.1, dur)));
                const _fZ = _camCfg.fromZ != null ? Number(_camCfg.fromZ) : 1;
                const _tZ = _camCfg.toZ != null ? Number(_camCfg.toZ) : _fZ;
                const _cz = _fZ + (_tZ - _fZ) * _camP;
                const _rawFX = _camCfg.fromX != null ? Number(_camCfg.fromX) : 0.5;
                const _rawTX = _camCfg.toX != null ? Number(_camCfg.toX) : _rawFX;
                const _rawFY = _camCfg.fromY != null ? Number(_camCfg.fromY) : 0.5;
                const _rawTY = _camCfg.toY != null ? Number(_camCfg.toY) : _rawFY;
                const _isDeltaX = Number.isFinite(_rawFX) && Number.isFinite(_rawTX) && Math.abs(_rawFX) < 0.25 && Math.abs(_rawTX) < 0.25;
                const _isDeltaY = Number.isFinite(_rawFY) && Number.isFinite(_rawTY) && Math.abs(_rawFY) < 0.25 && Math.abs(_rawTY) < 0.25;
                const _fX = _isDeltaX ? (0.5 + _rawFX) : _rawFX;
                const _tX = _isDeltaX ? (0.5 + _rawTX) : _rawTX;
                const _fY = _isDeltaY ? (0.5 + _rawFY) : _rawFY;
                const _tY = _isDeltaY ? (0.5 + _rawTY) : _rawTY;
                const _cxN = Math.max(0.32, Math.min(0.68, _fX + (_tX - _fX) * _camP));
                const _camMode = String((params && params.camera && params.camera.mode) || "").toLowerCase();
                let _cxEff = Math.max(0.32, Math.min(0.68, _fX + (_tX - _fX) * _camP));
                let _cyEff = Math.max(0.32, Math.min(0.68, _fY + (_tY - _fY) * _camP));
                let _czEff = _cz;
                if (_camMode === "handheld") {
                  _cxEff += Math.sin(t * 7.1) * 0.005 + Math.cos(t * 13.3) * 0.003;
                  _cyEff += Math.cos(t * 6.3) * 0.005 + Math.sin(t * 11.7) * 0.003;
                } else if (_camMode === "pushin" && _fZ === _tZ) {
                  _czEff = 1.0 + 0.14 * _camP;
                } else if (_camMode === "pullout" && _fZ === _tZ) {
                  _czEff = 1.18 - 0.18 * _camP;
                } else if (_camMode === "pan" && _fX === _tX) {
                  _cxEff = 0.44 + 0.12 * _camP;
                } else if (_camMode === "tilt" && _fY === _tY) {
                  _cyEff = 0.56 - 0.12 * _camP;
                } else if (_camMode === "truck" && _fX === _tX) {
                  _cxEff = 0.42 + 0.16 * _camP;
                }
                ctx.translate(w * 0.5, h * 0.5);
                if (Number.isFinite(_czEff) && _czEff > 0.2 && _czEff < 4) ctx.scale(_czEff, _czEff);
                ctx.translate(-_cxEff * w, -_cyEff * h);
              }
              const _effOp = lOp * _exitFade;
              if (_effOp < 0.999) ctx.globalAlpha *= _effOp;
              if (!isBackdrop && (Math.abs(lScale - 1) > 0.001 || Math.abs(lRot) > 0.001)) {
                ctx.translate(x, y);
                if (lRot) ctx.rotate(lRot);
                if (Math.abs(lScale - 1) > 0.001) ctx.scale(lScale, lScale);
                ctx.translate(-x, -y);
              }

              if (type === "bg") bg(ctx, w, h, t, L, pal);
              else if (type === "glowreveal") _drawGlowReveal(ctx, (L.text ?? L.title ?? L.label ?? ""), x, y, lw || w * 0.88, p, L, pal, Math.min(w, h));
              else if (type === "arctext") _drawArcText(ctx, (L.text ?? L.title ?? L.label ?? ""), x, y, p, L, pal, Math.min(w, h));
              else if (type === "ovaldraw" || type === "oval") _drawOvalDraw(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "searchbar") _drawSearchBar(ctx, x, y, lw, lh, p, L, pal, t, false);
              else if (type === "commentbar") _drawSearchBar(ctx, x, y, lw, lh, p, L, pal, t, true);
              else if (type === "commentbubbles") _drawCommentBubbles(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "orbitring") _drawOrbitRing(ctx, x, y, (L.r != null ? Number(L.r) : 0.20) * Math.min(w, h), p, L, pal, t);
              else if (type === "donutcounter") _drawDonutCounter(ctx, x, y, (L.r != null ? Number(L.r) : 0.14) * Math.min(w, h), p, L, pal);
              else if (type === "waveform") _drawWaveform(ctx, x, y, lw, lh, p, L, pal, t);
              else if (type === "ecg") _drawEcg(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "steptrack") _drawStepTrack(ctx, x, y, lw, p, L, pal);
              else if (type === "pausebars") _drawPauseBars(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "minitimeline") _drawMiniTimeline(ctx, x, y, lw, lh, p, L, pal, t);
              else if (type === "clipswap") _drawClipSwap(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "focusbrackets") _drawFocusBrackets(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "ctamorph") _drawCtaMorph(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "hexbadge") _drawHexBadge(ctx, x, y, (L.r != null ? Number(L.r) : 0.10) * Math.min(w, h), p, L, pal);
              else if (type === "pillgrid") _drawPillGrid(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "tallherotext") _drawTallHeroText(ctx, (L.text ?? L.title ?? ""), x, y, lw, lh, p, L, pal, Math.min(w, h));
              else if (type === "spotcone") _drawSpotCone(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "focuscardgrid") _drawFocusCardGrid(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "lightsweeplogo") _drawLightSweepLogo(ctx, x, y, lw, lh, p, L, pal, Math.min(w, h));
              else if (type === "dotstepper") _drawDotStepper(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "checkgrid") _drawCheckGrid(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "glow3dtext") _drawGlow3dText(ctx, x, y, lw, lh, p, L, pal, Math.min(w, h));
              else if (type === "cardfan") _drawCardFan(ctx, x, y, lw, lh, p, L, pal, _assetsApi);
              else if (type === "moodwash") _drawMoodWash(ctx, w, h, p, L, pal);
              else if (type === "avatararc") _drawAvatarArc(ctx, x, y, lw, lh, p, L, pal, _assetsApi);
              else if (type === "quotecard") _drawQuoteCard(ctx, x, y, lw, lh, p, L, pal, _assetsApi);
              else if (type === "ctatrail") _drawCtaTrail(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "nodehub") _drawNodeHub(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "stopwatchdial") _drawStopwatchDial(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "pilltoggle") _drawPillToggle(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "phoneframe") _drawPhoneFrame(ctx, x, y, lw, lh, p, L, pal, _assetsApi);
              else if (type === "doodleboil") _drawDoodleBoil(ctx, x, y, lw, lh, p, t, L, pal);
              else if (type === "coverstory") _drawCoverStory(ctx, x, y, lw, lh, p, L, pal);
              else if (type === "glasstype") _drawGlassType(ctx, x, y, lw, lh, p, L, pal, Math.min(w, h));
              else if (type === "card" || type === "glass") {
                const isAct = L.active === true || (Number.isFinite(L.activeAt) && t >= L.activeAt && (L.activeEnd == null || t <= L.activeEnd));
                glass(ctx, x - lw * 0.5, y - lh * 0.5, lw, lh, t, Object.assign({}, L, { progress: p, active: isAct }), pal);
              } else if (type === "kicker") text.kicker(ctx, (L.text ?? L.title ?? L.label ?? L.value ?? ""), x, y, (_cc && _cc.maxW ? _cc.maxW * w : (lw || w)), p, Object.assign({}, L, { _ref: Math.min(w, h) }), pal);
              else if (type === "headline" || type === "title") text.headline(ctx, (L.text ?? L.title ?? L.label ?? L.value ?? ""), x, y, lw || w, p, Object.assign({}, L, { _ref: Math.min(w, h) }), pal);
              else if (type === "subtitle" || type === "sub") text.subtitle(ctx, (L.text ?? L.subtitle ?? L.sub ?? L.label ?? L.value ?? ""), x, y, lw || w, p, Object.assign({}, L, { _ref: Math.min(w, h) }), pal);
              else if (type === "badge") {
                const _bMaxW = (_cc && _cc.maxW) ? (_cc.maxW * w) : (lw ? Math.min(lw, w * 0.90) : w * 0.90);
                text.badge(ctx, (L.text ?? L.label ?? L.title ?? L.value ?? ""), x, y, _bMaxW, p, Object.assign({}, L, { _ref: Math.min(w, h), _maxW: _bMaxW }), pal);
              }
              else if (type === "counter") viz.counter(ctx, x, y, lw, p, L, pal);
              else if (type === "ring" || type === "gauge") viz.ring(ctx, x, y, (L.r != null ? Number(L.r) : 0.14) * Math.min(w, h), p, L, pal);
              else if (type === "bars") viz.bars(ctx, x - lw * 0.5, y - lh * 0.5, lw, lh, t, L, pal);
              else if (type === "timeline") viz.timeline(ctx, x - lw * 0.5, y, lw, p, Object.assign({}, L, { _t: t, _dur: dur, _pItems: (params && Array.isArray(params.items)) ? params.items : null }), pal);
              else if (type === "pulse") viz.pulse(ctx, x, y, (L.r != null ? Number(L.r) : 0.08) * Math.min(w, h), t, L, pal);
              else if (type === "callout") text.callout(ctx, x, y, (L.x2 != null ? Number(L.x2) : 0.65) * w, (L.y2 != null ? Number(L.y2) : 0.35) * h, L.text || "", w, p, Object.assign({}, L, { _ref: Math.min(w, h), _maxW: (_cc && _cc.maxW) ? (_cc.maxW * w) : (lw || w * 0.36) }), pal);
              else if (type === "lowerthird") text.lowerThird(ctx, x - lw * 0.5, y - lh * 0.5, lw, lh, t, p, Object.assign({}, L, { _pTitle: (params && params.title) || "", _pSub: (params && params.subtitle) || "" }), pal);
              else if (type === "meshbg") cine.fx.meshBg(ctx, w, h, t, L, pal);
              else if (type === "gridbg") _drawGridBg(ctx, w, h, L, pal);
              else if (type === "highlighter") _drawHighlighter(ctx, x, y, lw, lh, p, L);
              else if (type === "sketcharc" || type === "markerarc" || type === "underline") _drawSketchArc(ctx, x, y, lw, lh, p, Object.assign({}, L, type === "underline" ? { style: "underline" } : {}), pal);
              else if (type === "kinetic") cine.kineticText(ctx, (L.text ?? L.title ?? L.label ?? L.value ?? ""), x, y, lw || w * 0.88, p, Object.assign({ size: Math.min(w, h) * 0.088 }, L), pal);
              else if (type === "media" || type === "image" || type === "png") {
                const _img = L.brollIndex != null ? _assetsApi.get(L.brollIndex) : null;
                const _hasGridBg = Array.isArray(layers) && layers.some((_ly) => _ly && String(_ly.type || "").toLowerCase() === "gridbg");
                const _isOverscan = Boolean(L.overscan) || lw > w * 1.001 || lh > h * 1.001;
                const _mediaOpts = Object.assign({}, L);
                if (_mediaOpts.rimGlow == null && _hasGridBg && Boolean(L.cutout)) _mediaOpts.rimGlow = false;
                if (_mediaOpts.fit == null && _isOverscan) _mediaOpts.fit = "contain";
                cine.mediaSlot(ctx, _img, x, y, lw, lh, t, p, _mediaOpts, pal);
              } else if (type === "connector") cine.connector(ctx, x, y, (L.x2 != null ? Number(L.x2) : 0.75) * w, (L.y2 != null ? Number(L.y2) : 0.5) * h, p, L, pal);
              else if (type === "lightsweep") cine.fx.lightSweep(ctx, w, h, p, L.color || pal.anim, L.strength);
              else if (type === "bokeh") cine.fx.bokeh(ctx, w, h, t, L.count, L.color);
              else if (type === "grain") cine.fx.grainVignette(ctx, w, h, L.strength);
              else if (type === "lottie") {
                if (window.LottieEngine && typeof window.LottieEngine.drawLayer === "function") {
                  window.LottieEngine.drawLayer(ctx, L.lottieId || L.assetId || "lottie_1", x, y, lw, lh, Math.max(0, t - delay), {
                    speed: L.speed != null ? Number(L.speed) : 1,
                    loop: L.loop !== false,
                    color: L.color || "",
                  });
                }
              }
              ctx.restore();
              window.__execLockLayerColor = _prevLockClr;

              const box = _estimateLayerBox(L, w, h);
              if (recordHits) {
                hitArr.push({ itemId: meta.itemId, idx: entry.idx, type, label: L.text || (L.brollIndex != null ? ("PNG #" + L.brollIndex) : type), box });
              }
              if (meta && meta.showSel && meta.selectedLayerIdx === entry.idx && !box.isBackdrop) {
                ctx.save();
                ctx.strokeStyle = "#2dd4bf";
                ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.003);
                if (typeof ctx.setLineDash === "function") ctx.setLineDash([8, 6]);
                const bx = box.x1 * w, by = box.y1 * h, bw = (box.x2 - box.x1) * w, bh = (box.y2 - box.y1) * h;
                ctx.strokeRect(bx, by, bw, bh);
                if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
                ctx.fillStyle = "#2dd4bf";
                const hs = Math.max(7, Math.min(w, h) * 0.009);
                ctx.fillRect(bx - hs * 0.5, by - hs * 0.5, hs, hs);
                ctx.fillRect(bx + bw - hs * 0.5, by - hs * 0.5, hs, hs);
                ctx.fillRect(bx - hs * 0.5, by + bh - hs * 0.5, hs, hs);
                ctx.fillRect(bx + bw - hs * 0.5, by + bh - hs * 0.5, hs, hs);
                ctx.restore();
              }
            }
            if (recordHits) {
              window.__execDynHitBoxes = hitArr;
            }
          }


          // ===============================================================
          // CinematicKit (Phase 1) — 2026 Composable 2D/2.5D Primitives
          // Backward-compatible alongside existing MGKit (zero templates!)
          // ===============================================================
          const _grainCache = { canvas: null, size: 128 };
          function _getGrainCanvas() {
            if (_grainCache.canvas) return _grainCache.canvas;
            try {
              const gc = document.createElement("canvas");
              gc.width = _grainCache.size;
              gc.height = _grainCache.size;
              const gx = gc.getContext("2d");
              if (gx && typeof gx.createImageData === "function") {
                const img = gx.createImageData(_grainCache.size, _grainCache.size);
                const d = img.data;
                let seed = 133791;
                for (let i = 0; i < d.length; i += 4) {
                  seed = (seed * 1664525 + 1013904223) >>> 0;
                  const v = (seed >>> 24) & 255;
                  d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 28;
                }
                gx.putImageData(img, 0, 0);
              }
              _grainCache.canvas = gc;
              return gc;
            } catch {
              return null;
            }
          }

          const _assetsApi = {
            get(idx) {
              try {
                if (typeof window.__execGetBrollAsset === "function") {
                  return window.__execGetBrollAsset(idx) || null;
                }
              } catch {}
              return null;
            },
            count() {
              try {
                if (typeof window.__execGetBrollAssetCount === "function") {
                  return Number(window.__execGetBrollAssetCount()) || 0;
                }
              } catch {}
              return 0;
            }
          };

          const cine = {
            // 2.5D camera rig with subtle pan, zoom, rotate, and multi-plane parallax helper
            camera25D(ctx, w, h, cfg, drawFn) {
              cfg = cfg || {};
              const camX = Number(cfg.x || 0);
              const camY = Number(cfg.y || 0);
              const zoom = Number(cfg.zoom != null ? cfg.zoom : 1);
              const rot = Number(cfg.rot || 0);
              const parallax = (factor, fn) => {
                const f = Number(factor != null ? factor : 1);
                ctx.save();
                ctx.translate(w * 0.5, h * 0.5);
                const zf = 1 + (zoom - 1) * f;
                ctx.scale(zf, zf);
                if (rot) ctx.rotate(rot * f);
                ctx.translate(-w * 0.5 - camX * f, -h * 0.5 - camY * f);
                try { if (typeof fn === "function") fn(); } finally { ctx.restore(); }
              };
              if (typeof drawFn === "function") {
                parallax(1.0, () => drawFn(parallax));
              }
            },

            // Masked baseline kinetic typography (Apple Keynote / MagnatesMedia style)
            kineticText(ctx, txt, x, y, maxW, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const ep = ease.outQuart(clamp01(p));
              const str = String(txt || "");
              if (!str || ep <= 0.001) return;
              const fs = Math.max(12, Math.round(opts.size || Math.min(maxW, 1280) * 0.08));
              const weight = opts.weight || 900;
              const align = opts.align || "center";
              const color = opts.color || c.title;
              const boxH = fs * 1.38;
              const slideY = (1 - ep) * fs * 1.15;
              const scaleX = 1 + (1 - ep) * 0.04; // subtle optical tracking pull
              ctx.save();
              ctx.beginPath();
              const leftX = align === "left" ? x - 8 : (align === "right" ? x - maxW - 8 : x - maxW * 0.5 - 8);
              ctx.rect(leftX, y - boxH * 0.55, maxW + 16, boxH * 1.1);
              ctx.clip();
              ctx.translate(x, y + slideY);
              ctx.scale(scaleX, 1);
              ctx.globalAlpha *= Math.min(1, ep * 1.25);
              if (opts.glow !== false && ep > 0.65 && ep < 0.99) {
                ctx.shadowColor = opts.glowColor || c.anim;
                ctx.shadowBlur = Math.round((1 - Math.abs(ep - 0.82) / 0.18) * 18);
              }
              drawTextWords(ctx, str, 0, 0, maxW, fs, weight, color, align, p, opts);
              ctx.restore();
            },

            // Real PNG/3D cutout/photo slot with clip-wipe, rim glow, shadow, sheen, and graceful placeholder
            mediaSlot(ctx, img, x, y, mw, mh, t, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const ep = ease.outQuart(clamp01(p));
              if (ep <= 0.001) return;
              const rad = opts.radius != null ? Number(opts.radius) : Math.min(mw, mh) * 0.08;
              const isCutout = Boolean(opts.cutout);
              const tilt = Number(opts.tilt || 0) * Math.sin(t * 0.8);
              ctx.save();
              ctx.translate(x, y + (1 - ep) * 28);
              if (tilt) ctx.rotate(tilt);
              ctx.globalAlpha *= Math.min(1, ep * 1.2);

              // Behind-subject rim-glow aura
              if (opts.rimGlow !== false) {
                ctx.save();
                const rg = ctx.createRadialGradient(0, 0, Math.min(mw, mh) * 0.1, 0, 0, Math.max(mw, mh) * 0.68);
                rg.addColorStop(0, rgba(opts.accent || c.anim, 0.34 * ep));
                rg.addColorStop(1, "rgba(0,0,0,0)");
                ctx.fillStyle = rg;
                ctx.fillRect(-mw * 0.8, -mh * 0.8, mw * 1.6, mh * 1.6);
                ctx.restore();
              }

              // Soft grounded shadow
              ctx.save();
              ctx.shadowColor = "rgba(0,0,0,0.52)";
              ctx.shadowBlur = 32;
              ctx.shadowOffsetY = 18;
              if (!isCutout) {
                rr(ctx, -mw * 0.5, -mh * 0.5, mw, mh, rad);
                ctx.fillStyle = rgba(c.bg, 0.45);
                ctx.fill();
              }
              ctx.restore();

              // Mask wipe reveal
              ctx.save();
              if (!isCutout) {
                rr(ctx, -mw * 0.5, -mh * 0.5, mw, mh, rad);
                ctx.clip();
              } else {
                ctx.beginPath();
                ctx.rect(-mw * 0.5, -mh * 0.5 + mh * (1 - ep), mw, mh * ep);
                ctx.clip();
              }

              if (img) {
                const iw = img.naturalWidth || img.width || mw;
                const ih = img.naturalHeight || img.height || mh;
                const fit = opts.fit === "contain" || isCutout || Boolean(opts.overscan)
                  ? Math.min(mw / Math.max(1, iw), mh / Math.max(1, ih))
                  : Math.max(mw / Math.max(1, iw), mh / Math.max(1, ih));
                const dw = iw * fit;
                const dh = ih * fit;
                const sc = isCutout ? (0.94 + 0.06 * ep) : (1.06 - 0.06 * ep);
                ctx.drawImage(img, -dw * 0.5 * sc, -dh * 0.5 * sc, dw * sc, dh * sc);
              } else {
                // Clean high-contrast placeholder when user hasn't uploaded the requested PNG yet
                const _phLightBg = _hexLum255(c.bg) > 145;
                rr(ctx, -mw * 0.5, -mh * 0.5, mw, mh, rad);
                ctx.fillStyle = _phLightBg ? "rgba(15,23,42,0.08)" : rgba(c.bg, 0.76);
                ctx.fill();
                ctx.save();
                ctx.setLineDash([Math.max(5, Math.min(mw, mh) * 0.03), Math.max(4, Math.min(mw, mh) * 0.022)]);
                ctx.strokeStyle = _phLightBg ? "rgba(15,23,42,0.48)" : rgba(opts.accent || c.anim, 0.75);
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.restore();
                const _arTag = opts.aspectRatio ? String(opts.aspectRatio).trim() : "";
                const _fmtTag = isCutout ? "PNG" : (opts.mediaType ? String(opts.mediaType).toUpperCase() : "");
                const _metaTag = [_arTag, _fmtTag].filter(Boolean).join(" ");
                const _baseLbl = opts.brollIndex ? `#${opts.brollIndex}` : (opts.label || "MEDIA");
                const lbl = _metaTag ? `${_baseLbl} · ${_metaTag}` : (opts.brollIndex ? `ASSET #${opts.brollIndex}` : (opts.label || "MEDIA"));
                const _phTextCol = _phLightBg ? "#0f172a" : (_hexLum255(opts.accent || c.anim) < 95 ? "#f8fafc" : (opts.accent || c.anim));
                drawTextLine(ctx, lbl, 0, 0, mw * 0.84, Math.max(13, Math.min(mw, mh) * 0.11), 800, _phTextCol, "center");
              }

              // Specular sheen sweep
              if (opts.sheen !== false && img) {
                const sp = (t * 0.35) % 1.8;
                if (sp < 1) {
                  const sx = -mw * 0.8 + mw * 2.1 * sp;
                  const sg = ctx.createLinearGradient(sx - mw * 0.15, -mh * 0.5, sx + mw * 0.15, mh * 0.5);
                  sg.addColorStop(0, "rgba(255,255,255,0)");
                  sg.addColorStop(0.5, "rgba(255,255,255,0.22)");
                  sg.addColorStop(1, "rgba(255,255,255,0)");
                  ctx.fillStyle = sg;
                  ctx.fillRect(-mw * 0.5, -mh * 0.5, mw, mh);
                }
              }
              ctx.restore();

              if (!isCutout) {
                rr(ctx, -mw * 0.5, -mh * 0.5, mw, mh, rad);
                ctx.strokeStyle = rgba(opts.accent || c.anim, 0.55);
                ctx.lineWidth = 1.8;
                ctx.stroke();
              }
              ctx.restore();
            },

            // Sleek modern glowing bezier connector + animated travel pulse node
            connector(ctx, x1, y1, x2, y2, p, opts, pal) {
              opts = opts || {};
              const c = pal || colors(opts);
              const ep = ease.outCubic(clamp01(p));
              if (ep <= 0.001) return;
              const col = opts.color || c.anim;
              const mx = (x1 + x2) * 0.5;
              const cy1 = y1 + (opts.curve || 0);
              const cy2 = y2 - (opts.curve || 0);
              ctx.save();
              ctx.strokeStyle = rgba(col, 0.22);
              ctx.lineWidth = opts.width || 4;
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.bezierCurveTo(mx, cy1, mx, cy2, x2, y2);
              ctx.stroke();

              // Active traveling pulse point
              const inv = 1 - ep;
              const px = inv*inv*inv*x1 + 3*inv*inv*ep*mx + 3*inv*ep*ep*mx + ep*ep*ep*x2;
              const py = inv*inv*inv*y1 + 3*inv*inv*ep*cy1 + 3*inv*ep*ep*cy2 + ep*ep*ep*y2;
              ctx.strokeStyle = col;
              ctx.lineWidth = opts.width || 4;
              ctx.shadowColor = col;
              ctx.shadowBlur = 12;
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(px, py);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(px, py, (opts.nodeR || 7), 0, Math.PI * 2);
              ctx.fillStyle = "#ffffff";
              ctx.fill();
              ctx.restore();
            },

            fx: {
              // Deep breathing ambient mesh gradient backdrop
              meshBg(ctx, w, h, t, opts, pal) {
                opts = opts || {};
                const c = pal || colors(opts);
                ctx.save();
                ctx.fillStyle = opts.bgColor || c.bg || "#05070d";
                ctx.fillRect(0, 0, w, h);
                const orbs = [
                  { x: 0.22 + Math.sin(t * 0.28) * 0.08, y: 0.24 + Math.cos(t * 0.22) * 0.06, r: 0.62, col: opts.colorA || c.anim, a: 0.26 },
                  { x: 0.78 + Math.cos(t * 0.24) * 0.07, y: 0.72 + Math.sin(t * 0.30) * 0.08, r: 0.58, col: opts.colorB || c.label, a: 0.14 },
                ];
                const u = Math.max(w, h);
                for (const o of orbs) {
                  const g = ctx.createRadialGradient(w * o.x, h * o.y, 8, w * o.x, h * o.y, u * o.r);
                  g.addColorStop(0, rgba(o.col, o.a));
                  g.addColorStop(1, "rgba(0,0,0,0)");
                  ctx.fillStyle = g;
                  ctx.fillRect(0, 0, w, h);
                }
                ctx.restore();
              },
              // Anamorphic diagonal light sweep
              lightSweep(ctx, w, h, p, color, strength) {
                const cp = clamp01(p);
                if (cp <= 0.001 || cp >= 0.999) return;
                ctx.save();
                const sx = -w * 0.4 + w * 1.8 * cp;
                const g = ctx.createLinearGradient(sx - w * 0.18, 0, sx + w * 0.18, h * 0.35);
                const a = Math.sin(cp * Math.PI) * (strength != null ? Number(strength) : 0.28);
                g.addColorStop(0, "rgba(255,255,255,0)");
                g.addColorStop(0.5, rgba(color || "#38bdf8", a));
                g.addColorStop(1, "rgba(255,255,255,0)");
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, w, h);
                ctx.restore();
              },
              // Soft foreground parallax dust / bokeh
              bokeh(ctx, w, h, t, count, color) {
                const n = Math.min(24, Math.max(4, Number(count) || 12));
                ctx.save();
                for (let i = 0; i < n; i++) {
                  const rx = ((i * 97.3 + t * (8 + (i % 5) * 4)) % (w + 60)) - 30;
                  const ry = ((i * 53.7 + Math.sin(t * 0.5 + i) * 28) % h + h) % h;
                  const r = 2 + (i % 4) * 2.2;
                  ctx.fillStyle = rgba(color || "#ffffff", 0.07 + (i % 3) * 0.04);
                  ctx.beginPath();
                  ctx.arc(rx, ry, r, 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.restore();
              },
              // 1-time cached film grain + soft cinema vignette (zero FPS drop)
              grainVignette(ctx, w, h, strength) {
                const st = strength != null ? Number(strength) : 0.45;
                ctx.save();
                const gc = _getGrainCanvas();
                if (gc) {
                  try {
                    const pat = ctx.createPattern(gc, "repeat");
                    if (pat) {
                      ctx.globalAlpha = st;
                      ctx.fillStyle = pat;
                      ctx.fillRect(0, 0, w, h);
                    }
                  } catch {}
                }
                ctx.globalAlpha = 1;
                const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
                vg.addColorStop(0, "rgba(0,0,0,0)");
                vg.addColorStop(1, rgba("#000000", 0.48 * st));
                ctx.fillStyle = vg;
                ctx.fillRect(0, 0, w, h);
                ctx.restore();
              }
            }
          };

          return { ease, beat, rgba, colors, rr, bg, glass, viz, text, cine, assets: _assetsApi, renderLayers, mergeEditableLayers: _mergeEditableLayers, generateColorFamily, HARMONY_RULES, FONT_FAMILIES, ALL_APP_FONTS };
        })();
        window.MGKit = MGKit;
        window.CinematicKit = MGKit.cine;

        function normalizeItem(g, idx) {
          const st = Math.max(0, Number(g.start) || 0);
          const en = Number(g.end) > st ? Number(g.end) : st + 3;
          const full = isFullFrameItem(g);
          return {
            id: String(g.id || `gfx_${idx + 1}_${Math.round(st * 10)}`),
            sceneId: String(g.sceneId || ""),
            name: String(g.name || g.id || `AI GFX ${idx + 1}`),
            technique: String(g.technique || ""),
            layer: String(g.layer || (g.zIndex === 0 ? "bg" : (Number(g.zIndex) >= 2 ? "text" : "anim"))),
            zIndex: g.zIndex != null ? Number(g.zIndex) : 1,
            start: st,
            end: en,
            isFullScreen: full,
            // Explicit clean framing defaults (no stray popup yPct drift!)
            x: g.x != null ? Number(g.x) : (g.anchorX != null ? Number(g.anchorX) : 0.5),
            y: g.y != null ? Number(g.y) : (g.anchorY != null ? Number(g.anchorY) : 0.5),
            anchorX: g.anchorX != null ? Number(g.anchorX) : (g.x != null ? Number(g.x) : 0.5),
            anchorY: g.anchorY != null ? Number(g.anchorY) : (g.y != null ? Number(g.y) : 0.5),
            scale: (Number.isFinite(Number(g.scale)) && Number(g.scale) > 0 && Number(g.scale) <= 4) ? Number(g.scale) : 1,
            opacity: g.opacity != null ? Math.max(0, Math.min(1, Number(g.opacity))) : 1,
            allowDuplicate: Boolean(g.allowDuplicate),
            assets: Array.isArray(g.assets) ? g.assets : [],
            arollFrame: (g.arollFrame && typeof g.arollFrame === "object") ? Object.assign({}, g.arollFrame) : null,
            params: (() => {
              const _meta = new Set(["id", "sceneId", "name", "technique", "layer", "zIndex", "start", "end", "isFullScreen", "x", "y", "anchorX", "anchorY", "scale", "opacity", "allowDuplicate", "assets", "params", "customCanvasJs", "layers", "anchorWord", "endAnchorWord", "synthId", "transition", "_origFraming", "assetAdjust"]);
              const _merged = {};
              Object.keys(g).forEach((k) => {
                if (!_meta.has(k) && g[k] !== undefined) _merged[k] = g[k];
              });
              if (g.params && typeof g.params === "object") Object.assign(_merged, g.params);
              return _merged;
            })(),
            layers: Array.isArray(g.layers) ? g.layers : (g.params && Array.isArray(g.params.layers) ? g.params.layers : null),
            customCanvasJs: typeof g.customCanvasJs === "string" ? g.customCanvasJs : "",
          };
        }

        function buildAutoAdaptedCode(rawCode, swapArgsMode) {
          const code = String(rawCode || "").trim();
          if (!code) return code;
          const m = code.match(/^(?:\/\/[^\n]*\n|\s)*function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/);
          if (!m) return code;
          const fnName = m[1];
          const afterHeader = code.slice(m[0].length);
          const alreadyCalled = new RegExp("\\b" + fnName + "\\s*\\(").test(afterHeader);
          if (alreadyCalled && !swapArgsMode) return code;
          const rawArgs = m[2].split(",").map((s) => s.trim().replace(/=.*$/, "").trim()).filter(Boolean);
          const mapArg = (name, idx) => {
            const k = String(name || "").toLowerCase();
            if (k === "ctx" || k === "c" || k === "g" || k === "context") return "ctx";
            if (k === "w" || k === "width" || k === "cw" || k === "vw") return swapArgsMode ? "t" : "w";
            if (k === "h" || k === "height" || k === "ch" || k === "vh") return swapArgsMode ? "dur" : "h";
            if (k === "t" || k === "time" || k === "localt" || k === "sec") return swapArgsMode ? "w" : "t";
            if (k === "dur" || k === "duration" || k === "d" || k === "len") return swapArgsMode ? "h" : "dur";
            if (k === "p" || k === "params" || k === "props" || k === "data" || k === "opts" || k === "cfg" || k === "config") return "params";
            const defOrder = swapArgsMode ? ["ctx", "w", "h", "t", "params", "dur"] : ["ctx", "t", "dur", "w", "h", "params"];
            return defOrder[idx] || "undefined";
          };
          const callArgs = rawArgs.map(mapArg).join(", ");
          return code + "\n;if (typeof " + fnName + " === 'function') " + fnName + "(" + callArgs + ");";
        }
        function compileCanvasFn(item) {
          const code = item.customCanvasJs;
          if (!code || !code.trim()) return null;
          const ov = (dyn.overrides && dyn.overrides[item.id]) || null;
          const swapMode = Boolean(ov && ov.swapArgs);
          const cacheKey = code + (swapMode ? "||SWAP1" : "||SWAP0");
          if (dyn.compiled.has(item.id)) {
            const cached = dyn.compiled.get(item.id);
            if (cached.code === cacheKey) return cached.fn;
          }
          try {
            const adapted = buildAutoAdaptedCode(code, swapMode);
            const fn = new Function("ctx", "t", "dur", "w", "h", "params", "MGKit", "assets", adapted);
            if (dyn.errors) delete dyn.errors[item.id];
            dyn.compiled.set(item.id, { code: cacheKey, fn });
            return fn;
          } catch (err) {
            console.warn("DynamicEngine compile error:", item.id, err);
            dyn.errors = dyn.errors || {};
            dyn.errors[item.id] = "Compile Error: " + (err && err.message ? err.message : String(err));
            dyn.compiled.set(item.id, { code: cacheKey, fn: null });
            return null;
          }
        }

        function buildEffectiveParams(item, ov) {
          const eff = Object.assign({}, item.params || {});
          if (ov) {
            if (ov.label) {
              ["label", "title", "headline", "heading", "brand", "text", "line1", "copy"].forEach((k) => {
                if (k in eff) eff[k] = ov.label;
              });
              if (!("label" in eff) && !("title" in eff) && !("headline" in eff)) eff.label = ov.label;
            }
            if (ov.subtitle) {
              ["subtitle", "sub", "subhead", "doseNote", "line2", "kicker"].forEach((k) => {
                if (k in eff) eff[k] = ov.subtitle;
              });
              if (!("subtitle" in eff) && !("sub" in eff)) eff.subtitle = ov.subtitle;
            }
            if (ov.accent) {
              eff.accent = ov.accent;
              ["accentColor", "primary", "primaryColor", "highlight", "barColor", "strokeColor", "color"].forEach((k) => {
                if (k in eff) eff[k] = ov.accent;
              });
            }
            if (ov.animColor) {
              eff.animColor = ov.animColor;
              eff.accent = ov.animColor;
              eff.accentColor = ov.animColor;
              eff.highlightColor = ov.animColor;
            }
            if (ov.titleColor) eff.titleColor = ov.titleColor;
            if (ov.subtitleColor) eff.subtitleColor = ov.subtitleColor;
            if (ov.labelColor) eff.labelColor = ov.labelColor;
            if (ov.cardBg) eff.cardBg = ov.cardBg;
            if (ov.bgColor) { eff.bgColor = ov.bgColor; eff.bg = ov.bgColor; }
            if (ov.secondaryAccent) eff.secondaryAccent = ov.secondaryAccent;
            if (ov.textColor) {
              eff.textColor = ov.textColor;
              ["fg", "fgColor", "ink", "fontColor"].forEach((k) => {
                if (k in eff) eff[k] = ov.textColor;
              });
            }
            if (ov.bgColor) {
              eff.bgColor = ov.bgColor;
              ["bg", "background", "cardBg", "panelBg", "fillBg"].forEach((k) => {
                if (k in eff) eff[k] = ov.bgColor;
              });
              eff.bg = ov.bgColor;
            }
            if (ov.titleColor) eff.titleColor = ov.titleColor;
            if (ov.subtitleColor) eff.subtitleColor = ov.subtitleColor;
            if (ov.labelColor) eff.labelColor = ov.labelColor;
            if (ov.animColor) {
              eff.animColor = ov.animColor;
              eff.accent = ov.animColor;
              ["accentColor", "primary", "primaryColor", "highlight", "barColor", "strokeColor"].forEach((k) => {
                if (k in eff) eff[k] = ov.animColor;
              });
            }
          }
          if (Array.isArray(item.assets) && item.assets.length) {
            const assetObj = {};
            item.assets.forEach((a, ai) => {
              if (!a || typeof a !== "object") return;
              const aKey = String(a.key || `asset_${ai + 1}`).trim();
              const sKey = String(a.slotId || `${item.id}_${aKey}`).trim();
              const im = dyn.assetMap[sKey] || dyn.assetMap[aKey] || dyn.assetMap[`${item.id}_${aKey}`] || null;
              if (im && im.complete && im.naturalWidth > 0) assetObj[aKey] = im;
            });
            eff.assets = assetObj;
          }
          return eff;
        }

        function renderFallback(ctx, w, h, eff) {
          const txt = String(eff.headline || eff.title || eff.label || eff.text || "").trim();
          if (!txt) return;
          const fs = Math.max(14, Math.min(48, Math.round(Math.min(w, h) * 0.05)));
          ctx.save();
          ctx.font = `700 ${fs}px "Montserrat", "Inter", "Roboto", "Helvetica Neue", Arial, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = eff.accent || "#38bdf8";
          ctx.fillText(txt, w * 0.5, h * 0.5, w * 0.84);
          ctx.restore();
        }

        function hasBgLayerAt(globalT) {
          if (!dyn.gfxList.length) return false;
          return dyn.gfxList.some((it) => it && globalT >= it.start && globalT <= it.end && getLayerBucket(it) === "bg");
        }

        function getActiveArollFrameAt(globalT) {
          if (!dyn.gfxList.length) return null;
          let best = null;
          for (const it of dyn.gfxList) {
            if (!it || globalT < it.start || globalT > it.end) continue;
            const af = (it.arollFrame && typeof it.arollFrame === "object")
              ? it.arollFrame
              : (it.params && it.params.arollFrame && typeof it.params.arollFrame === "object" ? it.params.arollFrame : null);
            if (!af) continue;
            if (!best || Number(it.start || 0) >= Number(best.start || 0)) {
              best = { start: Number(it.start || 0), end: Number(it.end || 0), arollFrame: af };
            }
          }
          return best;
        }

        function renderAt(ctx, vx, vy, vw, vh, globalT, bucketFilter) {
          if (!ctx || !dyn.gfxList.length || vw <= 2 || vh <= 2) return;
          let active = dyn.gfxList
            .filter((it) => {
              if (!it || globalT < it.start || globalT > it.end) return false;
              if (bucketFilter && getLayerBucket(it) !== bucketFilter) return false;
              return true;
            })
            .sort((a, b) => (Number(a.zIndex) || 1) - (Number(b.zIndex) || 1));
          if (!active.length) return;
          // Prevent overlapping full-screen scenes from drawing on top of each other: keep only latest-started full-screen item
          const _fsActive = active.filter((it) => it && isFullFrameItem(it));
          if (_fsActive.length > 1) {
            const _topFs = _fsActive.reduce((best, cur) => (Number(cur.start || 0) >= Number(best.start || 0) ? cur : best));
            active = active.filter((it) => !isFullFrameItem(it) || it === _topFs);
          }

          for (const item of active) {
            const ov = dyn.overrides[item.id] || null;
            const localT = Math.max(0, globalT - item.start);
            const dur = Math.max(0.05, item.end - item.start);
            const op = ov && ov.opacity != null ? Math.max(0, Math.min(1, Number(ov.opacity))) : item.opacity;
            // Clean Framing Lock: never let stray fontSize (>4) or unrequested offset push full-screen art off-frame
            const rawSc = ov && ov.scale != null ? Number(ov.scale) : item.scale;
            const sc = (Number.isFinite(rawSc) && rawSc > 0.1 && rawSc <= 4) ? rawSc : 1;
            const hasManualPos = Boolean(ov && (typeof ov.xPct === "number" || typeof ov.yPct === "number"));
            const effX = (ov && typeof ov.xPct === "number") ? ov.xPct : item.x;
            const effY = (ov && typeof ov.yPct === "number") ? ov.yPct : item.y;
            const offX = (!item.isFullScreen || hasManualPos) ? (effX - item.x) * vw : 0;
            const offY = (!item.isFullScreen || hasManualPos) ? (effY - item.y) * vh : 0;
            const ax = (item.isFullScreen && !hasManualPos) ? vw * 0.5 : (item.anchorX * vw);
            const ay = (item.isFullScreen && !hasManualPos) ? vh * 0.5 : (item.anchorY * vh);
            const effParams = buildEffectiveParams(item, ov);

            ctx.save();
            // Clip cleanly to video stage rect (vx, vy, vw, vh) — identical in Preview & Export!
            ctx.beginPath();
            ctx.rect(vx, vy, vw, vh);
            ctx.clip();
            ctx.translate(vx, vy);
            ctx.globalAlpha *= op;
            if (offX !== 0 || offY !== 0 || Math.abs(sc - 1) > 0.001) {
              ctx.translate(ax + offX, ay + offY);
              ctx.scale(sc, sc);
              ctx.translate(-ax, -ay);
            }
            const safeMaxW = Math.max(24, vw * 0.88);
            const origFillText = ctx.fillText.bind(ctx);
            const origFillRect = ctx.fillRect.bind(ctx);
            const origStroke = ctx.stroke.bind(ctx);
            const _ovTextClr = (ov && ov.textColor) ? String(ov.textColor) : "";
            const _ovTitleClr = (ov && ov.titleColor) ? String(ov.titleColor) : "";
            const _ovSubClr = (ov && ov.subtitleColor) ? String(ov.subtitleColor) : "";
            const _ovLabelClr = (ov && ov.labelColor) ? String(ov.labelColor) : "";
            const _ovAnimClr = (ov && ov.animColor) ? String(ov.animColor) : "";
            const _ovBgClr = (ov && ov.bgColor) ? String(ov.bgColor) : "";
            const _titleHint = String(effParams.title || effParams.headline || effParams.heading || "").trim().toLowerCase();
            const _subHint = String(effParams.subtitle || effParams.sub || effParams.subhead || effParams.doseNote || effParams.kicker || "").trim().toLowerCase();
            const _lblHint = String(effParams.label || effParams.brand || "").trim().toLowerCase();
            const _parseFontPx = (fStr) => {
              const mm = String(fStr || "").match(/([0-9]+(?:\.[0-9]+)?)px/i);
              return mm ? parseFloat(mm[1]) : 14;
            };
            const _pickRoleColor = (txt, y) => {
              if (!_ovTitleClr && !_ovSubClr && !_ovLabelClr) return _ovTextClr;
              const s = String(txt || "").trim().toLowerCase();
              if (_titleHint && s && (s === _titleHint || _titleHint.includes(s) && s.length >= 3)) return _ovTitleClr || _ovTextClr;
              if (_subHint && s && (s === _subHint || _subHint.includes(s) && s.length >= 3)) return _ovSubClr || _ovTextClr;
              if (_lblHint && s && (s === _lblHint || _lblHint.includes(s) && s.length >= 3)) return _ovLabelClr || _ovTextClr;
              const px = _parseFontPx(ctx.font);
              const relPx = px / Math.max(120, Math.min(vw, vh));
              const isBold = /\b(600|700|800|900|bold)\b/i.test(String(ctx.font || ""));
              if ((relPx >= 0.072 || (isBold && y <= vh * 0.34)) && _ovTitleClr) return _ovTitleClr;
              if (relPx <= 0.048 && _ovLabelClr) return _ovLabelClr;
              if (_ovSubClr) return _ovSubClr;
              return _ovLabelClr || _ovTitleClr || _ovTextClr;
            };
            ctx.fillText = function (txt, x, y, maxW) {
              const _ff = window.__execActiveFontFamily;
              if (_ff && typeof ctx.font === "string") {
                const _px = _parseFontPx(ctx.font);
                const _isDisp = _px >= Math.max(26, Math.min(vw, vh) * 0.055);
                const _fam = _isDisp ? _ff.display : _ff.body;
                ctx.font = ctx.font.replace(/(\d+(?:\.\d+)?px)\s+.*$/i, `$1 "${_fam}", "Montserrat", "Inter", Arial, sans-serif`);
              } else if (typeof ctx.font === "string" && !/Montserrat|Inter|Roboto|Playfair|Bebas|Anton|Poppins/i.test(ctx.font)) {
                ctx.font = ctx.font.replace(/(?:system-ui|-apple-system|sans-serif)(\s*,\s*(?:system-ui|-apple-system|sans-serif))*/i, '"Montserrat", "Inter", "Roboto", "Helvetica Neue", Arial, sans-serif');
              }
              const mw = (typeof maxW === "number" && maxW > 0) ? Math.min(maxW, safeMaxW) : safeMaxW;
              const _roleClr = window.__execLockLayerColor ? "" : _pickRoleColor(txt, y);
              if (_roleClr) {
                const _prevFs = ctx.fillStyle;
                ctx.fillStyle = _roleClr;
                const _res = origFillText(txt, x, y, mw);
                ctx.fillStyle = _prevFs;
                return _res;
              }
              return origFillText(txt, x, y, mw);
            };
            if (_ovAnimClr && !window.__execLockLayerColor) {
              ctx.stroke = function () {
                const _prevSs = ctx.strokeStyle;
                ctx.strokeStyle = _ovAnimClr;
                const _res = origStroke.apply(ctx, arguments);
                ctx.strokeStyle = _prevSs;
                return _res;
              };
            }
            if (_ovBgClr) {
              ctx.fillRect = function (rx, ry, rw, rh) {
                if (rw >= vw * 0.85 && rh >= vh * 0.85) {
                  const _prevFs = ctx.fillStyle;
                  ctx.fillStyle = _ovBgClr;
                  const _res = origFillRect(rx, ry, rw, rh);
                  ctx.fillStyle = _prevFs;
                  return _res;
                }
                return origFillRect(rx, ry, rw, rh);
              };
            }
            try {
              if (effParams && typeof effParams === "object") {
                effParams._gfxStart = Number(item.start) || 0;
                effParams._gfxEnd = Number(item.end) || (effParams._gfxStart + dur);
              }
              const _layers = Array.isArray(item.layers) ? item.layers : (effParams && Array.isArray(effParams.layers) ? effParams.layers : null);
              window.__execActiveFontFamily = (ov && ov.fontFamilyObj) || (effParams && effParams.fontFamilyObj) || null;
              const _meta = {
                itemId: item.id,
                itemOv: ov,
                selectedLayerIdx: (window.__execSelectedLayer && window.__execSelectedLayer.itemId === item.id) ? window.__execSelectedLayer.idx : -1,
                showSel: Boolean(!window.__isExporting && window.__execLayerEditorOpen),
                recordHits: Boolean(!window.__isExporting),
              };
              window.__execTransparentSceneText = !isFullFrameItem(item);
              const _hasAdded = Boolean(ov && Array.isArray(ov.addedLayers) && ov.addedLayers.length);
              if ((_layers && _layers.length) || _hasAdded) {
                if (_layers && _layers.length) {
                  MGKit.renderLayers(ctx, localT, dur, vw, vh, _layers, effParams, _meta);
                } else {
                  const fn = compileCanvasFn(item);
                  if (fn) fn(ctx, localT, dur, vw, vh, effParams, MGKit, MGKit.assets);
                  else renderFallback(ctx, vw, vh, effParams);
                  MGKit.renderLayers(ctx, localT, dur, vw, vh, [], effParams, _meta);
                }
              } else {
                window.__execDynHitBoxes = [];
                const fn = compileCanvasFn(item);
                if (fn) {
                  fn(ctx, localT, dur, vw, vh, effParams, MGKit, MGKit.assets);
                } else {
                  renderFallback(ctx, vw, vh, effParams);
                }
              }
            } catch (err) {
              console.warn("DynamicEngine render error:", item.id, err);
              renderFallback(ctx, vw, vh, effParams);
            } finally {
              window.__execTransparentSceneText = false;
              ctx.fillText = origFillText;
              ctx.fillRect = origFillRect;
              ctx.stroke = origStroke;
              ctx.restore();
            }
          }
        }

        function ingestGfx(list, append) {
          const arr = Array.isArray(list) ? list : [];
          if (!append) {
            dyn.gfxList = [];
            dyn.compiled.clear();
          }
          const normalized = arr.filter((g) => g && typeof g === "object").map((g, i) => normalizeItem(g, dyn.gfxList.length + i));
          dyn.gfxList.push(...normalized);
          saveDynState();
          updateFabVisibility();
          // Mirror lightweight markers into state.popupCues for timeline visibility (skipped inside drawPopups)
          if (typeof state !== "undefined" && Array.isArray(state.popupCues)) {
            if (!append) state.popupCues = state.popupCues.filter((p) => !p || !p.isDynamicGfx);
            normalized.forEach((it) => {
              state.popupCues.push({
                start: it.start,
                end: it.end,
                title: it.name,
                text: it.name,
                style: "badge",
                isDynamicGfx: true,
                dynamicGfxId: it.id,
                track: it.zIndex,
                opacity: 1,
              });
            });
          }
        }

        function populateInspector() {
          const sel = document.getElementById("dynGfxSelect");
          if (!sel) return;
          sel.innerHTML = "";
          dyn.gfxList.forEach((it, i) => {
            const opt = document.createElement("option");
            opt.value = it.id;
            opt.textContent = `#${i + 1} · ${it.name} (${it.start.toFixed(1)}s–${it.end.toFixed(1)}s)`;
            sel.appendChild(opt);
          });
          syncInspectorFields();
        }
        function getSelectedItem() {
          const sel = document.getElementById("dynGfxSelect");
          if (!sel) return null;
          return dyn.gfxList.find((it) => it.id === sel.value) || dyn.gfxList[0] || null;
        }
        function syncInspectorFields() {
          const it = getSelectedItem();
          if (!it) return;
          const ov = dyn.overrides[it.id] || {};
          const sc = ov.scale != null ? Number(ov.scale) : it.scale;
          const _rx = ov.xPct != null ? Number(ov.xPct) : Number(it.x);
          const _ry = ov.yPct != null ? Number(ov.yPct) : Number(it.y);
          const xp = Math.round((Number.isFinite(_rx) ? _rx : 0.5) * 100);
          const yp = Math.round((Number.isFinite(_ry) ? _ry : 0.5) * 100);
          const op = ov.opacity != null ? Number(ov.opacity) : it.opacity;
          const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
          const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
          setVal("dynParamLabel", ov.label != null ? ov.label : (it.params.headline || it.params.title || it.params.heading || it.params.label || it.params.brand || ""));
          setVal("dynParamSub", ov.subtitle != null ? ov.subtitle : (it.params.subtitle || it.params.sub || it.params.doseNote || ""));
          setVal("dynParamAccent", ov.accent || it.params.accent || it.params.accentColor || it.params.primary || "#38bdf8");
          setVal("dynParamTextClr", ov.textColor || it.params.textColor || it.params.fg || "#ffffff");
          setVal("dynParamBgClr", ov.bgColor || it.params.bgColor || it.params.bg || "#111318");
          setVal("dynParamScale", sc); setTxt("dynParamScaleLbl", sc.toFixed(2) + "x");
          setVal("dynParamX", xp); setTxt("dynParamXLbl", xp + "%");
          setVal("dynParamY", yp); setTxt("dynParamYLbl", yp + "%");
          setVal("dynParamOp", op); setTxt("dynParamOpLbl", Math.round(op * 100) + "%");
          const _shOff = (typeof it._origStart === "number") ? (it.start - it._origStart) : 0;
          setTxt("dynShiftReadout", (_shOff >= 0 ? "+" : "") + _shOff.toFixed(2) + "s");
        }
        function _refreshDynPreview(fallbackT) {
          const fn = (typeof renderOverlayAt === "function") ? renderOverlayAt : window.renderOverlayAt;
          const vid = (typeof mainVideo !== "undefined" && mainVideo) ? mainVideo : window._mainVideoEl;
          if (typeof fn === "function") {
            fn(vid ? (vid.currentTime || fallbackT || 0) : (fallbackT || 0));
          }
        }
        function applyInspectorEdit(patch) {
          const it = getSelectedItem();
          if (!it) return;
          dyn.overrides[it.id] = Object.assign({}, dyn.overrides[it.id] || {}, patch);
          saveDynState();
          _refreshDynPreview(0);
        }

        const wire = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
        wire("openDynamicParamsBtn", "click", () => {
          populateInspector();
          const w = document.getElementById("winDynamicParams");
          if (w) w.classList.add("open");
        });
        wire("closeDynamicParamsBtn", "click", () => {
          const w = document.getElementById("winDynamicParams");
          if (w) w.classList.remove("open");
        });
        wire("dynParamDoneBtn", "click", () => {
          const w = document.getElementById("winDynamicParams");
          if (w) w.classList.remove("open");
        });
        wire("dynGfxSelect", "change", syncInspectorFields);
        wire("dynParamLabel", "input", (e) => applyInspectorEdit({ label: e.target.value }));
        wire("dynParamSub", "input", (e) => applyInspectorEdit({ subtitle: e.target.value }));
        wire("dynParamAccent", "input", (e) => applyInspectorEdit({ accent: e.target.value }));
        wire("dynParamAccent", "change", (e) => applyInspectorEdit({ accent: e.target.value }));
        wire("dynParamTextClr", "input", (e) => applyInspectorEdit({ textColor: e.target.value }));
        wire("dynParamTextClr", "change", (e) => applyInspectorEdit({ textColor: e.target.value }));
        wire("dynParamBgClr", "input", (e) => applyInspectorEdit({ bgColor: e.target.value }));
        wire("dynParamBgClr", "change", (e) => applyInspectorEdit({ bgColor: e.target.value }));
        wire("dynParamScale", "input", (e) => {
          const v = parseFloat(e.target.value) || 1;
          const l = document.getElementById("dynParamScaleLbl"); if (l) l.textContent = v.toFixed(2) + "x";
          applyInspectorEdit({ scale: v });
        });
        wire("dynParamX", "input", (e) => {
          const _vx = parseFloat(e.target.value); const v = Number.isFinite(_vx) ? _vx : 50;
          const l = document.getElementById("dynParamXLbl"); if (l) l.textContent = Math.round(v) + "%";
          applyInspectorEdit({ xPct: v / 100 });
        });
        wire("dynParamY", "input", (e) => {
          const _vy = parseFloat(e.target.value); const v = Number.isFinite(_vy) ? _vy : 50;
          const l = document.getElementById("dynParamYLbl"); if (l) l.textContent = Math.round(v) + "%";
          applyInspectorEdit({ yPct: v / 100 });
        });
        wire("dynParamOp", "input", (e) => {
          const v = parseFloat(e.target.value);
          const l = document.getElementById("dynParamOpLbl"); if (l) l.textContent = Math.round((Number.isFinite(v) ? v : 1) * 100) + "%";
          applyInspectorEdit({ opacity: Number.isFinite(v) ? v : 1 });
        });
        const _shiftSelectedGfx = (delta, reset) => {
          const it = getSelectedItem();
          if (!it) return;
          if (typeof it._origStart !== "number") it._origStart = it.start;
          if (typeof it._origEnd !== "number") it._origEnd = it.end;
          const durG = Math.max(0.1, it._origEnd - it._origStart);
          const nextS = reset ? it._origStart : Math.max(0, Number((it.start + delta).toFixed(2)));
          const nextE = reset ? it._origEnd : Number((nextS + durG).toFixed(2));
          it.start = nextS;
          it.end = nextE;
          if (typeof state !== "undefined" && Array.isArray(state.popupCues)) {
            const pc = state.popupCues.find((p) => p && p.isDynamicGfx && p.dynamicGfxId === it.id);
            if (pc) { pc.start = nextS; pc.end = nextE; }
          }
          const ro = document.getElementById("dynShiftReadout");
          if (ro) {
            const off = nextS - it._origStart;
            ro.textContent = (off >= 0 ? "+" : "") + off.toFixed(2) + "s";
          }
          saveDynState();
          const tlFn = (typeof renderTimeline === "function") ? renderTimeline : window.renderTimeline;
          if (typeof tlFn === "function") tlFn();
          _refreshDynPreview(nextS);
          if (typeof showToast === "function") showToast(reset ? "Timing reset to original ✓" : `GFX shifted to ${nextS.toFixed(2)}s–${nextE.toFixed(2)}s ✓`);
        };
        document.addEventListener("click", (ev) => {
          const btn = ev.target && ev.target.closest ? ev.target.closest("#dynShiftM05,#dynShiftM01,#dynShiftP01,#dynShiftP05,#dynShiftRst") : null;
          if (!btn) return;
          ev.preventDefault();
          const id = btn.id;
          if (id === "dynShiftM05") _shiftSelectedGfx(-0.5, false);
          else if (id === "dynShiftM01") _shiftSelectedGfx(-0.1, false);
          else if (id === "dynShiftP01") _shiftSelectedGfx(0.1, false);
          else if (id === "dynShiftP05") _shiftSelectedGfx(0.5, false);
          else if (id === "dynShiftRst") _shiftSelectedGfx(0, true);
        });
        wire("dynSwapArgsBtn", "click", () => {
          const it = getSelectedItem();
          if (!it) return;
          const prev = Boolean(dyn.overrides[it.id] && dyn.overrides[it.id].swapArgs);
          dyn.overrides[it.id] = Object.assign({}, dyn.overrides[it.id] || {}, { swapArgs: !prev });
          dyn.compiled.delete(it.id);
          saveDynState();
          _refreshDynPreview(0);
          if (typeof showToast === "function") showToast(!prev ? "Swapped canvas args (w/h/t) ✓" : "Restored default canvas args ✓");
        });
        wire("dynParamResetBtn", "click", () => {
          const it = getSelectedItem();
          if (!it) return;
          delete dyn.overrides[it.id];
          saveDynState();
          syncInspectorFields();
          _refreshDynPreview(0);
        });

        loadDynState();
        updateFabVisibility();

        // ===============================================================
        // Per-Layer Single-Element Editor (Tap-to-Select + Drag + Panel)
        // ===============================================================
        function _getItemById(itemId) {
          return dyn.gfxList.find((it) => it.id === itemId) || null;
        }
        function _getItemBaseLayers(it) {
          if (!it) return [];
          if (Array.isArray(it.layers)) return it.layers;
          if (it.params && Array.isArray(it.params.layers)) return it.params.layers;
          return [];
        }
        function _ensureItemOv(itemId) {
          if (!dyn.overrides[itemId] || typeof dyn.overrides[itemId] !== "object") {
            dyn.overrides[itemId] = {};
          }
          const ov = dyn.overrides[itemId];
          if (!ov.layers || typeof ov.layers !== "object") ov.layers = {};
          if (!Array.isArray(ov.addedLayers)) ov.addedLayers = [];
          return ov;
        }
        function getLayersForItem(itemId) {
          const it = _getItemById(itemId);
          if (!it) return [];
          return MGKit.mergeEditableLayers(_getItemBaseLayers(it), dyn.overrides[itemId] || null);
        }
        function updateLayerOverride(itemId, idx, patch) {
          const it = _getItemById(itemId);
          if (!it) return false;
          const ov = _ensureItemOv(itemId);
          ov.layers[idx] = Object.assign({}, ov.layers[idx] || {}, patch);
          saveDynState();
          _refreshDynPreview(it.start + 0.5);
          return true;
        }
        function resetLayerOverride(itemId, idx) {
          const ov = dyn.overrides[itemId];
          if (!ov || !ov.layers) return false;
          delete ov.layers[idx];
          saveDynState();
          const it = _getItemById(itemId);
          _refreshDynPreview(it ? it.start + 0.5 : 0);
          return true;
        }
        function addManualLayer(itemId, layerObj) {
          const it = _getItemById(itemId);
          if (!it || !layerObj || typeof layerObj !== "object") return -1;
          const ov = _ensureItemOv(itemId);
          const newIdx = 1000 + ov.addedLayers.length;
          ov.addedLayers.push(Object.assign({}, layerObj));
          if (Array.isArray(ov.layerOrder)) ov.layerOrder.push(newIdx);
          window.__execSelectedLayer = { itemId, idx: newIdx };
          saveDynState();
          _refreshDynPreview(it.start + 0.5);
          return newIdx;
        }
        function deleteLayer(itemId, idx) {
          const it = _getItemById(itemId);
          if (!it) return false;
          const ov = _ensureItemOv(itemId);
          if (idx >= 1000) {
            const pos = idx - 1000;
            if (pos >= 0 && pos < ov.addedLayers.length) {
              ov.addedLayers[pos] = Object.assign({}, ov.addedLayers[pos], { hidden: true });
            }
          }
          ov.layers[idx] = Object.assign({}, ov.layers[idx] || {}, { hidden: true });
          saveDynState();
          _refreshDynPreview(it.start + 0.5);
          return true;
        }
        const PRO_PALETTES = [
          { name: "Editorial Teal", bgColor: "#061519", cardBg: "#0b242a", highlightColor: "#2dd4bf", secondaryAccent: "#facc15", textColor: "#f8fafc" },
          { name: "Apple Obsidian", bgColor: "#09090b", cardBg: "#18181b", highlightColor: "#38bdf8", secondaryAccent: "#a78bfa", textColor: "#fafafa" },
          { name: "Warm Ivory", bgColor: "#faf7f2", cardBg: "#ffffff", highlightColor: "#0f766e", secondaryAccent: "#d97706", textColor: "#1e293b" },
          { name: "Magnates Gold", bgColor: "#0b0f14", cardBg: "#151c24", highlightColor: "#eab308", secondaryAccent: "#38bdf8", textColor: "#f8fafc" },
          { name: "Clean Medical", bgColor: "#071821", cardBg: "#0e2a38", highlightColor: "#34d399", secondaryAccent: "#60a5fa", textColor: "#f1f5f9" },
          { name: "Midnight Indigo", bgColor: "#0b1026", cardBg: "#161e42", highlightColor: "#818cf8", secondaryAccent: "#22d3ee", textColor: "#eef2ff" },
          { name: "Crimson Doc", bgColor: "#14090c", cardBg: "#241117", highlightColor: "#fb7185", secondaryAccent: "#fbbf24", textColor: "#fff1f2" },
          { name: "Forest Sage", bgColor: "#0a1612", cardBg: "#122620", highlightColor: "#4ade80", secondaryAccent: "#fde047", textColor: "#f0fdf4" },
        ];
        function applyColorFamily(itemId, hue, ruleName, mode) {
          const it = _getItemById(itemId);
          if (!it) return null;
          const f = MGKit.generateColorFamily(hue, ruleName, mode);
          const ov = _ensureItemOv(itemId);
          ov.bgColor = f.bgColor;
          ov.animColor = f.animColor;
          ov.accent = f.highlightColor;
          ov.titleColor = f.titleColor;
          ov.subtitleColor = f.subtitleColor;
          ov.labelColor = f.labelColor;
          ov.textColor = f.textColor;
          ov.colorFamily = { hue: f.hue, rule: f.rule, mode: f.mode };
          if (!it.params || typeof it.params !== "object") it.params = {};
          Object.assign(it.params, {
            bgColor: f.bgColor,
            cardBg: f.cardBg,
            animColor: f.animColor,
            accent: f.highlightColor,
            highlightColor: f.highlightColor,
            secondaryAccent: f.secondaryAccent,
            titleColor: f.titleColor,
            subtitleColor: f.subtitleColor,
            labelColor: f.labelColor,
            textColor: f.textColor,
          });
          // Force ALL unlocked layers (including meshbg colorA/colorB & hardcoded L.color) to adopt the new family!
          const _baseL = _getItemBaseLayers(it);
          if (!ov.layers || typeof ov.layers !== "object") ov.layers = {};
          for (let li = 0; li < _baseL.length; li++) {
            const bl = _baseL[li];
            if (!bl || typeof bl !== "object") continue;
            const lOv = ov.layers[li] || {};
            if (lOv.lockColor) continue;
            const tp = String(bl.type || "").toLowerCase();
            if (tp === "meshbg" || tp === "bg") {
              ov.layers[li] = Object.assign({}, lOv, { bgColor: f.bgColor, colorA: f.animColor, colorB: f.labelColor });
            } else {
              const roleClr = (tp === "kicker" || tp === "label" || tp === "badge" || tp === "counter" || tp === "timeline" || tp === "bars" || tp === "ring" || tp === "connector")
                ? f.labelColor
                : ((tp === "subtitle" || tp === "sub") ? f.subtitleColor : f.titleColor);
              ov.layers[li] = Object.assign({}, lOv, { color: roleClr, textColor: roleClr });
            }
          }
          saveDynState();
          syncInspectorFields();
          _refreshDynPreview(it.start + 0.5);
          return f;
        }
        function _ensureGoogleFontLoaded(fontName, onDone) {
          const nm = String(fontName || "").trim();
          if (!nm) return;
          try {
            if (typeof document !== "undefined" && document.head) {
              const linkId = "gf-" + nm.toLowerCase().replace(/[^a-z0-9]+/g, "-");
              if (!document.getElementById(linkId)) {
                const l = document.createElement("link");
                l.id = linkId;
                l.rel = "stylesheet";
                l.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(nm).replace(/%20/g, "+") + ":wght@400;600;700;800&display=swap";
                document.head.appendChild(l);
              }
            }
            if (typeof document !== "undefined" && document.fonts && typeof document.fonts.load === "function") {
              Promise.all([
                document.fonts.load(`800 32px "${nm}"`).catch(() => null),
                document.fonts.load(`600 20px "${nm}"`).catch(() => null),
              ]).then(() => { if (typeof onDone === "function") onDone(); });
            }
          } catch {}
        }
        function applyCustomFonts(itemId, displayFont, bodyFont) {
          const it = _getItemById(itemId);
          if (!it) return false;
          const fam = { id: "custom", name: `${displayFont} / ${bodyFont}`, display: String(displayFont || "Montserrat"), body: String(bodyFont || "Inter") };
          const ov = _ensureItemOv(itemId);
          ov.fontFamilyObj = fam;
          if (!it.params || typeof it.params !== "object") it.params = {};
          it.params.fontFamilyObj = fam;
          it.params.displayFont = fam.display;
          it.params.font = fam.body;
          saveDynState();
          _refreshDynPreview(it.start + 0.5);
          _ensureGoogleFontLoaded(fam.display, () => _refreshDynPreview(it.start + 0.5));
          _ensureGoogleFontLoaded(fam.body, () => _refreshDynPreview(it.start + 0.5));
          return fam;
        }
        function applyFontFamily(itemId, famId) {
          const fam = MGKit.FONT_FAMILIES.find((x) => x.id === famId) || MGKit.FONT_FAMILIES[0];
          const res = applyCustomFonts(itemId, fam.display, fam.body);
          if (res) { res.id = fam.id; res.name = fam.name; }
          return res;
        }
        function applyProPalette(itemId, palIdx) {
          const presets = [
            [185, "Analogous", "dark"], [210, "Monochromatic", "dark"], [42, "Monochromatic", "light"],
            [45, "Complementary", "dark"], [165, "Analogous", "dark"], [235, "Split-Comp", "dark"],
            [350, "Split-Comp", "dark"], [135, "Analogous", "dark"],
          ];
          const pr = presets[Number(palIdx) % presets.length] || presets[0];
          return applyColorFamily(itemId, pr[0], pr[1], pr[2]);
        }
        function moveLayerOrder(itemId, idx, dir) {
          const it = _getItemById(itemId);
          if (!it) return false;
          const ov = _ensureItemOv(itemId);
          const cur = getLayersForItem(itemId).map((e) => e.idx);
          const pos = cur.indexOf(idx);
          if (pos === -1) return false;
          if (dir === "front") {
            cur.splice(pos, 1);
            cur.push(idx);
          } else if (dir === "back") {
            cur.splice(pos, 1);
            cur.unshift(idx);
          } else {
            const nextPos = pos + (dir < 0 ? -1 : 1);
            if (nextPos < 0 || nextPos >= cur.length) return false;
            const tmp = cur[pos]; cur[pos] = cur[nextPos]; cur[nextPos] = tmp;
          }
          ov.layerOrder = cur;
          saveDynState();
          _refreshDynPreview(it.start + 0.5);
          return true;
        }
        function hitTestCanvas(nx, ny) {
          const boxes = Array.isArray(window.__execDynHitBoxes) ? window.__execDynHitBoxes : [];
          for (let i = boxes.length - 1; i >= 0; i--) {
            const hb = boxes[i];
            if (!hb || !hb.box || hb.box.isBackdrop) continue;
            if (nx >= hb.box.x1 && nx <= hb.box.x2 && ny >= hb.box.y1 && ny <= hb.box.y2) {
              return hb;
            }
          }
          return null;
        }
        function selectLayer(itemId, idx) {
          window.__execSelectedLayer = { itemId, idx };
          if (typeof _renderLayerEditorUI === "function") _renderLayerEditorUI();
          const it = _getItemById(itemId);
          _refreshDynPreview(it ? it.start + 0.5 : 0);
        }

        function _mkEl(tag, styles, textContent) {
          const el = document.createElement(tag);
          if (styles) Object.assign(el.style, styles);
          if (textContent != null) el.textContent = textContent;
          return el;
        }
        function _layerShortLabel(entry, pos) {
          const L = entry.data || {};
          const tp = String(L.type || "layer").toLowerCase();
          if (tp === "media" || tp === "image" || tp === "png") return `${pos + 1}. PNG #${L.brollIndex != null ? L.brollIndex : "?"}`;
          if (tp === "lottie") return `${pos + 1}. ${L.lottieId || L.assetId || "lottie_1"}`;
          if (L.text) return `${pos + 1}. "${String(L.text).slice(0, 12)}"`;
          return `${pos + 1}. ${tp}`;
        }
        let _layerPanelHost = null;
        let _activeEditorTab = "layers"; // "layers" | "edit" | "style"
        function _renderLayerEditorUI() {
          const win = document.getElementById("winDynamicParams");
          if (!win) return;
          if (!_layerPanelHost) {
            _layerPanelHost = _mkEl("div", {
              marginTop: "0px",
              padding: "10px",
              borderRadius: "10px",
              background: "rgba(15,23,42,0.86)",
              border: "1px solid rgba(45,212,191,0.38)",
              color: "#f1f5f9",
              fontSize: "12px",
            });
            _layerPanelHost.id = "dynLayerEditorHost";
            const slot = document.getElementById("dynLayerEditorSlot");
            const scrollBody = document.getElementById("dynScrollBody");
            if (slot) slot.appendChild(_layerPanelHost);
            else if (scrollBody) scrollBody.insertBefore(_layerPanelHost, scrollBody.firstChild);
            else win.appendChild(_layerPanelHost);
          }
          _layerPanelHost.textContent = "";
          const it = getSelectedItem();
          if (!it) return;

          // Clean 3-Tab Bar: Layers | Edit | Style
          const tabBar = _mkEl("div", { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px", marginBottom: "10px" });
          const mkTab = (id, label) => {
            const active = _activeEditorTab === id;
            const b = _mkEl("button", {
              padding: "7px 4px", borderRadius: "8px", fontSize: "11.5px", fontWeight: "700", cursor: "pointer",
              border: active ? "1px solid #2dd4bf" : "1px solid rgba(148,163,184,0.28)",
              background: active ? "rgba(45,212,191,0.22)" : "rgba(30,41,59,0.7)",
              color: active ? "#f0fdfa" : "#cbd5e1",
            }, label);
            b.addEventListener("click", (ev) => {
              ev.preventDefault();
              _activeEditorTab = id;
              _renderLayerEditorUI();
            });
            tabBar.appendChild(b);
          };
          mkTab("layers", "Layers");
          mkTab("edit", "Edit");
          mkTab("style", "Style");
          _layerPanelHost.appendChild(tabBar);

          const baseLayers = _getItemBaseLayers(it);
          const entries = getLayersForItem(it.id);

          // Ensure a valid layer is selected
          if (!window.__execSelectedLayer || window.__execSelectedLayer.itemId !== it.id || !entries.some((e) => e.idx === window.__execSelectedLayer.idx)) {
            const firstVisible = entries.slice().reverse().find((e) => !e.hidden) || entries[entries.length - 1];
            if (firstVisible) window.__execSelectedLayer = { itemId: it.id, idx: firstVisible.idx };
          }
          const selIdx = window.__execSelectedLayer ? window.__execSelectedLayer.idx : -1;
          const cur = entries.find((e) => e.idx === selIdx) || null;

          // ---------------- TAB 1: LAYERS ----------------
          if (_activeEditorTab === "layers") {
            const addRow = _mkEl("div", { display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "5px", marginBottom: "10px" });
            const addTypes = [
              { lbl: "+Text", obj: { type: "kinetic", text: "NEW TEXT", x: 0.5, y: 0.5, w: 0.6, delay: 0.1, dur: 0.6 } },
              { lbl: "+Badge", obj: { type: "badge", text: "NEW BADGE", x: 0.5, y: 0.22, delay: 0.1, dur: 0.5 } },
              { lbl: "+PNG", obj: { type: "media", brollIndex: 1, cutout: true, x: 0.5, y: 0.52, w: 0.34, h: 0.42, delay: 0.1, dur: 0.6 } },
              { lbl: "+Lottie", obj: { type: "lottie", lottieId: "lottie_1", x: 0.5, y: 0.5, w: 0.32, h: 0.32, speed: 1, loop: true, color: "", delay: 0, dur: 0.5 } },
            ];
            for (const at of addTypes) {
              const b = _mkEl("button", { padding: "6px 2px", fontSize: "11px", fontWeight: "600", borderRadius: "7px", border: "1px solid rgba(45,212,191,0.48)", background: "rgba(45,212,191,0.14)", color: "#e2e8f0", cursor: "pointer" }, at.lbl);
              b.addEventListener("click", (e) => {
                e.preventDefault();
                addManualLayer(it.id, at.obj);
                _renderLayerEditorUI();
              });
              addRow.appendChild(b);
            }
            _layerPanelHost.appendChild(addRow);

            if (!baseLayers.length && !entries.length) {
              _layerPanelHost.appendChild(_mkEl("div", { fontSize: "11px", color: "#fbbf24", lineHeight: "1.45" }, "Ye scene raw JS (customCanvasJs) se bana hai. Single-element edit ke liye AI se layers[] mode mein banwayein, ya upar +Text / +Badge / +PNG / +Lottie jodein."));
              return;
            }

            const stackBox = _mkEl("div", { display: "flex", flexDirection: "column", gap: "6px", maxHeight: "260px", overflowY: "auto", paddingRight: "2px" });
            stackBox.appendChild(_mkEl("div", { fontSize: "10.5px", color: "#94a3b8" }, "Upar = Front  |  Neeche = Back (tap name → Edit)"));
            for (let i = entries.length - 1; i >= 0; i--) {
              const entry = entries[i];
              const active = entry.idx === selIdx;
              const row = _mkEl("div", {
                display: "flex", alignItems: "center", gap: "5px",
                padding: "6px 8px", borderRadius: "8px",
                border: active ? "1px solid #2dd4bf" : "1px solid rgba(148,163,184,0.24)",
                background: active ? "rgba(45,212,191,0.18)" : "rgba(30,41,59,0.7)",
                opacity: entry.hidden ? "0.55" : "1",
              });
              const nameBtn = _mkEl("button", {
                flex: "1", textAlign: "left", background: "transparent", border: "none",
                color: entry.hidden ? "#94a3b8" : "#f8fafc", fontSize: "11.5px", fontWeight: active ? "700" : "500",
                cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "3px 0",
              }, _layerShortLabel(entry, i));
              nameBtn.addEventListener("click", (ev) => { ev.preventDefault(); selectLayer(it.id, entry.idx); });
              const miniStyle = { minWidth: "30px", height: "30px", padding: "0 6px", fontSize: "11px", borderRadius: "6px", border: "1px solid rgba(148,163,184,0.32)", background: "rgba(15,23,42,0.92)", color: "#e2e8f0", cursor: "pointer" };
              const upB = _mkEl("button", miniStyle, "▲");
              upB.addEventListener("click", (ev) => { ev.preventDefault(); moveLayerOrder(it.id, entry.idx, 1); _renderLayerEditorUI(); });
              const dnB = _mkEl("button", miniStyle, "▼");
              dnB.addEventListener("click", (ev) => { ev.preventDefault(); moveLayerOrder(it.id, entry.idx, -1); _renderLayerEditorUI(); });
              const eyeB = _mkEl("button", miniStyle, entry.hidden ? "Show" : "Hide");
              eyeB.addEventListener("click", (ev) => { ev.preventDefault(); updateLayerOverride(it.id, entry.idx, { hidden: !entry.hidden }); _renderLayerEditorUI(); });
              row.appendChild(nameBtn); row.appendChild(upB); row.appendChild(dnB); row.appendChild(eyeB);
              stackBox.appendChild(row);
            }
            _layerPanelHost.appendChild(stackBox);

            if (cur) {
              const acts = _mkEl("div", { display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "5px", marginTop: "10px" });
              const mkAct = (txt, fn) => {
                const b = _mkEl("button", { padding: "6px 4px", fontSize: "11px", fontWeight: "600", borderRadius: "7px", border: "1px solid rgba(148,163,184,0.32)", background: "rgba(30,41,59,0.92)", color: "#e2e8f0", cursor: "pointer" }, txt);
                b.addEventListener("click", (ev) => { ev.preventDefault(); fn(); _renderLayerEditorUI(); });
                acts.appendChild(b);
              };
              mkAct("To Front", () => moveLayerOrder(it.id, cur.idx, "front"));
              mkAct("To Back", () => moveLayerOrder(it.id, cur.idx, "back"));
              mkAct("Reset", () => resetLayerOverride(it.id, cur.idx));
              mkAct("Del", () => deleteLayer(it.id, cur.idx));
              _layerPanelHost.appendChild(acts);
            }
            return;
          }

          // ---------------- TAB 3: STYLE (UNLIMITED COLOR FAMILY + FONT FAMILY) ----------------
          if (_activeEditorTab === "style") {
            const ovCur = (dyn.overrides[it.id] && dyn.overrides[it.id].colorFamily) || { hue: 185, rule: "Analogous", mode: "dark" };
            let fHue = Number(ovCur.hue) || 185;
            let fRule = ovCur.rule || "Analogous";
            let fMode = ovCur.mode || "dark";

            const cfBox = _mkEl("div", { padding: "10px", borderRadius: "9px", background: "rgba(30,41,59,0.6)", border: "1px solid rgba(45,212,191,0.3)", marginBottom: "10px" });
            cfBox.appendChild(_mkEl("div", { fontSize: "11px", fontWeight: "700", color: "#2dd4bf", marginBottom: "6px" }, "Unlimited Color Family (Rule-Based)"));

            const prev = MGKit.generateColorFamily(fHue, fRule, fMode);
            const strip = _mkEl("div", { display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: "4px", marginBottom: "8px" });
            [prev.bgColor, prev.cardBg, prev.animColor, prev.secondaryAccent, prev.titleColor].forEach((hex) => {
              strip.appendChild(_mkEl("div", { height: "22px", borderRadius: "5px", background: hex, border: "1px solid rgba(255,255,255,0.22)" }));
            });
            cfBox.appendChild(strip);

            const hRow = _mkEl("div", { display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" });
            const hLbl = _mkEl("span", { fontSize: "11px", width: "58px", color: "#e2e8f0" }, `Hue ${Math.round(fHue)}°`);
            const hInp = _mkEl("input", { flex: "1", height: "26px", touchAction: "pan-y" });
            hInp.type = "range"; hInp.min = "0"; hInp.max = "359"; hInp.step = "1"; hInp.value = String(fHue);
            hInp.addEventListener("input", () => {
              fHue = Number(hInp.value);
              hLbl.textContent = `Hue ${Math.round(fHue)}°`;
              applyColorFamily(it.id, fHue, fRule, fMode);
            });
            hInp.addEventListener("change", () => _renderLayerEditorUI());
            hRow.appendChild(hLbl); hRow.appendChild(hInp);
            cfBox.appendChild(hRow);

            const rRow = _mkEl("div", { display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "8px" });
            MGKit.HARMONY_RULES.forEach((rn) => {
              const act = fRule === rn;
              const rb = _mkEl("button", {
                padding: "4px 7px", fontSize: "10px", fontWeight: "600", borderRadius: "6px", cursor: "pointer",
                border: act ? "1px solid #2dd4bf" : "1px solid rgba(148,163,184,0.3)",
                background: act ? "rgba(45,212,191,0.24)" : "rgba(15,23,42,0.8)", color: "#f8fafc",
              }, rn);
              rb.addEventListener("click", (ev) => { ev.preventDefault(); applyColorFamily(it.id, fHue, rn, fMode); _renderLayerEditorUI(); });
              rRow.appendChild(rb);
            });
            cfBox.appendChild(rRow);

            const actRow = _mkEl("div", { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" });
            const modeBtn = _mkEl("button", { padding: "6px", fontSize: "11px", fontWeight: "700", borderRadius: "7px", border: "1px solid rgba(148,163,184,0.35)", background: "rgba(15,23,42,0.92)", color: "#f8fafc", cursor: "pointer" }, fMode === "dark" ? "Mode: Dark" : "Mode: Light");
            modeBtn.addEventListener("click", (ev) => { ev.preventDefault(); applyColorFamily(it.id, fHue, fRule, fMode === "dark" ? "light" : "dark"); _renderLayerEditorUI(); });
            const nextBtn = _mkEl("button", { padding: "6px", fontSize: "11px", fontWeight: "700", borderRadius: "7px", border: "1px solid #2dd4bf", background: "rgba(45,212,191,0.22)", color: "#f0fdfa", cursor: "pointer" }, "↻ Next Family");
            nextBtn.addEventListener("click", (ev) => { ev.preventDefault(); applyColorFamily(it.id, (fHue + 36) % 360, fRule, fMode); _renderLayerEditorUI(); });
            actRow.appendChild(modeBtn); actRow.appendChild(nextBtn);
            cfBox.appendChild(actRow);
            _layerPanelHost.appendChild(cfBox);

            const curFam = ((dyn.overrides[it.id] && dyn.overrides[it.id].fontFamilyObj) || MGKit.FONT_FAMILIES[0]);
            const ffBox = _mkEl("div", { padding: "10px", borderRadius: "9px", background: "rgba(30,41,59,0.6)", border: "1px solid rgba(148,163,184,0.24)" });
            ffBox.appendChild(_mkEl("div", { fontSize: "11px", fontWeight: "700", color: "#38bdf8", marginBottom: "6px" }, "Text Family (All 31 App Fonts + Online):"));

            // Display & Body dropdowns with ALL 31 app fonts
            const mkFontSel = (lbl, curVal, onPick) => {
              const row = _mkEl("div", { display: "flex", alignItems: "center", gap: "6px", marginBottom: "6px" });
              row.appendChild(_mkEl("span", { fontSize: "10.5px", width: "52px", color: "#cbd5e1", flexShrink: "0" }, lbl));
              const sel = _mkEl("select", { flex: "1", padding: "5px 6px", borderRadius: "6px", background: "#0f172a", color: "#f8fafc", border: "1px solid rgba(56,189,248,0.4)", fontSize: "11.5px" });
              MGKit.ALL_APP_FONTS.forEach((fn) => {
                const o = document.createElement("option");
                o.value = fn; o.textContent = fn;
                if (fn === curVal) o.selected = true;
                sel.appendChild(o);
              });
              sel.addEventListener("change", () => onPick(sel.value));
              row.appendChild(sel);
              return row;
            };
            ffBox.appendChild(mkFontSel("Title:", curFam.display, (fn) => { applyCustomFonts(it.id, fn, curFam.body); _renderLayerEditorUI(); }));
            ffBox.appendChild(mkFontSel("Body:", curFam.body, (fn) => { applyCustomFonts(it.id, curFam.display, fn); _renderLayerEditorUI(); }));

            // Online custom Google Font loader input
            const onlineRow = _mkEl("div", { display: "flex", gap: "5px", marginBottom: "8px" });
            const gfInp = _mkEl("input", { flex: "1", padding: "5px 7px", borderRadius: "6px", border: "1px solid rgba(148,163,184,0.35)", background: "#020617", color: "#f8fafc", fontSize: "11px" });
            gfInp.type = "text"; gfInp.placeholder = "Any Google Font (e.g. Barlow Condensed)";
            const gfBtn = _mkEl("button", { padding: "5px 9px", fontSize: "11px", fontWeight: "700", borderRadius: "6px", border: "1px solid #38bdf8", background: "rgba(56,189,248,0.22)", color: "#e0f2fe", cursor: "pointer" }, "Load");
            gfBtn.addEventListener("click", (ev) => {
              ev.preventDefault();
              const nm = gfInp.value.trim();
              if (!nm) return;
              applyCustomFonts(it.id, nm, curFam.body);
              if (typeof window.showToast === "function") window.showToast(`Loading font: ${nm}...`);
            });
            onlineRow.appendChild(gfInp); onlineRow.appendChild(gfBtn);
            ffBox.appendChild(onlineRow);

            // Quick Pro Pairings Grid
            const ffGrid = _mkEl("div", { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "5px" });
            MGKit.FONT_FAMILIES.forEach((fm) => {
              const act = curFam.id === fm.id;
              const fb = _mkEl("button", {
                padding: "6px 5px", fontSize: "10.5px", fontWeight: "700", borderRadius: "7px", cursor: "pointer",
                border: act ? "1px solid #38bdf8" : "1px solid rgba(148,163,184,0.26)",
                background: act ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.85)", color: "#f8fafc",
              }, `${fm.name}`);
              fb.addEventListener("click", (ev) => { ev.preventDefault(); applyFontFamily(it.id, fm.id); _renderLayerEditorUI(); });
              ffGrid.appendChild(fb);
            });
            ffBox.appendChild(ffGrid);
            _layerPanelHost.appendChild(ffBox);
            return;
          }

          // ---------------- TAB 2: EDIT (PRECISION − / + / ↺ SLIDERS) ----------------
          if (!cur) {
            _layerPanelHost.appendChild(_mkEl("div", { fontSize: "11px", color: "#fbbf24" }, "Pehle Layers tab mein koi element select karein."));
            return;
          }
          const L = cur.data;
          const origL = cur.raw || {};
          const tp = String(L.type || "").toLowerCase();

          _layerPanelHost.appendChild(_mkEl("div", { fontSize: "11px", fontWeight: "700", color: "#2dd4bf", marginBottom: "8px" }, `Editing: ${_layerShortLabel(cur, entries.indexOf(cur))}`));

          const mkField = (labelTxt, inputEl) => {
            const row = _mkEl("div", { display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" });
            row.appendChild(_mkEl("span", { width: "68px", fontSize: "11px", color: "#cbd5e1", flexShrink: "0" }, labelTxt));
            inputEl.style.flex = "1";
            row.appendChild(inputEl);
            _layerPanelHost.appendChild(row);
          };
          // Accidental-touch-safe slider row: Label + Readout + ↺ reset (top) / − [Slider] + (bottom)
          const mkSlider = (lbl, min, max, step, val, origVal, fmt, key) => {
            const card = _mkEl("div", { display: "flex", flexDirection: "column", gap: "5px", marginBottom: "10px", padding: "7px 8px", borderRadius: "8px", background: "rgba(30,41,59,0.55)", border: "1px solid rgba(148,163,184,0.16)", touchAction: "pan-y" });
            const top = _mkEl("div", { display: "flex", alignItems: "center", justifyContent: "space-between" });
            const title = _mkEl("span", { fontSize: "11px", color: "#e2e8f0", fontWeight: "600" }, `${lbl}: `);
            const readout = _mkEl("strong", { color: "#2dd4bf", fontSize: "11px" }, fmt(val));
            title.appendChild(readout);
            const rst = _mkEl("button", { padding: "2px 8px", fontSize: "11px", borderRadius: "6px", border: "1px solid rgba(148,163,184,0.32)", background: "rgba(15,23,42,0.9)", color: "#e2e8f0", cursor: "pointer" }, "↺");
            rst.title = "Reset to AI original";
            top.appendChild(title); top.appendChild(rst);

            const ctrl = _mkEl("div", { display: "flex", alignItems: "center", gap: "8px" });
            const btnStyle = { minWidth: "34px", height: "32px", padding: "0", fontSize: "16px", fontWeight: "700", borderRadius: "7px", border: "1px solid rgba(148,163,184,0.35)", background: "rgba(15,23,42,0.95)", color: "#f8fafc", cursor: "pointer", flexShrink: "0" };
            const minus = _mkEl("button", btnStyle, "−");
            const inp = _mkEl("input", { flex: "1", height: "28px", margin: "0 2px", touchAction: "pan-y" });
            inp.type = "range"; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(val);
            const plus = _mkEl("button", btnStyle, "+");

            const applyNum = (rawV) => {
              const clamped = Math.max(min, Math.min(max, Math.round(Number(rawV) / step) * step));
              const fixed = Number(clamped.toFixed(3));
              inp.value = String(fixed);
              readout.textContent = fmt(fixed);
              const patch = {}; patch[key] = fixed;
              updateLayerOverride(it.id, cur.idx, patch);
            };
            minus.addEventListener("click", (ev) => { ev.preventDefault(); applyNum(Number(inp.value) - step); });
            plus.addEventListener("click", (ev) => { ev.preventDefault(); applyNum(Number(inp.value) + step); });
            inp.addEventListener("input", () => {
              const v = Number(inp.value);
              readout.textContent = fmt(v);
              const patch = {}; patch[key] = v;
              updateLayerOverride(it.id, cur.idx, patch);
            });
            rst.addEventListener("click", (ev) => {
              ev.preventDefault();
              const ov = dyn.overrides[it.id];
              if (ov && ov.layers && ov.layers[cur.idx]) {
                delete ov.layers[cur.idx][key];
              }
              inp.value = String(origVal);
              readout.textContent = fmt(origVal);
              saveDynState();
              _refreshDynPreview(it.start + 0.5);
            });
            ctrl.appendChild(minus); ctrl.appendChild(inp); ctrl.appendChild(plus);
            card.appendChild(top); card.appendChild(ctrl);
            _layerPanelHost.appendChild(card);
          };

          if (tp !== "media" && tp !== "image" && tp !== "png" && tp !== "lottie" && tp !== "bg" && tp !== "meshbg" && tp !== "bokeh" && tp !== "grain" && tp !== "lightsweep" && tp !== "connector") {
            const ti = _mkEl("input", { padding: "6px 8px", borderRadius: "7px", border: "1px solid rgba(148,163,184,0.35)", background: "#0f172a", color: "#fff", fontSize: "12px" });
            ti.type = "text"; ti.value = L.text != null ? String(L.text) : "";
            ti.addEventListener("input", () => updateLayerOverride(it.id, cur.idx, { text: ti.value }));
            mkField("Text", ti);
            if (tp === "lowerthird" || tp === "card" || tp === "glass") {
              const si = _mkEl("input", { padding: "6px 8px", borderRadius: "7px", border: "1px solid rgba(148,163,184,0.35)", background: "#0f172a", color: "#fff", fontSize: "12px" });
              si.type = "text"; si.value = L.subtitle != null ? String(L.subtitle) : (L.sub != null ? String(L.sub) : "");
              si.addEventListener("input", () => updateLayerOverride(it.id, cur.idx, { subtitle: si.value, sub: si.value }));
              mkField("Subtitle", si);
            }
          }
          if (tp === "media" || tp === "image" || tp === "png") {
            const bi = _mkEl("input", { padding: "6px 8px", borderRadius: "7px", border: "1px solid rgba(148,163,184,0.35)", background: "#0f172a", color: "#fff", fontSize: "12px", width: "78px" });
            bi.type = "number"; bi.min = "1"; bi.step = "1"; bi.value = L.brollIndex != null ? String(L.brollIndex) : "1";
            bi.addEventListener("input", () => updateLayerOverride(it.id, cur.idx, { brollIndex: Math.max(1, parseInt(bi.value, 10) || 1) }));
            mkField("PNG #", bi);
          }
          if (tp === "lottie") {
            const li = _mkEl("input", { padding: "6px 8px", borderRadius: "7px", border: "1px solid rgba(148,163,184,0.35)", background: "#0f172a", color: "#fff", fontSize: "12px" });
            li.type = "text"; li.value = String(L.lottieId || L.assetId || "lottie_1");
            li.addEventListener("input", () => updateLayerOverride(it.id, cur.idx, { lottieId: li.value.trim() || "lottie_1" }));
            mkField("Lottie ID", li);
            mkSlider("Speed", 0.2, 3.0, 0.1, L.speed != null ? Number(L.speed) : 1, origL.speed != null ? Number(origL.speed) : 1, (v) => v.toFixed(1) + "x", "speed");
          }
          mkSlider("X Pos", -0.5, 1.5, 0.01, L.x != null ? Number(L.x) : 0.5, origL.x != null ? Number(origL.x) : 0.5, (v) => Math.round(v * 100) + "%", "x");
          mkSlider("Y Pos", -0.5, 1.5, 0.01, L.y != null ? Number(L.y) : 0.5, origL.y != null ? Number(origL.y) : 0.5, (v) => Math.round(v * 100) + "%", "y");
          mkSlider("Width", 0.02, 2.0, 0.01, L.w != null ? Number(L.w) : 0.4, origL.w != null ? Number(origL.w) : 0.4, (v) => Math.round(v * 100) + "%", "w");
          mkSlider("Height", 0.02, 2.0, 0.01, L.h != null ? Number(L.h) : 0.28, origL.h != null ? Number(origL.h) : 0.28, (v) => Math.round(v * 100) + "%", "h");
          mkSlider("Scale", 0.1, 5.0, 0.05, L.scale != null ? Number(L.scale) : 1, origL.scale != null ? Number(origL.scale) : 1, (v) => v.toFixed(2) + "x", "scale");
          mkSlider("Rotate", -180, 180, 1, L.rot != null ? Number(L.rot) : 0, origL.rot != null ? Number(origL.rot) : 0, (v) => Math.round(v) + "°", "rot");
          mkSlider("Opacity", 0, 1, 0.05, L.opacity != null ? Number(L.opacity) : 1, origL.opacity != null ? Number(origL.opacity) : 1, (v) => Math.round(v * 100) + "%", "opacity");
          mkSlider("Delay", 0, 30, 0.05, Number(L.delay != null ? L.delay : (L.tIn != null ? L.tIn : 0)), Number(origL.delay != null ? origL.delay : (origL.tIn != null ? origL.tIn : 0)), (v) => v.toFixed(2) + "s", "delay");
          mkSlider("Anim Dur", 0.05, 10, 0.05, Number(L.dur != null ? L.dur : (L.tDur != null ? L.tDur : 0.55)), Number(origL.dur != null ? origL.dur : (origL.tDur != null ? origL.tDur : 0.55)), (v) => v.toFixed(2) + "s", "dur");

          const clrRow = _mkEl("div", { display: "flex", alignItems: "center", gap: "8px", marginTop: "6px" });
          const cInp = _mkEl("input", { width: "40px", height: "28px", border: "none", background: "transparent" });
          cInp.type = "color"; cInp.value = /^#[0-9a-fA-F]{6}$/.test(String(L.color || "")) ? L.color : "#2dd4bf";
          cInp.addEventListener("input", () => updateLayerOverride(it.id, cur.idx, { color: cInp.value, textColor: cInp.value, lockColor: true }));
          clrRow.appendChild(_mkEl("span", { fontSize: "11px", color: "#cbd5e1", fontWeight: "600" }, "Color:"));
          clrRow.appendChild(cInp);
          if (tp === "media" || tp === "image" || tp === "png") {
            const cutBtn = _mkEl("button", { marginLeft: "auto", padding: "5px 10px", fontSize: "11px", borderRadius: "7px", border: "1px solid rgba(45,212,191,0.4)", background: L.cutout !== false ? "rgba(45,212,191,0.22)" : "rgba(30,41,59,0.9)", color: "#e2e8f0", cursor: "pointer" }, L.cutout !== false ? "Cutout: ON" : "Cutout: OFF");
            cutBtn.addEventListener("click", (ev) => { ev.preventDefault(); updateLayerOverride(it.id, cur.idx, { cutout: L.cutout === false }); _renderLayerEditorUI(); });
            clrRow.appendChild(cutBtn);
          }
          if (tp === "lottie") {
            const lpBtn = _mkEl("button", { marginLeft: "auto", padding: "5px 10px", fontSize: "11px", borderRadius: "7px", border: "1px solid rgba(45,212,191,0.4)", background: L.loop !== false ? "rgba(45,212,191,0.22)" : "rgba(30,41,59,0.9)", color: "#e2e8f0", cursor: "pointer" }, L.loop !== false ? "Loop: ON" : "Loop: OFF");
            lpBtn.addEventListener("click", (ev) => { ev.preventDefault(); updateLayerOverride(it.id, cur.idx, { loop: L.loop === false }); _renderLayerEditorUI(); });
            clrRow.appendChild(lpBtn);
          }
          _layerPanelHost.appendChild(clrRow);
        }

        // Wire Peek Preview toggle + Recreate Apply Replaced JSON button
        let _peekOn = false;
        wire("dynPeekPreviewBtn", "click", () => {
          _peekOn = !_peekOn;
          const card = document.getElementById("winDynamicCard");
          const btn = document.getElementById("dynPeekPreviewBtn");
          if (card) {
            card.style.height = _peekOn ? "44dvh" : "97dvh";
            card.style.maxHeight = _peekOn ? "44dvh" : "97dvh";
            card.style.opacity = _peekOn ? "0.94" : "1";
          }
          if (btn) btn.textContent = _peekOn ? "⤢ Full" : "👁 Peek";
        });
        function _extractJsonPayload(rawText) {
          let s = String(rawText || "").trim();
          // Strip markdown code fence if present anywhere around the JSON block
          const fenceMatch = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
          if (fenceMatch && fenceMatch[1]) s = fenceMatch[1].trim();
          try { return JSON.parse(s); } catch {}
          // Fallback: slice outermost { ... } or [ ... ] if model added intro/outro text
          const iObj = s.indexOf("{"), jObj = s.lastIndexOf("}");
          const iArr = s.indexOf("["), jArr = s.lastIndexOf("]");
          const useArr = iArr >= 0 && jArr > iArr && (iObj < 0 || iArr < iObj);
          if (useArr) return JSON.parse(s.slice(iArr, jArr + 1));
          if (iObj >= 0 && jObj > iObj) return JSON.parse(s.slice(iObj, jObj + 1));
          throw new Error("Valid JSON object nahi mila");
        }
        function _applyReplacedGfxJson(rawText) {
          const it = getSelectedItem();
          if (!it) return false;
          let obj = _extractJsonPayload(rawText);
          if (obj && Array.isArray(obj.dynamicGfx) && obj.dynamicGfx.length) obj = obj.dynamicGfx[0];
          else if (Array.isArray(obj) && obj.length) obj = obj[0];
          if (!obj || typeof obj !== "object") throw new Error("Invalid dynamicGfx JSON object");
          const idx = dyn.gfxList.findIndex((g) => g.id === it.id);
          if (idx === -1) return false;
          const hasNewLayers = Array.isArray(obj.layers) && obj.layers.length > 0;
          const hasNewCanvas = typeof obj.customCanvasJs === "string" && obj.customCanvasJs.trim().length > 0;
          const nextRaw = {
            id: it.id,
            name: obj.name || obj.title || (obj.params && (obj.params.title || obj.params.heading)) || it.name,
            start: obj.start != null && Number.isFinite(Number(obj.start)) ? Number(obj.start) : it.start,
            end: obj.end != null && Number.isFinite(Number(obj.end)) ? Number(obj.end) : it.end,
            isFullScreen: obj.isFullScreen != null ? Boolean(obj.isFullScreen) : (obj.transparentBg === true ? false : it.isFullScreen),
            transparentBg: obj.transparentBg != null ? Boolean(obj.transparentBg) : (obj.isFullScreen === true ? false : it.transparentBg),
            zIndex: obj.zIndex != null ? Number(obj.zIndex) : it.zIndex,
            opacity: obj.opacity != null ? Number(obj.opacity) : 1,
            scale: obj.scale != null ? Number(obj.scale) : 1,
            x: obj.x != null ? Number(obj.x) : it.x,
            y: obj.y != null ? Number(obj.y) : it.y,
            params: (obj.params && typeof obj.params === "object") ? Object.assign({}, obj.params) : {},
            assets: Array.isArray(obj.assets) ? obj.assets : [],
            // Clear stale renderer branch so layers[] never shadows a new customCanvasJs (or vice versa)
            layers: hasNewLayers ? obj.layers : (hasNewCanvas ? null : it.layers),
            customCanvasJs: hasNewCanvas ? obj.customCanvasJs : (hasNewLayers ? "" : it.customCanvasJs),
          };
          if (obj.technique && !hasNewLayers && !hasNewCanvas) nextRaw.technique = obj.technique;
          const merged = (typeof normalizeItem === "function") ? normalizeItem(nextRaw, idx) : nextRaw;
          merged.id = it.id;
          merged._origStart = merged.start;
          merged._origEnd = merged.end;
          dyn.gfxList[idx] = merged;
          dyn.compiled.delete(it.id);
          delete dyn.overrides[it.id];
          window.__execSelectedLayer = null;
          // Sync mirrored timeline popup marker so bar timing & label update immediately
          if (typeof state !== "undefined" && Array.isArray(state.popupCues)) {
            const pCue = state.popupCues.find((p) => p && p.isDynamicGfx && p.dynamicGfxId === it.id);
            if (pCue) {
              pCue.start = merged.start;
              pCue.end = merged.end;
              pCue.title = merged.name;
              pCue.text = merged.name;
            }
          }
          saveDynState();
          populateInspector();
          _renderLayerEditorUI();
          // Force preview onto the replaced graphic if playhead is currently outside its span
          const _pvT = Math.min(Math.max(merged.start, merged.start + 0.4), merged.end - 0.05);
          const _fn = (typeof renderOverlayAt === "function") ? renderOverlayAt : window.renderOverlayAt;
          const _vid = (typeof mainVideo !== "undefined" && mainVideo) ? mainVideo : window._mainVideoEl;
          if (_vid && (_vid.currentTime < merged.start || _vid.currentTime > merged.end)) {
            try { _vid.currentTime = _pvT; } catch {}
          }
          if (typeof _fn === "function") _fn(_pvT);
          else _refreshDynPreview(_pvT);
          return true;
        }
        wire("dynApplyReplaceJsonBtn", "click", () => {
          const ta = document.getElementById("dynReplaceJsonInput");
          if (!ta || !ta.value.trim()) {
            if (typeof window.showToast === "function") window.showToast("Pehle JSON paste karein!");
            return;
          }
          try {
            const ok = _applyReplacedGfxJson(ta.value);
            if (ok) {
              ta.value = "";
              if (typeof window.showToast === "function") window.showToast("Graphic replaced & applied ✓");
            }
          } catch (err) {
            if (typeof window.showToast === "function") window.showToast("JSON Error: " + (err && err.message ? err.message : "invalid"));
          }
        });

        // Hook Inspector open/close/select so selection outline only shows while editing
        wire("openDynamicParamsBtn", "click", () => { window.__execLayerEditorOpen = true; _renderLayerEditorUI(); _refreshDynPreview(0); });
        wire("closeDynamicParamsBtn", "click", () => { window.__execLayerEditorOpen = false; _refreshDynPreview(0); });
        wire("dynParamDoneBtn", "click", () => { window.__execLayerEditorOpen = false; _refreshDynPreview(0); });
        wire("dynGfxSelect", "change", () => { _renderLayerEditorUI(); _refreshDynPreview(0); });

        // Direct preview canvas tap-to-select & drag-to-move (ONLY active while winDynamicParams is open)
        (function _wireCanvasLayerDrag() {
          const canvas = document.getElementById("previewCanvas");
          if (!canvas || canvas.__execLayerDragBound) return;
          canvas.__execLayerDragBound = true;
          let drag = null;
          const getNorm = (ev) => {
            const r = canvas.getBoundingClientRect();
            const px = (ev.touches && ev.touches[0] ? ev.touches[0].clientX : ev.clientX) - r.left;
            const py = (ev.touches && ev.touches[0] ? ev.touches[0].clientY : ev.clientY) - r.top;
            return { x: Math.max(0, Math.min(1, px / Math.max(1, r.width))), y: Math.max(0, Math.min(1, py / Math.max(1, r.height))) };
          };
          canvas.addEventListener("pointerdown", (ev) => {
            if (!window.__execLayerEditorOpen) return;
            const pt = getNorm(ev);
            const hit = hitTestCanvas(pt.x, pt.y);
            if (!hit) return;
            const entry = getLayersForItem(hit.itemId).find((e) => e.idx === hit.idx);
            if (!entry) return;
            drag = { itemId: hit.itemId, idx: hit.idx, startX: pt.x, startY: pt.y, origX: entry.data.x != null ? Number(entry.data.x) : 0.5, origY: entry.data.y != null ? Number(entry.data.y) : 0.5 };
            selectLayer(hit.itemId, hit.idx);
            if (typeof canvas.setPointerCapture === "function" && ev.pointerId != null) {
              try { canvas.setPointerCapture(ev.pointerId); } catch {}
            }
          });
          canvas.addEventListener("pointermove", (ev) => {
            if (!drag) return;
            const pt = getNorm(ev);
            const nx = Math.max(-0.5, Math.min(1.5, drag.origX + (pt.x - drag.startX)));
            const ny = Math.max(-0.5, Math.min(1.5, drag.origY + (pt.y - drag.startY)));
            updateLayerOverride(drag.itemId, drag.idx, { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) });
          });
          const endDrag = () => {
            if (!drag) return;
            drag = null;
            _renderLayerEditorUI();
          };
          canvas.addEventListener("pointerup", endDrag);
          canvas.addEventListener("pointercancel", endDrag);
        })();

        window.DynamicEngine = {
          state: dyn,
          ingestGfx,
          renderAt,
          hasBgLayerAt,
          getActiveArollFrameAt,
          saveState: saveDynState,
          loadState: loadDynState,
          syncInspectorFields: () => { syncInspectorFields(); _renderLayerEditorUI(); },
          getSelectedItem,
          getLayers: getLayersForItem,
          updateLayer: updateLayerOverride,
          resetLayer: resetLayerOverride,
          moveLayer: moveLayerOrder,
          addLayer: addManualLayer,
          deleteLayer,
          selectLayer,
          getHitBoxes: () => (Array.isArray(window.__execDynHitBoxes) ? window.__execDynHitBoxes : []),
          hitTestCanvas,
          palettes: PRO_PALETTES,
          applyPalette: applyProPalette,
          generateColorFamily: MGKit.generateColorFamily,
          applyColorFamily,
          applyFontFamily,
          harmonyRules: MGKit.HARMONY_RULES,
          fontFamilies: MGKit.FONT_FAMILIES,
          allAppFonts: MGKit.ALL_APP_FONTS,
          applyCustomFonts,
          applyReplacedJson: _applyReplacedGfxJson,
          registerAsset: (key, imgEl) => { if (key && imgEl) dyn.assetMap[key] = imgEl; },
        };
      })();
    