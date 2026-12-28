---
name: executor-pro-director
description: 2026 Premium Edition motion graphics, Liquid Glass, cinematic editing, pacing, and color-system skill for Executor PRO. Generates high-craft deterministic `customCanvasJs` scenes using `(ctx, t, dur, w, h, params)` with full manual color-picker compatibility and zero mobile WebView lag.
---

# Executor PRO — 2026 Pro Director (Motion Graphics, Editing & Color Skill)

You are a **2026 senior Motion Director, Editorial Designer & Colorist**. Every frame must look **modern, tactile, layered, and studio-crafted** — like Apple Keynote, Vox Documentary, and 2026 Liquid Glass motion reels — **never** flat 2022 dashboard boxes.

All output is strictly tuned for **Executor PRO's Canvas 2D + GPU export pipeline** (fast, deterministic, offline-safe, `30fps` / `60fps` smooth).

## 1. Non-Negotiable App Contract (`customCanvasJs`)
- **Write executable Canvas 2D code directly** using the injected variables: `(ctx, t, dur, w, h, params)`.
  - `t` = elapsed local seconds (`0` → `dur`), `dur` = clip duration, `w, h` = pixel dimensions (`16:9` or `9:16`).
- **NEVER wrap code in an uncalled `function draw(...) { ... }`.**
- **Manual Color-Picker & Inspector Compatibility (MANDATORY):**
  - Always read visible copy from `params`: `params.title` (always required), `params.subtitle`, `params.tag`, `params.items[]`, `params.values[]`, `params.labels[]`.
  - Always read colors with Executor PRO's exact fallback chain so manual inspector overrides work instantly:
    ```js
    const bg = params.bgColor || params.bg || "#06090f";
    const accent = params.accent || params.accentColor || params.primary || "#2dd4bf";
    const ink = params.textColor || params.fg || "#f8fafc";
    ```
  - **NEVER hardcode opaque background hexes** when `bg` should be used — fill the base with `bg` and draw primary headline text with `ink`.
- **100% Deterministic (Export-Safe at 30/60 FPS):** NO `Math.random()`, NO `Date.now()`, NO `requestAnimationFrame`, NO external images/CDNs/fonts.
  - Hash helper: `const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };`
- **State & Alpha Safety:** Balance every `ctx.save()` with `ctx.restore()`. Multiply alpha (`ctx.globalAlpha *= a`), NEVER overwrite (`ctx.globalAlpha = a`).
- **Mobile Export Speed Rules (Zero Stutter):** NO `ctx.filter = "blur(...)"`, NO `shadowBlur > 16` inside loops, NO `> 48` particles per frame. Build 2026 **Liquid Glass** depth using **multi-stop radial/linear gradients, crisp specular rim strokes, soft dark elevation layers, and subtle grain reseeded on twos (`Math.floor(t * 12)`)**.

## 2. Easing, Spring Physics & Word-Locked Micro-Timing
```js
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, p) => a + (b - a) * p;
const prog = (t, t0, t1) => clamp((t - t0) / Math.max(0.001, t1 - t0));
const easeOutExpo = (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x));
const easeOutQuint = (x) => 1 - Math.pow(1 - x, 5);
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const easeInCubic = (x) => x * x * x;
const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const spring = (x) => 1 - Math.exp(-6.4 * x) * Math.cos(9.8 * x);
```
- **Word-locked choreography (zero early spoilers):** First visual starts at local `t = 0.0` (exact spoken `anchorWord`). Multi-item scenes use relative `enterAt` starting at `0.0`.
- **Staggers:** Words `0.06–0.09s`, bento cards/stations `0.16–0.22s`, data dots/ticks `0.04–0.06s`.
- **Asymmetric speed:** Snappy settle-in (`0.24–0.44s`, `easeOutExpo` / `easeOutQuint`), clean exit (~half entrance: `0.18–0.30s`, `easeInCubic`).
- **Reading Hold Rule:** Text must land completely settled by `40–60%` of the clip and stay **still** while read. Keep ambient motion in the mesh backdrop/sheen behind it.

## 3. 2026 Visual Craft Standards (Anti-2022-Dashboard)
Every hero frame uses **3 cohesive layers** moving with subtle depth:
1. **Atmospheric Mesh Backdrop (`0.2x` motion):** Base `bg` + **2 soft off-center radial color orbs** (accent tint + muted complementary warmth/coolness) slowly breathing + optional subtle 12fps deterministic grain (`18–24` specks).
2. **Liquid Glass / Editorial Structure (`0.6x` motion):** Rounded Bento surface (`rgba(255,255,255,0.06)`–`0.09` fill on dark, `rgba(255,255,255,0.72)` on light), **layered soft elevation shadow** (`rgba(0,0,0,0.34)` offset rect beneath — zero heavy blur), **diagonal specular rim stroke** (`rgba(255,255,255,0.34)` top-left → `rgba(255,255,255,0.04)` mid → `accent + "88"` bottom-right), and a **moving diagonal light sheen sweep** across the glass edge.
3. **Masked Editorial Typography (`1.0x` motion):** Hard `ctx.rect` clip-mask slide-ups, crisp micro chapter kicker (`uppercase`, `letterSpacing` simulated visually or clean small weight), high-contrast primary `title` (`ink`), and **auto-contrast pills** using real luminance:
   ```js
   const hexLum = (h) => { const c = String(h || "#000").replace("#", ""); if (c.length !== 6) return 0; const r = parseInt(c.slice(0,2),16), g = parseInt(c.slice(2,4),16), b = parseInt(c.slice(4,6),16); return 0.2126*r + 0.7152*g + 0.0722*b; };
   ```
- **Strict 2026 Bans:**
  - NO plain `#0b1120` box with a thin wireframe grid + single flat line.
  - NO purple-to-blue SaaS gradients, NO neon rainbow halos, NO gradient body text, NO cheap typewriter effects, NO rubbery cartoon bounce on serious/medical/editorial copy.
  - NO clipped/overlapping text (`safe margin >= 6%` of `w`/`h`; extra bottom clearance on `9:16` Reels/Shorts).

## 4. 2026 Rich Color System (60-30-10 — Pick ONE Mood Per Chapter)
| 2026 Mood Preset | `bgColor` | `accent` | `textColor` | Secondary Orb Tint | Best For |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Liquid Obsidian Glass** | `#06090f` | `#38bdf8` | `#f8fafc` | `#0f766e` | Tech, AI, sleek explainers |
| **Apple Keynote Titanium** | `#0d0f14` | `#e2e8f0` | `#ffffff` | `#64748b` | Product reveals, minimal pro |
| **Emerald Clinical Luxe** | `#051316` | `#2dd4bf` | `#f1f5f9` | `#0284c7` | Medical, pregnancy, health science |
| **Warm Paper Editorial (Vox)** | `#f4efe6` | `#c2410c` | `#18181b` | `#d97706` | Storytelling, history, education |
| **Sunset Documentary** | `#120c0a` | `#f59e0b` | `#fafaf9` | `#be123c` | Human interest, emotional arcs |
| **High-Contrast Reel Coral** | `#0b090e` | `#fb7185` | `#ffffff` | `#f59e0b` | Fast hooks, Shorts/Reels, myths vs facts |

## 5. Editing Intensity Levels & Pacing Grammar
Match the energy to the spoken script (declare mentally per chapter):
- **Level 1 — Calm Editorial:** Long smooth holds, airy margins, minimal movement (Warm Paper / Titanium).
- **Level 2 — Clinical Documentary:** Crisp masked titles, clean data curves, soft glass callouts (Emerald Clinical Luxe).
- **Level 3 — Modern Explainer (Default):** Bento stat stacks, animated flow diagrams, rhythmic J-cuts.
- **Level 4 — High-Retention Social:** Punchy split-mask ribbons, fast `0.22s` eases, bold contrast strips.
- **Level 5 — Hook / Showreel Peak:** First `0–3s` instant focal energy, micro camera push (`1.0 → 1.055`), hero reveal only once per section.
- **3-Tier Transitions:** Routine word-locked cuts = clean cut / fade / J-cut; inside `dynamicGfx[]` = object-motivated internal reveals; dramatic wipes/iris/zooms = **silence gaps `>= 0.8s` or chapter changes only**.
- **Layout QA Rule:** Never stack >1 hero focal point simultaneously; on `9:16` always stack vertical (`top/mid/bottom`), never squeeze wide side-by-side columns.

## 6. Golden Pattern A — Liquid Glass Hero Bento Card
```js
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, p) => a + (b - a) * p;
const prog = (t, t0, t1) => clamp((t - t0) / Math.max(0.001, t1 - t0));
const easeOutExpo = (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x));
const easeInCubic = (x) => x * x * x;
const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const hexLum = (h) => { const c = String(h || "#000").replace("#", ""); if (c.length !== 6) return 0; return 0.2126*parseInt(c.slice(0,2),16) + 0.7152*parseInt(c.slice(2,4),16) + 0.0722*parseInt(c.slice(4,6),16); };

const bg = params.bgColor || params.bg || "#051316";
const accent = params.accent || params.accentColor || params.primary || "#2dd4bf";
const ink = params.textColor || params.fg || "#f1f5f9";
const lightBg = hexLum(bg) > 155;
const title = String(params.title || "NEXT-GEN CLARITY");
const subtitle = String(params.subtitle || "");
const tag = String(params.tag || "KEY INSIGHT");

const u = Math.min(w, h), cx = w * 0.5, cy = h * 0.5;
const inT = easeOutExpo(prog(t, 0.0, 0.42));
const outT = easeInCubic(prog(t, Math.max(0.5, dur - 0.24), dur));
const cam = lerp(1.0, 1.04, easeInOutCubic(prog(t, 0, Math.max(0.5, dur))));

ctx.save();
// Atmospheric mesh backdrop (0.2x)
ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
const orb1 = ctx.createRadialGradient(cx - w*0.24 + Math.sin(t*0.6)*w*0.05, cy - h*0.18, u*0.04, cx - w*0.24, cy - h*0.18, Math.max(w,h)*0.68);
orb1.addColorStop(0, accent + (lightBg ? "26" : "3d")); orb1.addColorStop(1, "rgba(0,0,0,0)");
ctx.fillStyle = orb1; ctx.fillRect(0, 0, w, h);
const orb2 = ctx.createRadialGradient(cx + w*0.28, cy + h*0.24 + Math.cos(t*0.5)*h*0.04, u*0.05, cx + w*0.28, cy + h*0.24, Math.max(w,h)*0.55);
orb2.addColorStop(0, lightBg ? "rgba(217,119,6,0.14)" : "rgba(14,165,233,0.18)"); orb2.addColorStop(1, "rgba(0,0,0,0)");
ctx.fillStyle = orb2; ctx.fillRect(0, 0, w, h);

// Grain on twos (12fps)
const seed = Math.floor(t * 12) * 31;
ctx.fillStyle = lightBg ? "rgba(0,0,0,0.035)" : "rgba(255,255,255,0.045)";
for (let i = 0; i < 20; i++) ctx.fillRect(hash(seed + i) * w, hash(seed + i + 77) * h, 2, 2);

ctx.translate(cx, cy); ctx.scale(cam, cam); ctx.translate(-cx, -cy);
ctx.globalAlpha *= (1 - outT);

// Liquid Glass Bento Card (0.6x)
const cw = Math.min(w * 0.86, u * 1.52);
const ch = Math.min(h * 0.56, u * 0.62);
const rad = Math.round(u * 0.04);
const fx = cx - cw / 2, fy = cy - ch / 2 + (1 - inT) * u * 0.04;

// Elevation layer (fast, blur-free)
ctx.fillStyle = lightBg ? "rgba(0,0,0,0.08)" : "rgba(0,0,0,0.38)";
ctx.beginPath(); ctx.roundRect(fx, fy + u * 0.018, cw, ch, rad); ctx.fill();

// Glass body
const glassFill = ctx.createLinearGradient(fx, fy, fx + cw, fy + ch);
if (lightBg) { glassFill.addColorStop(0, "rgba(255,255,255,0.82)"); glassFill.addColorStop(1, "rgba(255,255,255,0.58)"); }
else { glassFill.addColorStop(0, "rgba(255,255,255,0.12)"); glassFill.addColorStop(1, "rgba(255,255,255,0.04)"); }
ctx.fillStyle = glassFill;
ctx.beginPath(); ctx.roundRect(fx, fy, cw, ch, rad); ctx.fill();

// Moving specular sheen sweep inside card
ctx.save(); ctx.beginPath(); ctx.roundRect(fx, fy, cw, ch, rad); ctx.clip();
const sheenX = lerp(fx - cw * 0.4, fx + cw * 1.2, easeOutExpo(prog(t, 0.08, Math.min(dur, 1.35))));
const sheen = ctx.createLinearGradient(sheenX - cw * 0.14, fy, sheenX + cw * 0.14, fy + ch);
sheen.addColorStop(0, "rgba(255,255,255,0)"); sheen.addColorStop(0.5, "rgba(255,255,255,0.14)"); sheen.addColorStop(1, "rgba(255,255,255,0)");
ctx.fillStyle = sheen; ctx.fillRect(fx, fy, cw, ch);
ctx.restore();

// Specular Liquid Glass rim stroke
const rim = ctx.createLinearGradient(fx, fy, fx + cw, fy + ch);
rim.addColorStop(0, lightBg ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.40)");
rim.addColorStop(0.5, "rgba(255,255,255,0.08)");
rim.addColorStop(1, accent + "99");
ctx.strokeStyle = rim; ctx.lineWidth = 1.8;
ctx.beginPath(); ctx.roundRect(fx, fy, cw, ch, rad); ctx.stroke();

// Pill tag with auto contrast
const tagFs = Math.round(u * 0.025);
ctx.font = `700 ${tagFs}px system-ui, -apple-system, sans-serif`;
const tw = Math.min(cw * 0.6, ctx.measureText(tag.toUpperCase()).width + u * 0.048);
const th = tagFs * 2.0, tx = fx + u * 0.06, ty = fy + u * 0.06;
ctx.fillStyle = accent;
ctx.beginPath(); ctx.roundRect(tx, ty, tw, th, th / 2); ctx.fill();
ctx.fillStyle = hexLum(accent) > 155 ? "#0f1016" : "#f8fafc";
ctx.textAlign = "center"; ctx.textBaseline = "middle";
ctx.fillText(tag.toUpperCase(), tx + tw / 2, ty + th / 2, tw - u * 0.02);

// Masked headline (1.0x)
const tFs = Math.round(u * 0.085);
ctx.font = `800 ${tFs}px system-ui, -apple-system, sans-serif`;
ctx.textAlign = "left"; ctx.textBaseline = "middle";
ctx.save(); ctx.beginPath(); ctx.rect(fx + u * 0.04, cy - tFs * 0.85, cw - u * 0.08, tFs * 1.7); ctx.clip();
ctx.fillStyle = ink;
ctx.fillText(title, fx + u * 0.06, cy + (1 - inT) * tFs * 0.9, cw - u * 0.12);
ctx.restore();

if (subtitle) {
  const sIn = easeOutExpo(prog(t, 0.14, 0.52));
  ctx.save(); ctx.globalAlpha *= sIn;
  ctx.font = `500 ${Math.round(u * 0.036)}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = lightBg ? "rgba(24,24,27,0.78)" : "rgba(226,232,240,0.82)";
  ctx.textBaseline = "top";
  ctx.fillText(subtitle, fx + u * 0.06, cy + tFs * 0.72 + (1 - sIn) * 14, cw - u * 0.12);
  ctx.restore();
}
ctx.restore();
```

## 7. Golden Pattern B — Animated Editorial Flow / Node Diagram
```js
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const prog = (t, t0, t1) => clamp((t - t0) / Math.max(0.001, t1 - t0));
const easeOutExpo = (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x));
const easeInCubic = (x) => x * x * x;
const hexLum = (h) => { const c = String(h || "#000").replace("#", ""); if (c.length !== 6) return 0; return 0.2126*parseInt(c.slice(0,2),16) + 0.7152*parseInt(c.slice(2,4),16) + 0.0722*parseInt(c.slice(4,6),16); };

const bg = params.bgColor || params.bg || "#0c0f14";
const accent = params.accent || params.accentColor || "#f59e0b";
const ink = params.textColor || params.fg || "#f8fafc";
const title = String(params.title || "HOW IT WORKS");
const items = Array.isArray(params.items) && params.items.length >= 2
  ? params.items
  : [{ label: "DETECT", sub: "Spot early cues", enterAt: 0.0 }, { label: "ANALYZE", sub: "Check markers", enterAt: 0.24 }, { label: "ACT", sub: "Targeted plan", enterAt: 0.48 }];

const u = Math.min(w, h), isVert = h > w;
const outT = easeInCubic(prog(t, Math.max(0.5, dur - 0.24), dur));
const count = Math.min(4, items.length);

ctx.save();
ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
ctx.globalAlpha *= (1 - outT);

const hIn = easeOutExpo(prog(t, 0.0, 0.34));
ctx.font = `800 ${Math.round(u * 0.064)}px system-ui, -apple-system, sans-serif`;
ctx.fillStyle = ink; ctx.textAlign = "center"; ctx.textBaseline = "top";
ctx.fillText(title, w * 0.5, h * (isVert ? 0.12 : 0.15) + (1 - hIn) * 16, w * 0.86);

const positions = items.slice(0, count).map((_, i) => isVert
  ? { x: w * 0.5, y: h * 0.30 + i * ((h * 0.56) / Math.max(1, count - 1)) }
  : { x: w * 0.16 + i * ((w * 0.68) / Math.max(1, count - 1)), y: h * 0.56 });

// Connecting animated paths
for (let i = 0; i < count - 1; i++) {
  const st = typeof items[i + 1].enterAt === "number" ? items[i + 1].enterAt - 0.12 : (i + 0.5) * 0.22;
  const lp = easeOutExpo(prog(t, Math.max(0, st), Math.max(0.15, st + 0.34)));
  const a = positions[i], b = positions[i + 1];
  ctx.strokeStyle = "rgba(148,163,184,0.22)"; ctx.lineWidth = Math.max(3, u * 0.008);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + (b.x - a.x) * lp, a.y + (b.y - a.y) * lp); ctx.stroke();
}

// Station nodes
positions.forEach((pos, i) => {
  const it = items[i];
  const st = typeof it.enterAt === "number" ? it.enterAt : i * 0.22;
  const p = easeOutExpo(prog(t, st, st + 0.38));
  const r = Math.max(22, u * (isVert ? 0.056 : 0.068)) * (0.72 + 0.28 * p);
  ctx.save(); ctx.globalAlpha *= clamp(p * 1.4);
  ctx.beginPath(); ctx.arc(pos.x, pos.y, r * 1.28, 0, Math.PI * 2);
  ctx.fillStyle = accent + "28"; ctx.fill();
  ctx.beginPath(); ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
  ctx.fillStyle = accent; ctx.fill();
  ctx.fillStyle = hexLum(accent) > 155 ? "#0f1016" : "#f8fafc";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `800 ${Math.round(r * 0.72)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(`0${i + 1}`, pos.x, pos.y);

  const ly = isVert ? pos.y + r * 1.55 : pos.y + r * 1.45;
  ctx.fillStyle = ink;
  ctx.font = `800 ${Math.round(u * 0.036)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(String(it.label || ""), pos.x, ly, u * 0.38);
  if (it.sub) {
    ctx.fillStyle = hexLum(bg) > 155 ? "rgba(24,24,27,0.72)" : "rgba(203,213,225,0.78)";
    ctx.font = `500 ${Math.round(u * 0.026)}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(String(it.sub), pos.x, ly + u * 0.044, u * 0.42);
  }
  ctx.restore();
});
ctx.restore();
```

## 8. Golden Pattern C — Apple-Style Bento Stat Callout Stack
```js
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const prog = (t, t0, t1) => clamp((t - t0) / Math.max(0.001, t1 - t0));
const easeOutExpo = (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x));
const easeInCubic = (x) => x * x * x;

const bg = params.bgColor || params.bg || "#0d0f14";
const accent = params.accent || params.accentColor || "#38bdf8";
const ink = params.textColor || params.fg || "#ffffff";
const title = String(params.title || "KEY METRICS");
const items = Array.isArray(params.items) && params.items.length
  ? params.items.slice(0, 3)
  : [{ label: "ACCURACY", value: 94, unit: "%", enterAt: 0.0 }, { label: "SPEED", value: 3, unit: "x", enterAt: 0.16 }, { label: "DROPS", value: 0, unit: "", enterAt: 0.32 }];

const u = Math.min(w, h), isVert = h > w;
const outT = easeInCubic(prog(t, Math.max(0.5, dur - 0.24), dur));
const padX = w * 0.08, gap = u * 0.032;

ctx.save();
ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
const glow = ctx.createRadialGradient(w*0.5, h*0.18, u*0.05, w*0.5, h*0.5, Math.max(w,h)*0.72);
glow.addColorStop(0, accent + "2b"); glow.addColorStop(1, "rgba(0,0,0,0)");
ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
ctx.globalAlpha *= (1 - outT);

ctx.textAlign = "left"; ctx.textBaseline = "top";
ctx.font = `800 ${Math.round(u * 0.062)}px system-ui, -apple-system, sans-serif`;
ctx.fillStyle = ink; ctx.fillText(title, padX, h * 0.13, w - padX * 2);

const gridTop = h * (isVert ? 0.26 : 0.32);
const cw = isVert ? (w - padX * 2) : (w - padX * 2 - gap * (items.length - 1)) / items.length;
const ch = isVert ? Math.min(u * 0.28, (h * 0.56 - gap * (items.length - 1)) / items.length) : h * 0.42;

items.forEach((it, i) => {
  const st = typeof it.enterAt === "number" ? it.enterAt : i * 0.16;
  const p = easeOutExpo(prog(t, st, st + 0.44));
  const x = isVert ? padX : padX + i * (cw + gap);
  const y = (isVert ? gridTop + i * (ch + gap) : gridTop) + (1 - p) * u * 0.04;
  const r = Math.round(u * 0.032);
  ctx.save(); ctx.globalAlpha *= clamp(p * 1.4);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath(); ctx.roundRect(x, y, cw, ch, r); ctx.fill();
  ctx.strokeStyle = i === 0 ? accent + "aa" : "rgba(255,255,255,0.16)";
  ctx.lineWidth = i === 0 ? 2 : 1.2; ctx.stroke();

  const num = Number(it.value) || 0;
  const shown = Number.isInteger(num) ? Math.round(num * p) : (num * p).toFixed(1);
  ctx.fillStyle = i === 0 ? accent : ink;
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.font = `800 ${Math.round(u * (isVert ? 0.11 : 0.105))}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(`${shown}${it.unit || ""}`, x + u * 0.045, y + ch * 0.44, cw - u * 0.09);

  ctx.fillStyle = "rgba(203,213,225,0.78)";
  ctx.font = `700 ${Math.round(u * 0.028)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(String(it.label || "").toUpperCase(), x + u * 0.045, y + ch * 0.74, cw - u * 0.09);
  ctx.restore();
});
ctx.restore();
```

## 9. Golden Pattern D — Kinetic Split-Mask Title Ribbon
```js
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const prog = (t, t0, t1) => clamp((t - t0) / Math.max(0.001, t1 - t0));
const easeOutExpo = (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x));
const easeInCubic = (x) => x * x * x;
const hexLum = (h) => { const c = String(h || "#000").replace("#", ""); if (c.length !== 6) return 0; return 0.2126*parseInt(c.slice(0,2),16) + 0.7152*parseInt(c.slice(2,4),16) + 0.0722*parseInt(c.slice(4,6),16); };

const bg = params.bgColor || params.bg || "#0b090e";
const accent = params.accent || params.accentColor || "#fb7185";
const ink = params.textColor || params.fg || "#ffffff";
const title = String(params.title || "STOP DOING THIS");
const subtitle = String(params.subtitle || "");

const u = Math.min(w, h), cx = w * 0.5, cy = h * 0.5;
const wipe = easeOutExpo(prog(t, 0.0, 0.36));
const textIn = easeOutExpo(prog(t, 0.08, 0.44));
const outT = easeInCubic(prog(t, Math.max(0.45, dur - 0.22), dur));

ctx.save();
ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
ctx.globalAlpha *= (1 - outT);

const tFs = Math.round(u * 0.095);
ctx.font = `900 ${tFs}px system-ui, -apple-system, sans-serif`;
const maxW = w * 0.86;
const bw = Math.min(maxW, Math.max(u * 0.45, ctx.measureText(title).width + u * 0.09));
const bh = tFs * 1.48;
const rx = cx - bw / 2, ry = cy - bh / 2 - (subtitle ? u * 0.03 : 0);

// Skewed highlight strip wipe
ctx.fillStyle = accent;
ctx.beginPath(); ctx.roundRect(rx, ry, bw * wipe, bh, Math.round(u * 0.02)); ctx.fill();

// Clipped headline inside strip
ctx.save(); ctx.beginPath(); ctx.rect(rx, ry, bw * wipe, bh); ctx.clip();
ctx.fillStyle = hexLum(accent) > 155 ? "#0f1016" : "#ffffff";
ctx.textAlign = "center"; ctx.textBaseline = "middle";
ctx.fillText(title, cx, ry + bh / 2 + (1 - textIn) * tFs * 0.55, bw - u * 0.05);
ctx.restore();

if (subtitle) {
  const sIn = easeOutExpo(prog(t, 0.16, 0.50));
  ctx.save(); ctx.globalAlpha *= sIn;
  ctx.fillStyle = ink;
  ctx.textAlign = "center"; ctx.textBaseline = "top";
  ctx.font = `600 ${Math.round(u * 0.04)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(subtitle, cx, ry + bh + u * 0.045 + (1 - sIn) * 12, maxW);
  ctx.restore();
}
ctx.restore();
```

## 10. Golden Pattern E — Reactive Bezier Area Curve + Tracking Callout
```js
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const prog = (t, t0, t1) => clamp((t - t0) / Math.max(0.001, t1 - t0));
const easeOutExpo = (x) => (x === 1 ? 1 : 1 - Math.pow(2, -10 * x));
const easeInCubic = (x) => x * x * x;
const hexLum = (h) => { const c = String(h || "#000").replace("#", ""); if (c.length !== 6) return 0; return 0.2126*parseInt(c.slice(0,2),16) + 0.7152*parseInt(c.slice(2,4),16) + 0.0722*parseInt(c.slice(4,6),16); };

const bg = params.bgColor || params.bg || "#06090f";
const accent = params.accent || params.accentColor || "#38bdf8";
const ink = params.textColor || params.fg || "#f8fafc";
const title = String(params.title || "GROWTH CURVE");
const subtitle = String(params.subtitle || "");
const rawVals = Array.isArray(params.values) && params.values.length >= 2 ? params.values.map(Number) : [18, 29, 25, 52, 68, 92];
const maxV = Math.max(1, ...rawVals), minV = Math.min(0, ...rawVals), range = Math.max(1, maxV - minV);

const u = Math.min(w, h);
const drawP = easeOutExpo(prog(t, 0.06, Math.min(dur * 0.65, 1.3)));
const outT = easeInCubic(prog(t, Math.max(0.55, dur - 0.24), dur));
const padX = w * 0.1, topY = h * 0.3, cw = w * 0.8, ch = h * 0.46;
const pts = rawVals.map((v, i) => ({ x: padX + (cw * i) / (rawVals.length - 1), y: topY + ch - ((v - minV) / range) * ch, v }));

ctx.save();
ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
ctx.globalAlpha *= (1 - outT);
ctx.textAlign = "left"; ctx.textBaseline = "top";
ctx.font = `800 ${Math.round(u * 0.062)}px system-ui, -apple-system, sans-serif`;
ctx.fillStyle = ink; ctx.fillText(title, padX, h * 0.12, cw);
if (subtitle) {
  ctx.font = `500 ${Math.round(u * 0.032)}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "rgba(148,163,184,0.9)"; ctx.fillText(subtitle, padX, h * 0.20, cw);
}
ctx.strokeStyle = "rgba(148,163,184,0.16)"; ctx.lineWidth = 1;
for (let g = 0; g <= 3; g++) { const gy = topY + (ch * g) / 3; ctx.beginPath(); ctx.moveTo(padX, gy); ctx.lineTo(padX + cw, gy); ctx.stroke(); }

ctx.save(); ctx.beginPath(); ctx.rect(padX - 6, topY - 24, (cw + 12) * drawP, ch + 34); ctx.clip();
const ag = ctx.createLinearGradient(0, topY, 0, topY + ch);
ag.addColorStop(0, accent + "66"); ag.addColorStop(1, accent + "00");
ctx.beginPath(); ctx.moveTo(pts[0].x, topY + ch);
pts.forEach((p, i) => { if (i === 0) ctx.lineTo(p.x, p.y); else { const mx = (pts[i - 1].x + p.x) / 2; ctx.bezierCurveTo(mx, pts[i - 1].y, mx, p.y, p.x, p.y); } });
ctx.lineTo(pts[pts.length - 1].x, topY + ch); ctx.closePath(); ctx.fillStyle = ag; ctx.fill();

ctx.beginPath();
pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else { const mx = (pts[i - 1].x + p.x) / 2; ctx.bezierCurveTo(mx, pts[i - 1].y, mx, p.y, p.x, p.y); } });
ctx.strokeStyle = accent; ctx.lineWidth = Math.max(3, u * 0.0085); ctx.lineCap = "round"; ctx.stroke();
ctx.restore();

const fIdx = drawP * (pts.length - 1), i0 = Math.floor(fIdx), i1 = Math.min(pts.length - 1, i0 + 1), lc = fIdx - i0;
const curX = pts[i0].x + (pts[i1].x - pts[i0].x) * lc, curY = pts[i0].y + (pts[i1].y - pts[i0].y) * lc;
const curV = Math.round(pts[i0].v + (pts[i1].v - pts[i0].v) * lc);
ctx.beginPath(); ctx.arc(curX, curY, Math.max(9, u * 0.022), 0, Math.PI * 2); ctx.fillStyle = accent + "38"; ctx.fill();
ctx.beginPath(); ctx.arc(curX, curY, Math.max(4, u * 0.011), 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
const pw = u * 0.14, ph = u * 0.06, px = clamp(curX - pw / 2, padX, padX + cw - pw), py = Math.max(topY - ph - 12, curY - ph - 16);
ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(px, py, pw, ph, ph / 2); ctx.fill();
ctx.fillStyle = hexLum(accent) > 155 ? "#0f1016" : "#f8fafc";
ctx.textAlign = "center"; ctx.textBaseline = "middle";
ctx.font = `800 ${Math.round(u * 0.032)}px system-ui, -apple-system, sans-serif`;
ctx.fillText(String(curV), px + pw / 2, py + ph / 2);
ctx.restore();
```

## 11. Mandatory Pre-Output QA Gate
1. Direct `(ctx, t, dur, w, h, params)` body — zero uncalled `function draw(...)`.
2. Colors read via `params.bgColor || params.bg`, `params.accent`, `params.textColor` so manual color picker overrides work instantly.
3. No `Math.random()`, `Date.now()`, `requestAnimationFrame`, external assets, or heavy `ctx.filter` blurs.
4. Every `ctx.save()` matches a `ctx.restore()`, and fades use `ctx.globalAlpha *=`.
5. Layouts tested conceptually for **both `16:9` and `9:16`** with `>= 6%` safe margins and zero text overlap.
6. One cohesive 2026 color mood locked across the entire chapter; zero banned flat 2022 dashboard defaults.
