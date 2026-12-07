/**
 * Warm, gentle Nintendo-style procedural Web Audio engine + iOS-safe Japanese voice.
 * Uses a master DynamicsCompressorNode + gentle volume ceiling to prevent clipping
 * and keep sound pleasant for parents sitting nearby.
 */

const COUNT_WORDS = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう', 'じゅう'];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.bgmMode = 'none'; // 'none' | 'field' | 'shop' | 'slide'
    this.lastVoiceAt = 0;
    this.speakTimer = null;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._pauseForBackground();
      } else {
        this._resumeFromBackground();
      }
    });
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.005;
        comp.release.value = 0.12;
        const gain = this.ctx.createGain();
        gain.gain.value = 0.72;
        comp.connect(gain);
        gain.connect(this.ctx.destination);
        this.master = comp;
      }
    }
    if (this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
      this.ctx.resume().catch(() => {});
    }
  }

  _pauseForBackground() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  _resumeFromBackground() {
    if (this.muted) return;
    if (this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
      this.ctx.resume().catch(() => {});
    }
    if (this.bgmMode !== 'none' && !this.bgmTimer) {
      const mode = this.bgmMode;
      this.bgmMode = 'none';
      this.startBgm(mode);
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) {
      this.stopBgm(false);
      if (window.speechSynthesis) {
        try { window.speechSynthesis.cancel(); } catch {}
      }
    } else if (this.bgmMode !== 'none') {
      const mode = this.bgmMode;
      this.bgmMode = 'none';
      this.startBgm(mode);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _note(freq, startOffset, duration, type = 'triangle', gainPeak = 0.13, slideTo = null) {
    if (this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playJump(big = false) {
    this.unlock();
    if (big) {
      this._note(330, 0, 0.24, 'triangle', 0.16, 880);
      this._note(523.25, 0.04, 0.22, 'sine', 0.13, 1174);
    } else {
      this._note(280, 0, 0.14, 'triangle', 0.14, 590);
    }
  }

  playCoin() {
    this.unlock();
    this._note(987.77, 0, 0.08, 'sine', 0.13);
    this._note(1318.51, 0.065, 0.22, 'sine', 0.14);
    this._note(1975.53, 0.065, 0.13, 'triangle', 0.04);
  }

  playStomp() {
    this.unlock();
    this._note(240, 0, 0.09, 'triangle', 0.17, 110);
    this._note(523.25, 0.05, 0.13, 'sine', 0.13, 784);
  }

  playBump() {
    this.unlock();
    this._note(180, 0, 0.08, 'triangle', 0.11, 110);
    this._note(440, 0.03, 0.1, 'sine', 0.1, 587);
  }

  playBell() {
    this.unlock();
    const notes = [1046.5, 1318.5, 1567.98, 2093.0];
    notes.forEach((f, i) => {
      this._note(f, i * 0.055, 0.3, 'sine', 0.13);
      this._note(f * 2, i * 0.055, 0.15, 'triangle', 0.035);
    });
  }

  playPickup() {
    this.unlock();
    this._note(523.25, 0, 0.1, 'triangle', 0.14);
    this._note(659.25, 0.08, 0.1, 'triangle', 0.14);
    this._note(783.99, 0.16, 0.2, 'sine', 0.15);
  }

  playPipe() {
    this.unlock();
    this._note(440, 0, 0.09, 'triangle', 0.12, 300);
    this._note(330, 0.09, 0.09, 'triangle', 0.12, 210);
    this._note(240, 0.18, 0.14, 'triangle', 0.12, 150);
  }

  playBubble() {
    this.unlock();
    this._note(340, 0, 0.14, 'sine', 0.13, 540);
    this._note(420, 0.12, 0.16, 'sine', 0.11, 660);
  }

  playCheckpoint() {
    this.unlock();
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._note(f, i * 0.07, 0.22, 'triangle', 0.13);
    });
  }

  playBuy() {
    this.unlock();
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      this._note(f, i * 0.075, 0.26, 'sine', 0.14);
    });
  }

  playNope() {
    this.unlock();
    this._note(280, 0, 0.1, 'triangle', 0.1, 220);
    this._note(220, 0.1, 0.14, 'triangle', 0.09, 185);
  }

  playGoalFanfare() {
    this.unlock();
    const melody = [
      [523.25, 0.0, 0.12],
      [659.25, 0.12, 0.12],
      [783.99, 0.24, 0.12],
      [1046.5, 0.36, 0.22],
      [880.0, 0.58, 0.14],
      [1046.5, 0.74, 0.48],
    ];
    for (const [f, t, d] of melody) {
      this._note(f, t, d, 'triangle', 0.15);
      this._note(f * 0.5, t, d, 'sine', 0.07);
    }
  }

  playSlideTick() {
    this.unlock();
    this._note(660 + Math.random() * 240, 0, 0.055, 'sine', 0.045, 960);
  }

  playSpringJump() {
    this.unlock();
    this._note(220, 0, 0.16, 'triangle', 0.16, 760);
    this._note(440, 0.06, 0.2, 'sine', 0.15, 1180);
  }

  playRocketBoost() {
    this.unlock();
    this._note(320, 0, 0.24, 'sawtooth', 0.05, 680);
    this._note(640, 0.04, 0.28, 'sine', 0.12, 1280);
  }

  playUpgradeTransform() {
    this.unlock();
    // Mechanical clank + joyful power-up fanfare!
    this._note(180, 0, 0.07, 'square', 0.1, 130);
    this._note(260, 0.09, 0.07, 'square', 0.1, 340);
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
      this._note(f, 0.18 + i * 0.075, 0.28, 'triangle', 0.15);
      this._note(f * 2, 0.18 + i * 0.075, 0.16, 'sine', 0.04);
    });
  }

  playCardGet() {
    this.unlock();
    [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => {
      this._note(f, i * 0.065, 0.25, 'sine', 0.14);
    });
  }

  playSwitchStep(step) {
    // Rising C5 -> E5 -> G5 scale as 1 -> 2 -> 3 switches light up!
    this.unlock();
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    const f = freqs[Math.min(freqs.length - 1, Math.max(0, step - 1))];
    this._note(f, 0, 0.16, 'triangle', 0.16);
    this._note(f * 1.5, 0.05, 0.22, 'sine', 0.1);
  }

  playUnlockChest() {
    this.unlock();
    // Crisp lock click + sparkling unlock chime!
    this._note(320, 0, 0.06, 'square', 0.08, 480);
    [659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
      this._note(f, 0.08 + i * 0.055, 0.26, 'sine', 0.14);
    });
  }

  playLockedClank() {
    this.unlock();
    this._note(210, 0, 0.06, 'triangle', 0.12, 160);
    this._note(180, 0.07, 0.08, 'triangle', 0.1, 140);
  }

  playWonderStart() {
    this.unlock();
    // Magical Mario-Wonder-inspired sparkling harp arpeggio!
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98, 2093.0];
    notes.forEach((f, i) => {
      this._note(f, i * 0.055, 0.34, 'sine', 0.13);
      this._note(f * 1.5, i * 0.055 + 0.02, 0.18, 'triangle', 0.04);
    });
  }

  playWonderSeed() {
    this.unlock();
    const notes = [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0];
    notes.forEach((f, i) => {
      this._note(f, i * 0.065, 0.36, 'triangle', 0.15);
      this._note(f * 2, i * 0.065, 0.2, 'sine', 0.05);
    });
  }

  playBounceMushroom() {
    this.unlock();
    this._note(190, 0, 0.18, 'triangle', 0.18, 680);
    this._note(380, 0.05, 0.22, 'sine', 0.14, 1080);
  }

  playCrumbleShake() {
    this.unlock();
    this._note(170, 0, 0.05, 'triangle', 0.09, 130);
    this._note(210, 0.06, 0.05, 'triangle', 0.08, 150);
  }

  playGoalPoleSlide() {
    this.unlock();
    const notes = [392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._note(f, i * 0.075, 0.14, 'triangle', 0.13);
    });
  }

  playGoalTopFanfare() {
    this.unlock();
    // Extra-triumphant top-of-pole fanfare!
    const melody = [
      [523.25, 0.0, 0.11],
      [659.25, 0.1, 0.11],
      [783.99, 0.2, 0.11],
      [1046.5, 0.3, 0.18],
      [987.77, 0.48, 0.11],
      [1046.5, 0.6, 0.14],
      [1318.51, 0.76, 0.22],
      [1567.98, 1.0, 0.55],
    ];
    for (const [f, t, d] of melody) {
      this._note(f, t, d, 'triangle', 0.16);
      this._note(f * 0.5, t, d, 'sine', 0.08);
    }
  }

  playFirework() {
    this.unlock();
    // Whistle up + festive pop sparkle!
    const base = 680 + Math.random() * 340;
    this._note(base * 0.6, 0, 0.14, 'sine', 0.08, base * 1.4);
    this._note(base * 1.5, 0.15, 0.18, 'triangle', 0.11, base * 0.8);
    this._note(base * 2.0, 0.17, 0.22, 'sine', 0.08, base * 1.2);
  }

  playVehicleSound(kind) {
    this.unlock();
    if (kind === 'police') {
      // Gentle cute police siren
      this._note(620, 0, 0.22, 'sine', 0.12, 920);
      this._note(920, 0.22, 0.22, 'sine', 0.12, 620);
    } else if (kind === 'fire') {
      // Cheerful fire bell clang-clang!
      this._note(1180, 0, 0.14, 'triangle', 0.14);
      this._note(1180, 0.16, 0.14, 'triangle', 0.14);
      this._note(780, 0.32, 0.24, 'sine', 0.11, 560);
    } else if (kind === 'ambulance') {
      // Classic Japanese pi-po pi-po!
      this._note(960, 0, 0.18, 'sine', 0.12);
      this._note(770, 0.19, 0.2, 'sine', 0.12);
      this._note(960, 0.4, 0.18, 'sine', 0.12);
      this._note(770, 0.59, 0.22, 'sine', 0.12);
    } else if (kind === 'shinkansen') {
      // Sleek Shinkansen chime + swoosh
      this._note(523.25, 0, 0.14, 'sine', 0.13);
      this._note(659.25, 0.14, 0.14, 'sine', 0.13);
      this._note(783.99, 0.28, 0.3, 'triangle', 0.14, 1046.5);
    } else if (kind === 'excavator' || kind === 'dump') {
      // Friendly rumble + horn honk!
      this._note(160, 0, 0.12, 'triangle', 0.14, 120);
      this._note(392, 0.14, 0.12, 'triangle', 0.14);
      this._note(392, 0.28, 0.16, 'triangle', 0.14);
    } else {
      // Cute car honk-honk!
      this._note(440, 0, 0.1, 'triangle', 0.14);
      this._note(554.37, 0.13, 0.14, 'triangle', 0.14);
    }
  }

  speakCount(n) {
    const word = COUNT_WORDS[n];
    if (word) this.speak(word, true);
  }

  speak(word, allowRapid = false) {
    if (this.muted || !('speechSynthesis' in window)) return;
    const now = performance.now();
    if (!allowRapid && now - this.lastVoiceAt < 500) return;
    this.lastVoiceAt = now;
    if (this.speakTimer) clearTimeout(this.speakTimer);

    const run = () => {
      try {
        const u = new SpeechSynthesisUtterance(word);
        u.lang = 'ja-JP';
        u.rate = 0.98;
        u.pitch = 1.18;
        u.volume = 0.82;
        window.speechSynthesis.speak(u);
      } catch {
        // Ignore if speech synthesis is unavailable
      }
    };

    // iOS Safari quirk: avoid calling speak() in the same tick as cancel()
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
        this.speakTimer = setTimeout(run, 60);
      } else {
        run();
      }
    } catch {
      run();
    }
  }

  startBgm(mode) {
    if (this.bgmMode === mode && this.bgmTimer) return;
    this.bgmMode = mode;
    this.stopBgm(false);
    if (this.muted || mode === 'none') return;

    this.bgmStep = 0;
    // Gentle music-box / marimba melodies with breathing rests so parents don't get fatigued
    const fieldMelody = [
      523.25, 0, 659.25, 783.99,
      659.25, 0, 587.33, 0,
      523.25, 587.33, 659.25, 0,
      783.99, 0, 659.25, 0,
      880.00, 0, 783.99, 659.25,
      587.33, 0, 523.25, 0,
      587.33, 659.25, 523.25, 0,
      0, 0, 0, 0,
    ];
    const shopMelody = [
      392.00, 0, 523.25, 0,
      659.25, 587.33, 523.25, 0,
      440.00, 0, 523.25, 0,
      587.33, 0, 0, 0,
      392.00, 0, 493.88, 0,
      587.33, 659.25, 523.25, 0,
      0, 0, 0, 0,
    ];
    const slideMelody = [
      659.25, 783.99, 880.00, 0,
      1046.5, 880.00, 783.99, 0,
      783.99, 880.00, 1046.5, 0,
      1174.66, 1046.5, 880.00, 0,
    ];
    const wonderMelody = [
      523.25, 783.99, 987.77, 1046.5,
      880.00, 1174.66, 1046.5, 0,
      659.25, 987.77, 1174.66, 1318.51,
      1046.5, 987.77, 783.99, 0,
    ];

    const tempoMs = mode === 'wonder' ? 155 : mode === 'slide' ? 165 : mode === 'shop' ? 320 : 250;
    const seq =
      mode === 'wonder' ? wonderMelody :
      mode === 'slide' ? slideMelody :
      mode === 'shop' ? shopMelody :
      fieldMelody;

    this.bgmTimer = setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const f = seq[this.bgmStep % seq.length];
      if (f > 0) {
        this._note(f, 0, tempoMs * 0.0009, 'sine', 0.036);
        if (this.bgmStep % 4 === 0) {
          this._note(f * 0.5, 0, tempoMs * 0.0014, 'triangle', 0.022);
        }
      }
      this.bgmStep++;
    }, tempoMs);
  }

  stopBgm(resetMode = true) {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    if (resetMode) this.bgmMode = 'none';
  }
}
