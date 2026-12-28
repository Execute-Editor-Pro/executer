
      (function () {
        const KEY = "executorAudioEnginePrefsV1";
        const PRESETS = {
          documentary: { autoDuck: true, duckDb: 14, musicPct: 22, sfxPct: 90, voiceClarity: 1.15, reverbPct: 18 },
          explainer:   { autoDuck: true, duckDb: 12, musicPct: 18, sfxPct: 70, voiceClarity: 1.10, reverbPct: 8  },
          energy:      { autoDuck: true, duckDb: 10, musicPct: 34, sfxPct: 100, voiceClarity: 1.05, reverbPct: 12 },
          warm:        { autoDuck: true, duckDb: 15, musicPct: 16, sfxPct: 55, voiceClarity: 1.08, reverbPct: 22 }
        };
        const $s = (id) => document.getElementById(id);

        function loadPrefs() {
          try {
            const p = JSON.parse(localStorage.getItem(KEY) || "{}");
            return {
              preset: p.preset || "explainer",
              autoDuck: p.autoDuck !== false,
              duckDb: Number.isFinite(Number(p.duckDb)) ? Number(p.duckDb) : 12,
              musicPct: Number.isFinite(Number(p.musicPct)) ? Number(p.musicPct) : 22,
              sfxPct: Number.isFinite(Number(p.sfxPct)) ? Number(p.sfxPct) : 85,
              voiceClarity: Number.isFinite(Number(p.voiceClarity)) ? Number(p.voiceClarity) : 1.1,
              reverbPct: Number.isFinite(Number(p.reverbPct)) ? Number(p.reverbPct) : 10,
              voiceMuted: Boolean(p.voiceMuted),
              musicMuted: Boolean(p.musicMuted),
              sfxMuted: Boolean(p.sfxMuted)
            };
          } catch {
            return { preset: "explainer", autoDuck: true, duckDb: 12, musicPct: 22, sfxPct: 85, voiceClarity: 1.1, reverbPct: 10, voiceMuted: false, musicMuted: false, sfxMuted: false };
          }
        }
        function savePrefs(p) {
          try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {}
        }

        function renderUi() {
          const p = loadPrefs();
          if ($s("sdPresetSel")) $s("sdPresetSel").value = p.preset || "custom";
          if ($s("sdAutoDuckChk")) $s("sdAutoDuckChk").checked = p.autoDuck;
          if ($s("sdDuckSlider")) $s("sdDuckSlider").value = String(p.duckDb);
          if ($s("sdDuckVal")) $s("sdDuckVal").textContent = `-${p.duckDb} dB`;
          if ($s("sdMusicSlider")) $s("sdMusicSlider").value = String(p.musicPct);
          if ($s("sdMusicVal")) $s("sdMusicVal").textContent = `${p.musicPct}%`;
          if ($s("sdSfxSlider")) $s("sdSfxSlider").value = String(p.sfxPct);
          if ($s("sdSfxVal")) $s("sdSfxVal").textContent = `${p.sfxPct}%`;
          if ($s("sdVoiceSlider")) $s("sdVoiceSlider").value = String(p.voiceClarity);
          if ($s("sdVoiceVal")) $s("sdVoiceVal").textContent = `${Number(p.voiceClarity).toFixed(2)}x`;
          if ($s("sdReverbSlider")) $s("sdReverbSlider").value = String(p.reverbPct);
          if ($s("sdReverbVal")) $s("sdReverbVal").textContent = `${p.reverbPct}%`;

          // Sync the #winSfxLibrary duplicate ducking widgets too
          if ($s("sfxAutoDuckChk")) $s("sfxAutoDuckChk").checked = p.autoDuck;
          if ($s("sfxAutoDuckSlider")) $s("sfxAutoDuckSlider").value = String(p.duckDb);
          if ($s("sfxAutoDuckVal")) $s("sfxAutoDuckVal").textContent = `-${p.duckDb} dB`;

          document.querySelectorAll(".sd-mute-btn").forEach((btn) => {
            const layer = btn.getAttribute("data-layer");
            const muted = layer === "voice" ? p.voiceMuted : (layer === "music" ? p.musicMuted : p.sfxMuted);
            const label = layer === "voice" ? "🎙 Voice" : (layer === "music" ? "🎵 Music" : "🔊 SFX");
            btn.textContent = `${label}: ${muted ? "MUTED" : "ON"}`;
            btn.style.background = muted ? "rgba(239,68,68,0.22)" : "rgba(34,197,94,0.16)";
            btn.style.borderColor = muted ? "rgba(239,68,68,0.55)" : "rgba(34,197,94,0.42)";
            btn.style.color = muted ? "#fca5a5" : "#86efac";
          });
        }

        window.SoundDesignUI = { getPrefs: loadPrefs, renderUi };

        document.addEventListener("click", (ev) => {
          const openBtn = ev.target && ev.target.closest ? ev.target.closest("#openSoundDesignBtn") : null;
          if (openBtn) {
            const w = $s("winSoundDesign");
            if (w) w.classList.add("open");
            renderUi();
            return;
          }
          const libBtn = ev.target && ev.target.closest ? ev.target.closest("#sdOpenSfxLibBtn") : null;
          if (libBtn) {
            const wl = $s("winSfxLibrary");
            if (wl) wl.classList.add("open");
            return;
          }
          const muteBtn = ev.target && ev.target.closest ? ev.target.closest(".sd-mute-btn") : null;
          if (muteBtn) {
            const layer = muteBtn.getAttribute("data-layer");
            const p = loadPrefs();
            if (layer === "voice") p.voiceMuted = !p.voiceMuted;
            else if (layer === "music") p.musicMuted = !p.musicMuted;
            else if (layer === "sfx") p.sfxMuted = !p.sfxMuted;
            savePrefs(p);
            renderUi();
          }
        });

        document.addEventListener("change", (ev) => {
          const id = ev.target && ev.target.id;
          if (id === "sdPresetSel") {
            const name = ev.target.value;
            const p = loadPrefs();
            p.preset = name;
            if (PRESETS[name]) Object.assign(p, PRESETS[name]);
            savePrefs(p);
            renderUi();
          } else if (id === "sdAutoDuckChk") {
            const p = loadPrefs();
            p.autoDuck = Boolean(ev.target.checked);
            p.preset = "custom";
            savePrefs(p);
            renderUi();
          }
        });

        document.addEventListener("input", (ev) => {
          const id = ev.target && ev.target.id;
          const val = Number(ev.target && ev.target.value);
          if (!["sdDuckSlider", "sdMusicSlider", "sdSfxSlider", "sdVoiceSlider", "sdReverbSlider"].includes(id)) return;
          const p = loadPrefs();
          if (id === "sdDuckSlider") p.duckDb = val;
          else if (id === "sdMusicSlider") p.musicPct = val;
          else if (id === "sdSfxSlider") p.sfxPct = val;
          else if (id === "sdVoiceSlider") p.voiceClarity = val;
          else if (id === "sdReverbSlider") p.reverbPct = val;
          p.preset = "custom";
          savePrefs(p);
          renderUi();
        });

        setTimeout(renderUi, 250);
      })();
    