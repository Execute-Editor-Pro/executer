/* Executor PRO — Phase 2: Offline Canvas Lottie Layer Engine (4 GB RAM Safe) */
(function () {
  if (window.LottieEngine) return;

  const LS_KEY = "executor_lottie_lib_v1";
  const MAX_POOL = 8; // LRU cap for 4 GB RAM Android phones
  const _library = new Map(); // id -> { id, name, data, addedAt }
  const _pool = new Map();    // poolKey -> { canvas, ctx, anim, lastUsed, w, h, totalFrames, fr, ip, op }

  function _hexToRgbNorm(hex) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex || "").trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }

  function _deepClone(obj) {
    try { return JSON.parse(JSON.stringify(obj)); } catch { return null; }
  }

  // Safely remap static solid fill/stroke vector colors (ty: "fl" | "st") inside Lottie JSON
  function _recolorShapes(items, rgbaNorm) {
    if (!Array.isArray(items) || !rgbaNorm) return;
    for (const it of items) {
      if (!it || typeof it !== "object") continue;
      if ((it.ty === "fl" || it.ty === "st") && it.c && it.c.a === 0 && Array.isArray(it.c.k) && it.c.k.length >= 3) {
        it.c.k = [rgbaNorm[0], rgbaNorm[1], rgbaNorm[2], it.c.k.length >= 4 ? it.c.k[3] : 1];
      }
      if (Array.isArray(it.it)) _recolorShapes(it.it, rgbaNorm);
    }
  }

  function recolorLottieData(rawData, hexColor) {
    const cloned = _deepClone(rawData);
    if (!cloned || !hexColor) return cloned;
    const rgbaNorm = _hexToRgbNorm(hexColor);
    if (!rgbaNorm) return cloned;
    const walkLayers = (layers) => {
      if (!Array.isArray(layers)) return;
      for (const l of layers) {
        if (l && Array.isArray(l.shapes)) _recolorShapes(l.shapes, rgbaNorm);
      }
    };
    walkLayers(cloned.layers);
    if (Array.isArray(cloned.assets)) {
      for (const a of cloned.assets) {
        if (a && Array.isArray(a.layers)) walkLayers(a.layers);
      }
    }
    return cloned;
  }

  function _saveLibrary() {
    try {
      const obj = {};
      for (const [id, rec] of _library.entries()) {
        obj[id] = { id: rec.id, name: rec.name, data: rec.data, addedAt: rec.addedAt };
      }
      localStorage.setItem(LS_KEY, JSON.stringify(obj));
    } catch (e) {
      console.warn("LottieEngine save failed (quota?):", e);
    }
  }

  function _loadLibrary() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== "object") return;
      for (const k of Object.keys(obj)) {
        const rec = obj[k];
        if (rec && rec.data && typeof rec.data === "object") {
          _library.set(String(rec.id || k), {
            id: String(rec.id || k),
            name: String(rec.name || k),
            data: rec.data,
            addedAt: Number(rec.addedAt) || Date.now(),
          });
        }
      }
    } catch {}
  }

  function _nextId() {
    let n = 1;
    while (_library.has("lottie_" + n)) n++;
    return "lottie_" + n;
  }

  function _evictPoolIfNeeded() {
    if (_pool.size < MAX_POOL) return;
    let oldestKey = null;
    let oldestTs = Infinity;
    for (const [k, entry] of _pool.entries()) {
      if (entry.lastUsed < oldestTs) {
        oldestTs = entry.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      const e = _pool.get(oldestKey);
      try { if (e && e.anim && typeof e.anim.destroy === "function") e.anim.destroy(); } catch {}
      _pool.delete(oldestKey);
    }
  }

  function _invalidateById(lottieId) {
    for (const [k, entry] of Array.from(_pool.entries())) {
      if (k.startsWith(lottieId + "::")) {
        try { if (entry && entry.anim && typeof entry.anim.destroy === "function") entry.anim.destroy(); } catch {}
        _pool.delete(k);
      }
    }
  }

  function addJson(name, jsonObj, forcedId) {
    if (!jsonObj || typeof jsonObj !== "object" || !Array.isArray(jsonObj.layers)) {
      throw new Error("Invalid Lottie JSON (missing layers[])");
    }
    const id = forcedId ? String(forcedId) : _nextId();
    _library.set(id, { id, name: String(name || id), data: jsonObj, addedAt: Date.now() });
    _invalidateById(id);
    _saveLibrary();
    _refreshBadge();
    return id;
  }

  function remove(id) {
    const k = String(id || "");
    if (!_library.has(k)) return false;
    _invalidateById(k);
    _library.delete(k);
    _saveLibrary();
    _refreshBadge();
    return true;
  }

  function list() {
    return Array.from(_library.values()).map((r) => ({ id: r.id, name: r.name, addedAt: r.addedAt }));
  }

  function get(id) {
    return _library.get(String(id || "")) || null;
  }

  function _getOrCreateInstance(lottieId, colorHex, w, h) {
    const rec = _library.get(String(lottieId || ""));
    if (!rec) return null;
    const lib = window.lottie || window.bodymovin;
    if (!lib || typeof lib.loadAnimation !== "function") return null;

    const clrKey = String(colorHex || "").toLowerCase();
    const poolKey = `${rec.id}::${clrKey}`;
    const existing = _pool.get(poolKey);
    if (existing) {
      existing.lastUsed = Date.now();
      return existing;
    }

    _evictPoolIfNeeded();
    const cw = Math.max(64, Math.min(1024, Math.round(w || 512)));
    const ch = Math.max(64, Math.min(1024, Math.round(h || 512)));
    const off = document.createElement("canvas");
    off.width = cw;
    off.height = ch;
    const offCtx = off.getContext("2d");
    if (!offCtx) return null;

    const animData = clrKey ? recolorLottieData(rec.data, clrKey) : _deepClone(rec.data);
    const anim = lib.loadAnimation({
      renderer: "canvas",
      loop: false,
      autoplay: false,
      animationData: animData,
      rendererSettings: {
        context: offCtx,
        clearCanvas: true,
        preserveAspectRatio: "xMidYMid meet",
      },
    });

    const ip = Number(animData.ip) || 0;
    const op = Number(animData.op) || 60;
    const fr = Number(animData.fr) || 30;
    const entry = {
      canvas: off,
      ctx: offCtx,
      anim,
      ip,
      op,
      fr,
      totalFrames: Math.max(1, op - ip),
      lastUsed: Date.now(),
    };
    _pool.set(poolKey, entry);
    return entry;
  }

  function _drawPlaceholder(ctx, x, y, lw, lh, label, accent) {
    ctx.save();
    ctx.strokeStyle = accent || "#2dd4bf";
    ctx.fillStyle = "rgba(15,23,42,0.72)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - lw * 0.5, y - lh * 0.5, lw, lh, 12) : ctx.rect(x - lw * 0.5, y - lh * 0.5, lw, lh);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = accent || "#2dd4bf";
    ctx.font = `700 ${Math.max(14, Math.round(Math.min(lw, lh) * 0.14))}px "Montserrat", "Inter", "Roboto", Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y);
    ctx.restore();
  }

  function drawLayer(ctx, lottieId, x, y, lw, lh, localT, opts) {
    const o = opts || {};
    const speed = Number.isFinite(Number(o.speed)) ? Math.max(0.05, Number(o.speed)) : 1.0;
    const loop = o.loop !== false;
    const color = o.color || "";
    const inst = _getOrCreateInstance(lottieId, color, lw, lh);
    if (!inst) {
      const hasLib = !!(window.lottie || window.bodymovin);
      const lbl = !hasLib ? "LOTTIE PLAYER PENDING" : (lottieId ? `LOTTIE: ${lottieId}` : "UPLOAD LOTTIE");
      _drawPlaceholder(ctx, x, y, lw, lh, lbl, color || "#2dd4bf");
      return false;
    }

    const rawFrame = Math.max(0, Number(localT) || 0) * speed * inst.fr;
    const relFrame = loop
      ? (rawFrame % inst.totalFrames)
      : Math.min(inst.totalFrames - 0.001, rawFrame);
    const targetFrame = inst.ip + relFrame;

    if (inst.ctx && typeof inst.ctx.clearRect === "function") {
      inst.ctx.clearRect(0, 0, inst.canvas.width, inst.canvas.height);
    }
    if (inst.anim && typeof inst.anim.goToAndStop === "function") {
      inst.anim.goToAndStop(targetFrame, true);
    }
    ctx.drawImage(inst.canvas, x - lw * 0.5, y - lh * 0.5, lw, lh);
    return true;
  }

  function clearPool() {
    for (const [, entry] of _pool.entries()) {
      try { if (entry && entry.anim && typeof entry.anim.destroy === "function") entry.anim.destroy(); } catch {}
    }
    _pool.clear();
  }

  let _badgeEl = null;
  function _refreshBadge() {
    if (_badgeEl) _badgeEl.textContent = `+ Lottie (${_library.size})`;
  }

  // Safe DOM injection into Material Card beside #openGfxFromMediaBtn
  function _mountMaterialUploadBtn() {
    try {
      const anchor = document.getElementById("openGfxFromMediaBtn");
      if (!anchor || !anchor.parentNode || document.getElementById("lottieUploadBtn")) return;

      const fileInp = document.createElement("input");
      fileInp.type = "file";
      fileInp.id = "lottieUploadInput";
      fileInp.accept = ".json,application/json";
      fileInp.multiple = true;
      fileInp.hidden = true;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "lottieUploadBtn";
      btn.className = "btn";
      btn.textContent = `+ Lottie (${_library.size})`;
      btn.title = "Upload free Lottie (.json) animations (100% offline)";
      _badgeEl = btn;

      btn.addEventListener("click", () => fileInp.click());
      fileInp.addEventListener("change", async (e) => {
        const files = Array.from((e.target && e.target.files) || []);
        let okCount = 0;
        for (const f of files) {
          try {
            const txt = await f.text();
            const parsed = JSON.parse(txt);
            addJson(f.name.replace(/\.json$/i, ""), parsed);
            okCount++;
          } catch (err) {
            console.warn("Invalid Lottie file:", f.name, err);
          }
        }
        fileInp.value = "";
        if (typeof window.showToast === "function") {
          window.showToast(okCount ? `${okCount} Lottie added (offline ready) ✓` : "Invalid Lottie .json file");
        }
      });

      anchor.parentNode.appendChild(btn);
      anchor.parentNode.appendChild(fileInp);
    } catch {}
  }

  const _SLOTS_KEY = "executor_lottie_slots_v1";
  let _slots = [];
  let _slotBoxEl = null;

  function _saveSlots() {
    try { localStorage.setItem(_SLOTS_KEY, JSON.stringify(_slots)); } catch {}
  }
  function _loadSlots() {
    try {
      const raw = localStorage.getItem(_SLOTS_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) _slots = arr;
      }
    } catch {}
  }
  function ingestSlots(list, append) {
    const arr = Array.isArray(list) ? list : [];
    const norm = arr
      .filter((s) => s && typeof s === "object" && (s.id || s.lottieId || s.name))
      .map((s, i) => ({
        id: String(s.id || s.lottieId || ("lottie_" + (i + 1))).trim(),
        name: String(s.name || s.label || s.purpose || s.id || ("Lottie " + (i + 1))).trim(),
        searchQuery: String(s.searchQuery || s.query || s.prompt || "").trim(),
        purpose: String(s.purpose || "").trim(),
        color: String(s.color || "#2dd4bf").trim(),
        searchUrl: String(s.searchUrl || "").trim(),
        downloadUrl: String(s.downloadUrl || "").trim(),
      }));
    if (!append) _slots = norm;
    else {
      norm.forEach((ns) => {
        const idx = _slots.findIndex((x) => x.id === ns.id);
        if (idx >= 0) _slots[idx] = ns;
        else _slots.push(ns);
      });
    }
    _saveSlots();
    _renderSlotButtons();
    return _slots.slice();
  }
  function getSlots() {
    return _slots.slice();
  }
  function _renderSlotButtons() {
    try {
      const anchor = document.getElementById("openGfxFromMediaBtn");
      if (!anchor || !anchor.parentNode) return;
      if (!_slotBoxEl) {
        _slotBoxEl = document.getElementById("lottieSlotList");
        if (!_slotBoxEl) {
          _slotBoxEl = document.createElement("div");
          _slotBoxEl.id = "lottieSlotList";
          _slotBoxEl.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;width:100%;";
          anchor.parentNode.appendChild(_slotBoxEl);
        }
      }
      _slotBoxEl.innerHTML = "";
      if (!_slots.length) return;
      _slots.forEach((slot) => {
        const filled = _library.has(slot.id);
        const sBtn = document.createElement("button");
        sBtn.type = "button";
        sBtn.className = "btn";
        sBtn.style.cssText = "font-size:11px;padding:4px 8px;border-radius:8px;" + (filled ? "border-color:#2dd4bf;color:#2dd4bf;" : "");
        sBtn.textContent = filled ? `✓ ${slot.id}: ${slot.name}` : `⬆ ${slot.id}: ${slot.name}`;
        sBtn.title = slot.searchQuery ? `LottieFiles search: ${slot.searchQuery}` : (slot.purpose || "Upload Lottie .json");
        const sInp = document.createElement("input");
        sInp.type = "file";
        sInp.accept = ".json,application/json";
        sInp.hidden = true;
        sBtn.addEventListener("click", () => sInp.click());
        sInp.addEventListener("change", async (e) => {
          const f = e.target && e.target.files && e.target.files[0];
          if (!f) return;
          try {
            const parsed = JSON.parse(await f.text());
            addJson(slot.name || f.name.replace(/\.json$/i, ""), parsed, slot.id);
            if (typeof window.showToast === "function") window.showToast(`${slot.id} uploaded ✓`);
            _renderSlotButtons();
          } catch (err) {
            if (typeof window.showToast === "function") window.showToast("Invalid Lottie .json file");
          }
          sInp.value = "";
        });
        _slotBoxEl.appendChild(sBtn);
        _slotBoxEl.appendChild(sInp);
      });
    } catch {}
  }

  _loadLibrary();
  _loadSlots();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { _mountMaterialUploadBtn(); _renderSlotButtons(); });
  } else {
    _mountMaterialUploadBtn();
    _renderSlotButtons();
  }

  window.LottieEngine = {
    addJson,
    remove,
    list,
    get,
    ingestSlots,
    getSlots,
    drawLayer,
    recolorLottieData,
    clearPool,
    poolSize: () => _pool.size,
  };
})();
