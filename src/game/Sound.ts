/** Procedural WebAudio SFX — no external audio assets. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  public enabled = true;

  constructor() {
    try {
      this.enabled = localStorage.getItem('parkour-sound') !== 'off';
    } catch { /* storage unavailable */ }
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    try { localStorage.setItem('parkour-sound', on ? 'on' : 'off'); } catch { /* ignore */ }
    if (on) this.unlock();
  }

  /** Context state for diagnostics ('none' before first unlock). */
  public get state(): string {
    return this.ctx ? this.ctx.state : 'none';
  }

  /**
   * Create/resume the context. Safe to call on every user gesture:
   * iPad Safari often leaves a context created outside a "real" tap
   * in 'suspended'/'interrupted', and a fire-and-forget resume() from
   * the start button alone proved unreliable on device (no SFX at all).
   * Playing a 1-sample silent buffer inside the gesture is the classic
   * iOS unlock; we retry on every gesture until state is 'running'.
   */
  public unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        // Gentle compression keeps shotgun + hits from clipping.
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.ratio.value = 8;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
      }
      if (this.ctx.state !== 'running') {
        void this.ctx.resume();
        const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      }
    } catch { /* audio unavailable */ }
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType,
               vol: number, delay = 0): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    if (this.ctx.state !== 'running') void this.ctx.resume();
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, filterFreq: number, delay = 0,
                type: BiquadFilterType = 'lowpass'): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    if (this.ctx.state !== 'running') void this.ctx.resume();
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start(t0);
  }

  public shoot(weaponId: string): void {
    this.unlock();
    switch (weaponId) {
      case 'shotgun':
        this.noise(0.28, 0.9, 900); this.tone(120, 40, 0.22, 'triangle', 0.7); break;
      case 'sniper':
        this.noise(0.35, 0.85, 1600); this.tone(220, 45, 0.3, 'sawtooth', 0.35); break;
      case 'pistol':
        this.noise(0.12, 0.55, 2400); this.tone(320, 90, 0.09, 'square', 0.22); break;
      case 'knife':
        this.noise(0.16, 0.3, 5200, 0, 'bandpass'); break;
      default: // rifle
        this.noise(0.11, 0.5, 2000); this.tone(260, 70, 0.08, 'square', 0.2);
    }
  }

  public dryFire(): void { this.tone(1400, 900, 0.05, 'square', 0.12); }
  public hit(weak: boolean): void {
    this.tone(weak ? 1560 : 1040, weak ? 2100 : 1300, 0.09, 'sine', 0.35);
    if (weak) this.tone(2340, 2800, 0.14, 'sine', 0.25, 0.05);
  }
  public targetBreak(): void {
    this.noise(0.3, 0.55, 3000, 0, 'highpass');
    this.tone(520, 90, 0.28, 'triangle', 0.45);
  }
  public reloadStart(): void { this.noise(0.07, 0.25, 1800); this.tone(500, 300, 0.06, 'square', 0.12, 0.08); }
  public reloadDone(): void { this.noise(0.06, 0.3, 2600); this.tone(760, 980, 0.07, 'square', 0.16, 0.06); }
  public jump(): void { this.noise(0.14, 0.14, 900, 0, 'bandpass'); }
  public land(): void { this.noise(0.1, 0.22, 420); }
  public star(): void {
    this.tone(1318, 1318, 0.1, 'sine', 0.3);
    this.tone(1760, 1760, 0.16, 'sine', 0.3, 0.07);
  }
  public checkpoint(): void {
    this.tone(784, 784, 0.1, 'sine', 0.3);
    this.tone(1175, 1175, 0.18, 'sine', 0.3, 0.09);
  }
  public grapple(): void { this.tone(420, 1250, 0.22, 'sawtooth', 0.16); this.noise(0.2, 0.16, 3600, 0, 'bandpass'); }
  public grappleFail(): void { this.tone(240, 150, 0.14, 'square', 0.14); }
  public fall(): void { this.tone(620, 110, 0.4, 'sawtooth', 0.2); }
  public bounce(): void { this.tone(300, 900, 0.2, 'sine', 0.32); }
  public portal(): void { this.tone(500, 1600, 0.3, 'sine', 0.25); this.tone(1600, 500, 0.3, 'sine', 0.16, 0.12); }
  public switchWeapon(): void { this.noise(0.06, 0.2, 2200); this.tone(620, 840, 0.06, 'square', 0.12, 0.05); }
  public countdown(final: boolean): void {
    this.tone(final ? 1320 : 880, final ? 1320 : 880, final ? 0.35 : 0.14, 'sine', 0.35);
  }
  public finish(): void {
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, f, 0.22, 'triangle', 0.32, i * 0.11));
  }
  public bridge(): void { this.tone(196, 392, 0.45, 'triangle', 0.4); this.noise(0.4, 0.2, 700); }
  public eventLift(): void { this.tone(330, 880, 0.5, 'sine', 0.35); this.tone(660, 1320, 0.4, 'triangle', 0.2, 0.08); }
  public eventShortcut(): void { this.tone(520, 1040, 0.28, 'square', 0.18); this.noise(0.3, 0.16, 2400, 0.05); }
  public comboBoost(): void { this.tone(740, 1480, 0.32, 'sawtooth', 0.16); this.noise(0.25, 0.12, 3200); }
  public push(): void { this.noise(0.18, 0.4, 800); this.tone(180, 70, 0.18, 'triangle', 0.4); }
  public itemGain(): void { this.tone(880, 880, 0.09, 'sine', 0.3); this.tone(1318, 1318, 0.16, 'sine', 0.3, 0.08); }
  public itemUse(): void { this.tone(660, 1320, 0.18, 'triangle', 0.3); this.noise(0.15, 0.18, 3000); }
  public slip(): void { this.tone(900, 300, 0.35, 'sine', 0.3); this.noise(0.25, 0.2, 1200); }
  public shieldBreak(): void { this.noise(0.2, 0.35, 4200); this.tone(1568, 784, 0.2, 'triangle', 0.28); }
  public smoke(): void { this.noise(0.5, 0.3, 600, 0, 'bandpass'); }
}
