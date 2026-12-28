
      (function () {
        let _lastT = -1;
        let _firedIds = new Set();
        let _curDuckGain = 1.0;

        function isSpeakingAt(words, t) {
          if (!Array.isArray(words) || !words.length) return false;
          for (let i = 0; i < words.length; i++) {
            const w = words[i];
            if (!w) continue;
            const s = Number(w.start);
            const e = Number(w.end);
            if (Number.isFinite(s) && Number.isFinite(e) && t >= s - 0.14 && t <= e + 0.18) {
              return true;
            }
          }
          return false;
        }

        function computeMusicFxFactor(effects, t) {
          let factor = 1.0;
          let muffled = false;
          if (!Array.isArray(effects) || !effects.length) return { factor, muffled };
          for (let i = 0; i < effects.length; i++) {
            const fx = effects[i];
            if (!fx) continue;
            const s = Number(fx.start != null ? fx.start : fx.time);
            const e = Number(fx.end != null ? fx.end : (s + (Number(fx.duration) || 1.2)));
            if (!Number.isFinite(s) || t < s || t > e) continue;
            const kind = String(fx.type || fx.effect || fx.kind || "").toLowerCase();
            if (kind.includes("silence") || kind.includes("drop")) {
              factor = 0.0;
            } else if (kind.includes("duck")) {
              factor = Math.min(factor, 0.31);
            } else if (kind.includes("muffle") || kind.includes("lowpass") || kind.includes("underwater")) {
              factor = Math.min(factor, 0.52);
              muffled = true;
            }
          }
          return { factor, muffled };
        }

        function tick() {
          const mv = document.getElementById("mainVideo");
          const wb = window.__whisperStateBridge;
          const lib = window.ExecutorSfxLib;
          if (!mv || !wb || !lib) return;

          if (mv.paused) {
            _lastT = mv.currentTime || 0;
            return;
          }

          const t = Number(mv.currentTime) || 0;
          if (t < _lastT - 0.3 || t > _lastT + 1.5) {
            _firedIds.clear();
            _lastT = t;
          }

          const wState = wb.get();
          const aState = (typeof wb.getAudioState === "function") ? wb.getAudioState() : { musicEffects: [], sfxCues: [], sfxAssetKeys: [], sfxVol: 0.85, musicVolSlider: 0.25 };
          const sdPrefs = window.SoundDesignUI ? window.SoundDesignUI.getPrefs() : { autoDuck: true, duckDb: 12, musicPct: 22, sfxPct: 85, voiceMuted: false, musicMuted: false, sfxMuted: false };
          const libPrefs = (typeof lib.getPrefs === "function") ? lib.getPrefs() : { autoDuck: true, duckDb: 12 };
          const useDuck = sdPrefs.autoDuck !== false && libPrefs.autoDuck !== false;
          const duckDb = Number.isFinite(sdPrefs.duckDb) ? sdPrefs.duckDb : (libPrefs.duckDb || 12);

          // Voice mute sync
          try { mv.muted = Boolean(sdPrefs.voiceMuted); } catch {}

          // 1. Speech-reactive Auto-Ducking + musicEffects[] envelope
          let targetGain = sdPrefs.musicMuted ? 0.0 : 1.0;
          if (!sdPrefs.musicMuted && useDuck && isSpeakingAt(wState.words, t)) {
            targetGain = Math.pow(10, -Math.max(4, Math.min(20, duckDb)) / 20);
          }
          const fxRes = computeMusicFxFactor(aState.musicEffects, t);
          targetGain *= fxRes.factor;
          _curDuckGain += (targetGain - _curDuckGain) * 0.22;

          // Apply softly to any active music <audio> element (respecting base slider volume)
          const baseM = Number.isFinite(sdPrefs.musicPct) ? Math.max(0, Math.min(1, sdPrefs.musicPct / 100)) : (Number.isFinite(aState.musicVolSlider) ? Math.max(0, Math.min(1, aState.musicVolSlider)) : 0.25);
          document.querySelectorAll("audio").forEach((el) => {
            try {
              if (!el.paused && el.id !== "voiceAudio") {
                el.volume = Math.max(0, Math.min(1, baseM * _curDuckGain));
              }
            } catch {}
          });

          // 2. Hybrid SFX Trigger (only for cues without an uploaded .mat-s-file override)
          const cues = aState.sfxCues || [];
          const uploadedKeys = new Set(aState.sfxAssetKeys || []);
          for (let i = 0; i < cues.length; i++) {
            const c = cues[i];
            if (!c) continue;
            const ct = Number(c.time != null ? c.time : c.start);
            if (!Number.isFinite(ct)) continue;
            const uid = `${i}_${ct.toFixed(2)}`;
            if (_firedIds.has(uid)) continue;
            if (ct > _lastT - 0.05 && ct <= t + 0.04) {
              _firedIds.add(uid);
              const keyMatch = c.assetKey && uploadedKeys.has(c.assetKey);
              if (!keyMatch && !sdPrefs.sfxMuted) {
                const sfxMult = Number.isFinite(sdPrefs.sfxPct) ? (sdPrefs.sfxPct / 100) : 0.85;
                const vol = Math.max(0.05, Math.min(1.0, (Number(c.volume) || 0.8) * sfxMult));
                lib.playCue(c, {
                  volume: vol,
                  pan: Number.isFinite(Number(c.pan)) ? Number(c.pan) : 0,
                  pitch: Number.isFinite(Number(c.pitch)) ? Number(c.pitch) : 1.0
                });
              }
            }
          }

          _lastT = t;
        }

        window.LiveSoundEngine = {
          getCurrentDuckGain: () => Number(_curDuckGain.toFixed(3)),
          resetFired: () => _firedIds.clear()
        };

        setInterval(tick, 65);
      })();
    