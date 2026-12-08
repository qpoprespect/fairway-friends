// Procedural audio engine: every sound effect, ambience and music track is synthesized with WebAudio.

export class AudioEngine {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ambientNodes = [];
    this.musicTimer = null;
    this.musicOn = false;
    this.rollGain = null;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    // drunk ears: a low-pass + volume dip between the mix and the speakers (setMuffle)
    this.muffle = ctx.createBiquadFilter(); this.muffle.type = 'lowpass'; this.muffle.frequency.value = 20000;
    this.muffleGain = ctx.createGain();
    this.master.connect(this.muffle).connect(this.muffleGain).connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.connect(this.master);
    this.amb = ctx.createGain(); this.amb.connect(this.master);
    // reverb send for crowd / music
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.2, 2.5);
    const rg = ctx.createGain(); rg.gain.value = 0.25;
    this.reverb.connect(rg).connect(this.master);
    this.noiseBuf = this._noise(2);
    this.applaudBuf = this._applause(4);
    this.applyVolumes();
    // continuous rolling sound
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    this.rollGain = ctx.createGain(); this.rollGain.gain.value = 0;
    src.connect(f).connect(this.rollGain).connect(this.sfx);
    src.start();
    this.rollFilter = f;
    if (this.pendingMusic) { this.playMusic(this.pendingMusic); this.pendingMusic = null; }
    if (this.pendingAmbient) { this.setAmbient(this.pendingAmbient); this.pendingAmbient = null; }
  }

  /** 0 = normal hearing, 1 = underwater (very drunk). */
  setMuffle(w) {
    if (!this.ctx || !this.muffle) return;
    w = Math.max(0, Math.min(1, w));
    if (Math.abs(w - (this._muf || 0)) < 0.01) return;
    this._muf = w;
    const t = this.ctx.currentTime;
    this.muffle.frequency.setTargetAtTime(20000 * Math.pow(1 - w, 3) + 300 * w + 200, t, 0.3);
    this.muffleGain.gain.setTargetAtTime(1 - 0.55 * w, t, 0.3);
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = this.settings;
    this.master.gain.value = s.master;
    this.sfx.gain.value = s.sfx;
    this.music.gain.value = s.music * 0.55;
    this.amb.gain.value = s.sfx * 0.6;
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  _noise(sec) {
    const ctx = this.ctx;
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  _impulse(sec, decay) {
    const ctx = this.ctx;
    const b = ctx.createBuffer(2, ctx.sampleRate * sec, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, decay);
    }
    return b;
  }
  _applause(sec) {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const b = ctx.createBuffer(2, sr * sec, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      const claps = sec * 260;
      for (let k = 0; k < claps; k++) {
        const start = Math.floor(Math.random() * (d.length - 2000));
        const len = 300 + Math.random() * 600;
        const amp = 0.15 + Math.random() * 0.35;
        for (let i = 0; i < len; i++) d[start + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / (len * 0.18));
      }
      for (let i = 0; i < d.length; i++) {
        const env = Math.min(1, i / (sr * 0.15)) * Math.pow(1 - i / d.length, 1.4);
        d[i] *= env * 0.5;
      }
    }
    return b;
  }

  _env(g, t, a, peak, d) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  _noiseBurst({ type = 'bandpass', freq = 1000, q = 1, peak = 0.5, a = 0.005, d = 0.2, dest = this.sfx, t = this.now, freqEnd, rate = 1 }) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + a + d);
    const g = ctx.createGain();
    this._env(g, t, a, peak, d);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + a + d + 0.05);
    return g;
  }

  _tone({ type = 'sine', freq = 440, freqEnd, peak = 0.3, a = 0.005, d = 0.3, dest = this.sfx, t = this.now, detune = 0 }) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + a + d);
    const g = ctx.createGain();
    this._env(g, t, a, peak, d);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + a + d + 0.05);
    return o;
  }

  // ------------------------------------------------------------------ UI
  click() { if (!this.ctx) return; this._tone({ type: 'triangle', freq: 880, freqEnd: 1320, peak: 0.12, d: 0.06 }); }
  hover() { if (!this.ctx) return; this._tone({ type: 'sine', freq: 1500, peak: 0.03, d: 0.04 }); }
  back() { if (!this.ctx) return; this._tone({ type: 'triangle', freq: 700, freqEnd: 420, peak: 0.1, d: 0.08 }); }
  error() { if (!this.ctx) return; this._tone({ type: 'square', freq: 220, peak: 0.06, d: 0.15 }); this._tone({ type: 'square', freq: 180, peak: 0.06, d: 0.2, t: this.now + 0.12 }); }
  turnChime() {
    if (!this.ctx) return;
    const t = this.now;
    [659, 880, 1175].forEach((f, i) => this._tone({ type: 'sine', freq: f, peak: 0.12, d: 0.35, t: t + i * 0.09 }));
  }
  tick() { if (!this.ctx) return; this._tone({ type: 'square', freq: 1000, peak: 0.04, d: 0.03 }); }
  clubSwitch() { if (!this.ctx) return; this._noiseBurst({ freq: 3000, q: 4, peak: 0.08, d: 0.05 }); this._tone({ type: 'triangle', freq: 1800, peak: 0.04, d: 0.05 }); }

  // ------------------------------------------------------------------ golf
  swing(power) {
    if (!this.ctx) return;
    this._noiseBurst({ type: 'bandpass', freq: 400, freqEnd: 2500, q: 1.5, peak: 0.15 + power * 0.35, a: 0.12, d: 0.18 });
  }
  hit(club, power) {
    if (!this.ctx) return;
    const t = this.now;
    if (club === 'putter') {
      this._tone({ type: 'sine', freq: 1900, peak: 0.25 * (0.4 + power), d: 0.06, t });
      this._noiseBurst({ freq: 3500, q: 3, peak: 0.12, d: 0.03, t });
      return;
    }
    const p = 0.4 + power * 0.6;
    // crisp "ping" + body thump
    this._tone({ type: 'triangle', freq: club === 'driver' ? 1250 : 1650, freqEnd: club === 'driver' ? 900 : 1300, peak: 0.35 * p, d: 0.12, t });
    this._tone({ type: 'sine', freq: 180, freqEnd: 60, peak: 0.5 * p, d: 0.12, t });
    this._noiseBurst({ type: 'highpass', freq: 2500, q: 0.7, peak: 0.45 * p, d: 0.05, t });
    if (power > 0.9) this._tone({ type: 'sine', freq: 2600, peak: 0.12, d: 0.4, t });
  }
  bounce(intensity, surface) {
    if (!this.ctx) return;
    const v = Math.min(1, intensity) * 0.6 + 0.08;
    if (surface === 'sand') this._noiseBurst({ type: 'lowpass', freq: 900, peak: v * 0.6, d: 0.18 });
    else this._tone({ type: 'sine', freq: 140, freqEnd: 70, peak: v * 0.7, d: 0.08 }), this._noiseBurst({ type: 'lowpass', freq: 1400, peak: v * 0.25, d: 0.05 });
  }
  wood(i = 1) { if (!this.ctx) return; this._tone({ type: 'square', freq: 320, freqEnd: 200, peak: 0.2 * i + 0.05, d: 0.08 }); this._noiseBurst({ freq: 900, q: 3, peak: 0.25, d: 0.08 }); }
  leaves() { if (!this.ctx) return; this._noiseBurst({ type: 'highpass', freq: 3000, peak: 0.25, a: 0.03, d: 0.35, rate: 0.6 }); }
  /** a proper explosion: the thump you feel, a roar of noise, a crack, then the debris coming down and the fire catching */
  boom(i = 1) {
    if (!this.ctx) return;
    const t = this.now, v = Math.max(0.2, Math.min(1, i));
    this._tone({ type: 'sine', freq: 95, freqEnd: 26, peak: 0.95 * v, a: 0.004, d: 1.1, t });
    this._tone({ type: 'triangle', freq: 170, freqEnd: 45, peak: 0.5 * v, a: 0.004, d: 0.5, t });
    this._noiseBurst({ type: 'lowpass', freq: 1400, freqEnd: 120, q: 0.7, peak: 0.95 * v, a: 0.006, d: 1.5, t, rate: 0.6 });
    this._noiseBurst({ type: 'highpass', freq: 2200, q: 0.7, peak: 0.55 * v, a: 0.003, d: 0.16, t });
    for (let k = 0; k < 7; k++) this._noiseBurst({ type: 'bandpass', freq: 500 + Math.random() * 1800, q: 3, peak: (0.2 - k * 0.02) * v, a: 0.004, d: 0.07, t: t + 0.35 + k * 0.17 + Math.random() * 0.1 }); // bits coming down
    this._noiseBurst({ type: 'highpass', freq: 1800, q: 0.5, peak: 0.12 * v, a: 0.5, d: 1.8, t: t + 0.5, rate: 1.4 }); // the fire catching
  }
  boost() {
    if (!this.ctx) return;
    this._tone({ type: 'sawtooth', freq: 180, freqEnd: 720, peak: 0.12, a: 0.02, d: 0.45 });
    this._tone({ type: 'sine', freq: 660, freqEnd: 1320, peak: 0.12, a: 0.01, d: 0.35, t: this.now + 0.05 });
    this._noiseBurst({ type: 'highpass', freq: 900, freqEnd: 3200, q: 0.6, peak: 0.25, a: 0.02, d: 0.5 });
  }
  wall(i = 0.5) { if (!this.ctx) return; this._tone({ type: 'triangle', freq: 520, freqEnd: 300, peak: 0.25 * i + 0.05, d: 0.07 }); this._noiseBurst({ freq: 1800, q: 2, peak: 0.12 * i, d: 0.04 }); }
  bumper() { if (!this.ctx) return; this._tone({ type: 'square', freq: 520, freqEnd: 1040, peak: 0.12, d: 0.12 }); this._tone({ type: 'sine', freq: 780, peak: 0.12, d: 0.2 }); }
  portal() { if (!this.ctx) return; this._tone({ type: 'sawtooth', freq: 200, freqEnd: 1600, peak: 0.08, a: 0.05, d: 0.4 }); this._tone({ type: 'sine', freq: 1200, freqEnd: 300, peak: 0.1, d: 0.5, t: this.now + 0.1 }); }
  pole() { if (!this.ctx) return; this._tone({ type: 'triangle', freq: 1800, peak: 0.25, d: 0.5 }); this._tone({ type: 'triangle', freq: 2420, peak: 0.12, d: 0.4 }); }
  lip() { if (!this.ctx) return; this._tone({ type: 'triangle', freq: 900, freqEnd: 600, peak: 0.2, d: 0.15 }); }
  splash() {
    if (!this.ctx) return;
    this._noiseBurst({ type: 'lowpass', freq: 2500, freqEnd: 300, peak: 0.6, a: 0.01, d: 0.6 });
    this._tone({ type: 'sine', freq: 600, freqEnd: 120, peak: 0.25, d: 0.25 });
  }
  cup() {
    if (!this.ctx) return;
    const t = this.now;
    this._tone({ type: 'triangle', freq: 1400, peak: 0.3, d: 0.08, t });
    this._tone({ type: 'triangle', freq: 1050, peak: 0.25, d: 0.1, t: t + 0.08 });
    this._tone({ type: 'sine', freq: 300, freqEnd: 120, peak: 0.4, d: 0.15, t: t + 0.12 });
  }
  /** Cop siren: 0 = off, 1 = right behind you. A two-tone wail (an oscillator swept by a slow LFO), made on first use. */
  siren(v) {
    if (!this.ctx) return;
    v = Math.max(0, Math.min(1, v || 0));
    if (!this.sirenGain) {
      if (v <= 0) return;
      const ctx = this.ctx;
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 950;
      const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 0.45;
      const depth = ctx.createGain(); depth.gain.value = 330;
      lfo.connect(depth).connect(osc.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
      this.sirenGain = ctx.createGain(); this.sirenGain.gain.value = 0;
      osc.connect(f).connect(this.sirenGain).connect(this.sfx);
      osc.start(); lfo.start();
      this.sirenNodes = [osc, lfo];
    }
    this.sirenGain.gain.setTargetAtTime(0.12 * v, this.now, 0.15);
  }
  sirenStop() {
    if (!this.sirenGain) return;
    const t = this.now;
    this.sirenGain.gain.setTargetAtTime(0, t, 0.1);
    for (const n of this.sirenNodes) try { n.stop(t + 0.6); } catch {}
    this.sirenGain = null; this.sirenNodes = null;
  }
  boing() { if (!this.ctx) return; this._tone({ type: 'sine', freq: 180, freqEnd: 720, peak: 0.3, d: 0.35 }); this._tone({ type: 'triangle', freq: 360, freqEnd: 900, peak: 0.1, d: 0.3 }); }
  setRoll(speed) {
    if (!this.rollGain) return;
    const v = Math.min(0.35, speed / 30);
    this.rollGain.gain.setTargetAtTime(v, this.now, 0.05);
    this.rollFilter.frequency.setTargetAtTime(200 + speed * 60, this.now, 0.05);
  }

  // ------------------------------------------------------------------ crowd
  cheer(intensity = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = this.now;
    const s = ctx.createBufferSource(); s.buffer = this.applaudBuf;
    const g = ctx.createGain(); g.gain.value = 0.5 * intensity + 0.15;
    s.connect(g); g.connect(this.sfx); g.connect(this.reverb);
    s.start(t);
    // "woo" voices
    const voices = Math.round(4 + intensity * 10);
    for (let i = 0; i < voices; i++) {
      const st = t + Math.random() * 0.6;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const base = 220 + Math.random() * 320;
      o.frequency.setValueAtTime(base, st);
      o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.5), st + 0.35);
      o.frequency.exponentialRampToValueAtTime(base * 0.9, st + 1.2);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 600; f.Q.value = 3;
      const vg = ctx.createGain();
      this._env(vg, st, 0.15, 0.03 * intensity + 0.01, 1.1);
      o.connect(f).connect(vg); vg.connect(this.sfx); vg.connect(this.reverb);
      o.start(st); o.stop(st + 1.4);
    }
  }
  groan() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = this.now;
    for (let i = 0; i < 8; i++) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const base = 180 + Math.random() * 140;
      o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * 0.6, t + 1.0);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600 + Math.random() * 300; f.Q.value = 4;
      const g = ctx.createGain(); this._env(g, t + Math.random() * 0.1, 0.12, 0.025, 0.9);
      o.connect(f).connect(g); g.connect(this.sfx); g.connect(this.reverb);
      o.start(t); o.stop(t + 1.3);
    }
  }
  ooh() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = this.now;
    for (let i = 0; i < 7; i++) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      const base = 200 + Math.random() * 200;
      o.frequency.setValueAtTime(base, t); o.frequency.linearRampToValueAtTime(base * 1.25, t + 0.4); o.frequency.linearRampToValueAtTime(base * 1.05, t + 0.9);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 800;
      const g = ctx.createGain(); this._env(g, t, 0.15, 0.05, 0.8);
      o.connect(f).connect(g); g.connect(this.sfx); g.connect(this.reverb);
      o.start(t); o.stop(t + 1.1);
    }
  }

  fanfare(big = false) {
    if (!this.ctx) return;
    const t = this.now;
    const notes = big ? [523, 659, 784, 1047, 784, 1047, 1319] : [523, 659, 784, 1047];
    notes.forEach((f, i) => {
      const st = t + i * (big ? 0.12 : 0.1);
      this._tone({ type: 'square', freq: f, peak: 0.07, d: 0.25, t: st });
      this._tone({ type: 'triangle', freq: f * 2, peak: 0.05, d: 0.25, t: st });
    });
    const end = t + notes.length * (big ? 0.12 : 0.1);
    [523, 659, 784, 1047].forEach((f) => { this._tone({ type: 'sawtooth', freq: f, peak: 0.04, a: 0.02, d: big ? 1.6 : 0.8, t: end, detune: 6 }); this._tone({ type: 'sawtooth', freq: f, peak: 0.04, a: 0.02, d: big ? 1.6 : 0.8, t: end, detune: -6 }); });
    if (big) for (let k = 0; k < 6; k++) this.firework(end + 0.3 + k * 0.35);
  }
  firework(t) {
    if (!this.ctx) return;
    this._noiseBurst({ type: 'lowpass', freq: 1200, peak: 0.4, a: 0.005, d: 0.6, t: t ?? this.now });
    this._noiseBurst({ type: 'highpass', freq: 5000, peak: 0.15, a: 0.05, d: 0.9, t: (t ?? this.now) + 0.05 });
  }
  victory() {
    if (!this.ctx) return;
    const t = this.now;
    const seq = [[392, 0], [523, 0.15], [659, 0.3], [784, 0.45], [659, 0.65], [784, 0.8], [1047, 1.0]];
    for (const [f, dt] of seq) { this._tone({ type: 'square', freq: f, peak: 0.07, d: 0.22, t: t + dt }); this._tone({ type: 'sine', freq: f / 2, peak: 0.1, d: 0.25, t: t + dt }); }
    [523, 659, 784].forEach((f) => this._tone({ type: 'sawtooth', freq: f, peak: 0.035, a: 0.03, d: 1.8, t: t + 1.0 }));
    setTimeout(() => this.cheer(1), 900);
  }
  levelUp() {
    if (!this.ctx) return;
    const t = this.now;
    [784, 988, 1175, 1568].forEach((f, i) => this._tone({ type: 'triangle', freq: f, peak: 0.12, d: 0.3, t: t + i * 0.08 }));
  }

  // ------------------------------------------------------------------ ambience
  setAmbient(kind) {
    if (!this.ctx) { this.pendingAmbient = kind; return; }
    for (const n of this.ambientNodes) { try { n.stop ? n.stop() : clearInterval(n); } catch {} }
    this.ambientNodes = [];
    if (!kind) return;
    const ctx = this.ctx;
    const bed = (type, freq, gain, lfoRate, lfoDepth) => {
      const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = gain;
      if (lfoRate) {
        const l = ctx.createOscillator(); l.frequency.value = lfoRate;
        const lg = ctx.createGain(); lg.gain.value = lfoDepth;
        l.connect(lg).connect(g.gain); l.start(); this.ambientNodes.push(l);
      }
      s.connect(f).connect(g).connect(this.amb); s.start();
      this.ambientNodes.push(s);
    };
    const every = (ms, fn) => { const h = setInterval(() => { if (this.ctx.state === 'running') fn(); }, ms); this.ambientNodes.push({ stop: () => clearInterval(h) }); };
    switch (kind) {
      case 'ocean': bed('lowpass', 500, 0.18, 0.12, 0.12); bed('highpass', 4000, 0.02, 0.1, 0.015); every(2600, () => Math.random() < 0.6 && this._bird(0.5, 1.4)); every(5000, () => Math.random() < 0.4 && this._gull()); break;
      case 'wind': bed('bandpass', 400, 0.12, 0.08, 0.08); every(3000, () => Math.random() < 0.4 && this._bird(0.7, 0.8)); break;
      case 'desert': bed('bandpass', 700, 0.07, 0.07, 0.06); every(7000, () => Math.random() < 0.5 && this._hawk()); break;
      case 'night': bed('lowpass', 300, 0.04, 0.05, 0.02); every(180, () => Math.random() < 0.5 && this._cricket()); every(6000, () => Math.random() < 0.35 && this._owl()); break;
      case 'park': bed('lowpass', 600, 0.04, 0.1, 0.02); every(1500, () => Math.random() < 0.6 && this._bird(1, 1.2)); break;
      default: bed('lowpass', 500, 0.05, 0.1, 0.03); every(1200, () => Math.random() < 0.7 && this._bird(1, 1)); break;
    }
  }
  _bird(vol = 1, pitch = 1) {
    const t = this.now;
    const n = 2 + Math.floor(Math.random() * 4);
    const base = (2200 + Math.random() * 1800) * pitch;
    for (let i = 0; i < n; i++) this._tone({ type: 'sine', freq: base * (0.9 + Math.random() * 0.3), freqEnd: base * (1.2 + Math.random() * 0.4), peak: 0.025 * vol, a: 0.01, d: 0.07, t: t + i * 0.11, dest: this.amb });
  }
  _gull() { const t = this.now; for (let i = 0; i < 3; i++) this._tone({ type: 'sawtooth', freq: 1300, freqEnd: 800, peak: 0.012, a: 0.03, d: 0.25, t: t + i * 0.3, dest: this.amb }); }
  _hawk() { this._tone({ type: 'sawtooth', freq: 2400, freqEnd: 1400, peak: 0.015, a: 0.1, d: 0.9, dest: this.amb }); }
  _cricket() { const t = this.now; const f = 4200 + Math.random() * 600; for (let i = 0; i < 3; i++) this._tone({ type: 'sine', freq: f, peak: 0.008, a: 0.005, d: 0.02, t: t + i * 0.04, dest: this.amb }); }
  _owl() { const t = this.now; this._tone({ type: 'sine', freq: 420, freqEnd: 380, peak: 0.03, a: 0.05, d: 0.35, t, dest: this.amb }); this._tone({ type: 'sine', freq: 400, freqEnd: 360, peak: 0.03, a: 0.05, d: 0.6, t: t + 0.55, dest: this.amb }); }

  // ------------------------------------------------------------------ music
  playMusic(track = 'menu') {
    if (!this.ctx) { this.pendingMusic = track; return; }
    if (this.musicOn === track) return;
    this.stopMusic();
    this.musicOn = track;
    const bpm = track === 'results' ? 112 : 92;
    const beat = 60 / bpm;
    // Fmaj7 - Dm9 - Bbmaj7 - C6 (menu), brighter for results
    const prog = track === 'results'
      ? [[60, 64, 67, 71], [57, 60, 64, 67], [62, 65, 69, 72], [55, 59, 62, 65]]
      : [[53, 57, 60, 64], [50, 53, 57, 60, 64], [46, 50, 53, 57], [48, 52, 55, 57]];
    let step = 0;
    let next = this.ctx.currentTime + 0.1;
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const schedule = () => {
      if (!this.ctx) return;
      while (next < this.ctx.currentTime + 0.4) {
        const bar = Math.floor(step / 8) % prog.length;
        const chord = prog[bar];
        const s8 = step % 8;
        const t = next;
        if (s8 === 0) {
          for (const n of chord) this._pad(mtof(n), t, beat * 4);
          this._tone({ type: 'triangle', freq: mtof(chord[0] - 12), peak: 0.16, a: 0.01, d: beat * 1.6, t, dest: this.music });
          this._kick(t);
        }
        if (s8 === 4) { this._tone({ type: 'triangle', freq: mtof(chord[0] - 12 + 7), peak: 0.12, a: 0.01, d: beat * 1.2, t, dest: this.music }); this._kick(t); }
        if (s8 === 2 || s8 === 6) this._noiseBurst({ type: 'bandpass', freq: 1800, q: 1, peak: 0.07, d: 0.12, t, dest: this.music });
        // plucked arpeggio
        const arpN = chord[(s8 * 3 + bar) % chord.length] + 12 + (s8 % 4 === 3 ? 12 : 0);
        if (Math.random() < 0.85) this._tone({ type: 'sine', freq: mtof(arpN), peak: 0.07, a: 0.004, d: beat * 0.9, t, dest: this.music });
        this._noiseBurst({ type: 'highpass', freq: 8000, peak: s8 % 2 ? 0.015 : 0.03, d: 0.03, t, dest: this.music });
        step++;
        next += beat / 2;
      }
    };
    schedule();
    this.musicTimer = setInterval(schedule, 120);
  }
  _pad(freq, t, dur) {
    const ctx = this.ctx;
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.018, t + 0.4); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g); g.connect(this.music); g.connect(this.reverb);
      o.start(t); o.stop(t + dur + 0.05);
    }
  }
  _kick(t) { this._tone({ type: 'sine', freq: 130, freqEnd: 45, peak: 0.3, a: 0.002, d: 0.18, t, dest: this.music }); }
  stopMusic() {
    clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.musicOn = false;
  }
}
