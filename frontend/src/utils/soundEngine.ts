import jetStartInstructionsUrl from '../sound/jet_start_instructions.mp3';
import jetEngineSoundUrl from '../sound/jet_engine_sound.mp3';
import jetBlastUrl from '../sound/jet_blast.mp3';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;

  private jetStartBuffer: AudioBuffer | null = null;
  private jetStartLoading = false;
  private pendingJetStart = false;
  private jetStartSource: AudioBufferSourceNode | null = null;
  private jetStartGain: GainNode | null = null;

  private jetEngineBuffer: AudioBuffer | null = null;
  private jetEngineLoading = false;
  private wantEnginePlaying = false;
  private jetEngineSource: AudioBufferSourceNode | null = null;
  private jetEngineFilter: BiquadFilterNode | null = null;
  private jetEngineGain: GainNode | null = null;

  private jetBlastBuffer: AudioBuffer | null = null;
  private jetBlastLoading = false;
  private jetBlastSource: AudioBufferSourceNode | null = null;

  private enabled = true;
  private unlockBound = false;

  // Continuous noise-only flight audio graph (afterburner rumble + intake airflow; no tonal buzz/whine)
  private jetSource: AudioBufferSourceNode | null = null;
  private jetFilter: BiquadFilterNode | null = null;
  private jetGain: GainNode | null = null;

  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private sonicBoomTriggered = false;

  constructor() {
    this.bindGestureUnlock();
  }

  private bindGestureUnlock() {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      if (!this.enabled) return;
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('touchstart', unlock);
        window.removeEventListener('keydown', unlock);
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.stopEngineHum();
        }
      });
    }
  }

  public setEnabled(val: boolean) {
    this.enabled = val;
    if (!val) {
      this.pendingJetStart = false;
      this.stopJetStart(0.05);
      this.stopJetBlast();
      this.stopEngineHum();
    } else {
      this.ensureContext();
    }
  }

  public isEnabled() {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.22;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.buildNoiseBuffers(this.ctx);
      void this.loadJetStartBuffer(this.ctx);
      void this.loadJetEngineBuffer(this.ctx);
      void this.loadJetBlastBuffer(this.ctx);
    }
    if (!this.jetStartBuffer && !this.jetStartLoading) {
      void this.loadJetStartBuffer(this.ctx);
    }
    if (!this.jetEngineBuffer && !this.jetEngineLoading) {
      void this.loadJetEngineBuffer(this.ctx);
    }
    if (!this.jetBlastBuffer && !this.jetBlastLoading) {
      void this.loadJetBlastBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx
        .resume()
        .then(() => {
          if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
          if (this.pendingJetStart && this.jetStartBuffer) {
            this.pendingJetStart = false;
            this.startJetStartClip(this.ctx);
          } else if (this.wantEnginePlaying && this.jetEngineBuffer && !this.jetEngineSource) {
            this.startJetEngineLoop(this.ctx, 0.78);
          }
        })
        .catch(() => {});
    }
    if (this.pendingJetStart && this.jetStartBuffer && this.ctx.state === 'running') {
      this.pendingJetStart = false;
      this.startJetStartClip(this.ctx);
    }
    return this.ctx;
  }

  private async loadJetBlastBuffer(ctx: AudioContext) {
    if (this.jetBlastLoading || this.jetBlastBuffer) return;
    this.jetBlastLoading = true;
    try {
      const res = await fetch(jetBlastUrl);
      const arr = await res.arrayBuffer();
      this.jetBlastBuffer = await ctx.decodeAudioData(arr);
    } catch {
      // Ignore audio fetch/decode failure on restricted networks
    } finally {
      this.jetBlastLoading = false;
    }
  }

  private stopJetBlast() {
    if (!this.jetBlastSource) return;
    try {
      this.jetBlastSource.stop();
      this.jetBlastSource.disconnect();
    } catch {
      // ignore
    }
    this.jetBlastSource = null;
  }

  private async loadJetEngineBuffer(ctx: AudioContext) {
    if (this.jetEngineLoading || this.jetEngineBuffer) return;
    this.jetEngineLoading = true;
    try {
      const res = await fetch(jetEngineSoundUrl);
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.jetEngineBuffer = decoded;
      if (this.wantEnginePlaying && this.enabled && ctx.state === 'running' && !this.jetEngineSource) {
        this.stopFallbackNoiseNodes();
        this.startJetEngineLoop(ctx, 0.78);
      }
    } catch {
      // Ignore audio fetch/decode failure on restricted networks
    } finally {
      this.jetEngineLoading = false;
    }
  }

  private startJetEngineLoop(ctx: AudioContext, initialGain = 0.65) {
    if (!this.jetEngineBuffer || !this.enabled || ctx.state !== 'running') return;
    if (this.jetEngineSource) return;

    this.stopFallbackNoiseNodes();
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.jetEngineBuffer;
    src.loop = true;
    if (this.jetEngineBuffer.duration > 1.2) {
      src.loopStart = 0.25;
      src.loopEnd = this.jetEngineBuffer.duration - 0.35;
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3400, now);
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(initialGain, now + 0.18);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    src.start(now);

    this.jetEngineSource = src;
    this.jetEngineFilter = filter;
    this.jetEngineGain = gain;
  }

  private stopJetEngineLoop() {
    const src = this.jetEngineSource;
    const filter = this.jetEngineFilter;
    const gain = this.jetEngineGain;
    this.jetEngineSource = null;
    this.jetEngineFilter = null;
    this.jetEngineGain = null;

    if (src) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    if (filter) {
      try {
        filter.disconnect();
      } catch {
        // ignore
      }
    }
    if (gain) {
      try {
        gain.disconnect();
      } catch {
        // ignore
      }
    }
  }

  private async loadJetStartBuffer(ctx: AudioContext) {
    if (this.jetStartLoading || this.jetStartBuffer) return;
    this.jetStartLoading = true;
    try {
      const res = await fetch(jetStartInstructionsUrl);
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.jetStartBuffer = decoded;
      if (this.pendingJetStart && this.enabled && ctx.state === 'running') {
        this.pendingJetStart = false;
        this.startJetStartClip(ctx);
      }
    } catch {
      // Ignore audio fetch/decode failure on restricted networks
    } finally {
      this.jetStartLoading = false;
    }
  }

  private startJetStartClip(ctx: AudioContext) {
    this.stopJetStart(0.04);
    if (!this.jetStartBuffer || !this.enabled) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.jetStartBuffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.65, now + 0.08);

    src.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    src.onended = () => {
      if (this.jetStartSource === src) {
        this.jetStartSource = null;
        this.jetStartGain = null;
        // Immediately transition into recorded jet_engine_sound.mp3 when start instructions finish
        if (this.enabled && this.ctx && this.ctx.state === 'running') {
          this.wantEnginePlaying = true;
          this.startJetEngineLoop(this.ctx, 0.55);
        }
      }
    };
    src.start(now);

    this.jetStartSource = src;
    this.jetStartGain = gain;
  }

  public playJetStart() {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (this.jetStartBuffer && ctx.state === 'running') {
      this.pendingJetStart = false;
      this.startJetStartClip(ctx);
    } else {
      // Plays as soon as MP3 finishes decoding or user unlocks audio
      this.pendingJetStart = true;
    }
  }

  public stopJetStart(fadeSec = 0.18) {
    this.pendingJetStart = false;
    const src = this.jetStartSource;
    const gain = this.jetStartGain;
    this.jetStartSource = null;
    this.jetStartGain = null;
    if (!src) return;

    try {
      if (gain && this.ctx && fadeSec > 0.01) {
        const now = this.ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.001, gain.gain.value), now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + fadeSec);
        src.stop(now + fadeSec + 0.02);
      } else {
        src.stop();
        src.disconnect();
      }
    } catch {
      // ignore already stopped source
    }
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    return this.compressor ?? ctx.destination;
  }

  private buildNoiseBuffers(ctx: AudioContext) {
    const length = ctx.sampleRate * 3; // 3-second seamless noise buffers

    // Voss-McCartney approximation for natural Pink Noise (airflow / combustion hiss)
    const pink = ctx.createBuffer(1, length, ctx.sampleRate);
    const pinkData = pink.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    this.pinkNoiseBuffer = pink;

    // Deep Brown Noise (authentic jet afterburner rumble & shockwave tail)
    const brown = ctx.createBuffer(1, length, ctx.sampleRate);
    const brownData = brown.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.028 * white) / 1.028;
      brownData[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
    }
    this.brownNoiseBuffer = brown;
  }

  private ensureEngineNodes(ctx: AudioContext) {
    if (this.jetSource && this.windSource) {
      return;
    }
    const out = this.getOutputNode(ctx);

    // 1. Afterburner Jet Exhaust Rumble (Brown Noise -> Smooth Lowpass, Q=0.7 for pure non-tonal rumble)
    if (!this.jetSource && this.brownNoiseBuffer) {
      this.jetSource = ctx.createBufferSource();
      this.jetSource.buffer = this.brownNoiseBuffer;
      this.jetSource.loop = true;

      this.jetFilter = ctx.createBiquadFilter();
      this.jetFilter.type = 'lowpass';
      this.jetFilter.frequency.value = 140;
      this.jetFilter.Q.value = 0.7;

      this.jetGain = ctx.createGain();
      this.jetGain.gain.value = 0.0001;

      this.jetSource.connect(this.jetFilter);
      this.jetFilter.connect(this.jetGain);
      this.jetGain.connect(out);
      this.jetSource.start();
    }

    // 2. Aerodynamic Airflow & Slipstream Wind Rush (Pink Noise -> Wide Bandpass, Q=0.55)
    if (!this.windSource && this.pinkNoiseBuffer) {
      this.windSource = ctx.createBufferSource();
      this.windSource.buffer = this.pinkNoiseBuffer;
      this.windSource.loop = true;

      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 340;
      this.windFilter.Q.value = 0.55;

      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.0001;

      this.windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(out);
      this.windSource.start();
    }
  }

  public playClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    // Tactile cockpit switch thud
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.045);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.055);

    // Subtle mechanical click snap
    if (this.pinkNoiseBuffer) {
      const snap = ctx.createBufferSource();
      snap.buffer = this.pinkNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200;
      bp.Q.value = 2.0;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.045, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
      snap.connect(bp);
      bp.connect(sg);
      sg.connect(out);
      snap.start(now, Math.random() * 1.5, 0.02);
    }
  }

  public updateBettingSpool(remainingMs: number) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    this.sonicBoomTriggered = false;
    const spool = Math.max(0, Math.min(1, (1900 - remainingMs) / 1900));

    // If recorded jet_engine_sound.mp3 is already rolling after instructions, gently swell throttle
    if (this.jetEngineSource && this.jetEngineGain && this.jetEngineFilter) {
      const now = ctx.currentTime;
      this.jetEngineGain.gain.setTargetAtTime(0.5 + spool * 0.25, now, 0.08);
      this.jetEngineFilter.frequency.setTargetAtTime(2400 + spool * 2200, now, 0.08);
      return;
    }

    // Do not overlap synthetic rumble while jet_start_instructions.mp3 is playing
    if (this.jetStartSource || this.pendingJetStart) {
      return;
    }

    this.ensureEngineNodes(ctx);
    const now = ctx.currentTime;
    if (this.jetFilter && this.jetGain) {
      this.jetFilter.frequency.setTargetAtTime(100 + spool * 140, now, 0.08);
      this.jetGain.gain.setTargetAtTime(0.015 + spool * 0.075, now, 0.08);
    }
    if (this.windFilter && this.windGain) {
      this.windFilter.frequency.setTargetAtTime(240 + spool * 220, now, 0.08);
      this.windGain.gain.setTargetAtTime(0.004 + spool * 0.018, now, 0.08);
    }
  }

  public playTakeoffIgnition() {
    this.pendingJetStart = false;
    this.stopJetStart(0.22);
    this.wantEnginePlaying = true;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    this.sonicBoomTriggered = false;
    this.startJetEngineLoop(ctx, 0.8);
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    // Afterburner light-off chest thump
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(92, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.42);
    thumpGain.gain.setValueAtTime(0.24, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    thump.connect(thumpGain);
    thumpGain.connect(out);
    thump.start(now);
    thump.stop(now + 0.48);

    // Whooshing combustion ignition roar
    if (this.brownNoiseBuffer) {
      const burst = ctx.createBufferSource();
      burst.buffer = this.brownNoiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(220, now);
      lp.frequency.exponentialRampToValueAtTime(1250, now + 0.22);
      lp.frequency.exponentialRampToValueAtTime(320, now + 0.9);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.02, now);
      bg.gain.linearRampToValueAtTime(0.26, now + 0.1);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      burst.connect(lp);
      lp.connect(bg);
      bg.connect(out);
      burst.start(now, 0, 1.0);
    }
  }

  private playSonicBoom(ctx: AudioContext) {
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    // Classic N-wave double shock impulse (Mach 1.0 transition)
    [0, 0.085].forEach((offset, idx) => {
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(idx === 0 ? 115 : 88, now + offset);
      sub.frequency.exponentialRampToValueAtTime(26, now + offset + 0.28);
      sg.gain.setValueAtTime(idx === 0 ? 0.26 : 0.18, now + offset);
      sg.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.3);
      sub.connect(sg);
      sg.connect(out);
      sub.start(now + offset);
      sub.stop(now + offset + 0.32);
    });

    if (this.pinkNoiseBuffer) {
      const crack = ctx.createBufferSource();
      crack.buffer = this.pinkNoiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, now);
      lp.frequency.exponentialRampToValueAtTime(220, now + 0.45);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.18, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      crack.connect(lp);
      lp.connect(cg);
      cg.connect(out);
      crack.start(now, Math.random() * 1.2, 0.5);
    }
  }

  public playCashout() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    // Crisp harmonic glass/chime triad (C5 - G5 - C6 - E6)
    const notes = [523.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.048;
      const osc = ctx.createOscillator();
      const oscHarm = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      oscHarm.type = 'triangle';
      oscHarm.frequency.setValueAtTime(freq * 2, t0);

      const harmGain = ctx.createGain();
      harmGain.gain.setValueAtTime(0.18, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.095, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);

      osc.connect(gain);
      oscHarm.connect(harmGain);
      harmGain.connect(gain);
      gain.connect(out);

      osc.start(t0);
      oscHarm.start(t0);
      osc.stop(t0 + 0.34);
      oscHarm.stop(t0 + 0.34);
    });
  }

  public playCrash() {
    this.stopEngineHum();
    this.stopJetBlast();
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    if (this.jetBlastBuffer) {
      const blast = ctx.createBufferSource();
      blast.buffer = this.jetBlastBuffer;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.95, now);

      blast.connect(gain);
      gain.connect(out);
      blast.onended = () => {
        if (this.jetBlastSource === blast) {
          this.jetBlastSource = null;
        }
      };
      blast.start(now);
      this.jetBlastSource = blast;
      return;
    }

    const spawnDetonation = (delay: number, power: number) => {
      const t0 = now + delay;

      // 1. Sub-bass concussive pressure drop
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(140 * power, t0);
      sub.frequency.exponentialRampToValueAtTime(24, t0 + 0.72 * power);
      subGain.gain.setValueAtTime(0.36 * power, t0);
      subGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.78 * power);
      sub.connect(subGain);
      subGain.connect(out);
      sub.start(t0);
      sub.stop(t0 + 0.8 * power);

      // 2. Crisp fiery transient crackle + low combustion roar
      const dur = 1.25 * power;
      const bufSize = Math.floor(ctx.sampleRate * dur);
      const blastBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = blastBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        const env = Math.exp(-i / (ctx.sampleRate * (0.28 * power)));
        const crackle = Math.random() > 0.96 ? (Math.random() * 2 - 1) * 1.4 : 0;
        data[i] = Math.max(-1, Math.min(1, ((Math.random() * 2 - 1) * 0.85 + crackle) * env));
      }

      const src = ctx.createBufferSource();
      src.buffer = blastBuf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400 * power, t0);
      filter.frequency.exponentialRampToValueAtTime(110, t0 + dur * 0.9);
      filter.Q.value = 1.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.34 * power, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    };

    // Primary detonation + secondary fuel cook-off at 0.15s (matches 3D blast timing)
    spawnDetonation(0, 1.0);
    spawnDetonation(0.15, 0.7);
  }

  public updateEngineHum(multiplier: number, flying: boolean) {
    if (!flying || !this.enabled) {
      this.stopEngineHum();
      return;
    }
    this.wantEnginePlaying = true;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const climbNorm = Math.min(1, Math.log(Math.max(1, multiplier)) / Math.log(24));

    if (!this.sonicBoomTriggered && multiplier >= 3.2) {
      this.sonicBoomTriggered = true;
      this.playSonicBoom(ctx);
    }

    if (this.jetEngineBuffer) {
      this.startJetEngineLoop(ctx, 0.78);
      if (this.jetEngineSource && this.jetEngineFilter && this.jetEngineGain) {
        this.jetEngineSource.playbackRate.setTargetAtTime(0.98 + climbNorm * 0.22, now, 0.14);
        this.jetEngineFilter.frequency.setTargetAtTime(3200 + climbNorm * 5800, now, 0.14);
        this.jetEngineGain.gain.setTargetAtTime(0.76 + climbNorm * 0.18, now, 0.14);
      }
      return;
    }

    // Fallback noise engine rumble while MP3 is still downloading
    this.ensureEngineNodes(ctx);
    const airDensity = Math.max(0.28, 1 - Math.max(0, climbNorm - 0.55) * 1.4);

    if (this.jetFilter && this.jetGain) {
      this.jetFilter.frequency.setTargetAtTime(190 + climbNorm * 280, now, 0.12);
      this.jetGain.gain.setTargetAtTime(0.11 + climbNorm * 0.075, now, 0.12);
    }

    if (this.windFilter && this.windGain) {
      this.windFilter.frequency.setTargetAtTime(280 + climbNorm * 680, now, 0.14);
      this.windGain.gain.setTargetAtTime((0.022 + climbNorm * 0.048) * airDensity, now, 0.14);
    }
  }

  private stopFallbackNoiseNodes() {
    const stopNode = (node: { stop: () => void; disconnect: () => void } | null) => {
      if (!node) return;
      try {
        node.stop();
        node.disconnect();
      } catch {
        // ignore
      }
    };
    const disconnectNode = (node: { disconnect: () => void } | null) => {
      if (!node) return;
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    };

    stopNode(this.jetSource);
    disconnectNode(this.jetFilter);
    disconnectNode(this.jetGain);
    this.jetSource = null;
    this.jetFilter = null;
    this.jetGain = null;

    stopNode(this.windSource);
    disconnectNode(this.windFilter);
    disconnectNode(this.windGain);
    this.windSource = null;
    this.windFilter = null;
    this.windGain = null;
  }

  public stopEngineHum() {
    this.wantEnginePlaying = false;
    this.sonicBoomTriggered = false;
    this.stopJetStart(0.12);
    this.stopJetEngineLoop();
    this.stopFallbackNoiseNodes();
  }
}

export const soundEngine = new SoundEngine();
