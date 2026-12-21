/**
 * Musik und Geräusche, vollständig per Web Audio erzeugt (keine Tondateien).
 * Die Musik ist eine einfache, regelbasiert komponierte Kammermusik im Stil des
 * 19. Jahrhunderts: Akkordfolge, Bass, gezupfte Melodie und weicher Klangteppich.
 * In Schlachten wechselt sie in einen Marsch in Moll mit Trommeln.
 */
import { getSetting, setSetting } from './storage';

export type Sfx = 'click' | 'build' | 'turn' | 'volley' | 'cannon' | 'clash' | 'victory' | 'defeat' | 'bell' | 'error';
export type Mood = 'map' | 'battle';

interface AudioSettings {
  music: boolean;
  sfx: boolean;
  musicVolume: number;
  sfxVolume: number;
}

const DEFAULTS: AudioSettings = { music: true, sfx: true, musicVolume: 0.35, sfxVolume: 0.6 };

// Deterministischer Zufall für die Komposition
function mulberry(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Akkordfolgen (Stufen) und Tonleitern je Stimmung */
const MOODS: Record<Mood, { tempo: number; root: number; scale: number[]; progressions: number[][]; drums: boolean }> = {
  map: {
    tempo: 84,
    root: 62, // D-Dur
    scale: [0, 2, 4, 5, 7, 9, 11],
    progressions: [
      [0, 3, 4, 0],
      [0, 5, 3, 4],
      [5, 3, 0, 4],
      [0, 4, 5, 3],
    ],
    drums: false,
  },
  battle: {
    tempo: 112,
    root: 57, // a-Moll
    scale: [0, 2, 3, 5, 7, 8, 10],
    progressions: [
      [0, 5, 3, 4],
      [0, 3, 4, 0],
      [0, 6, 5, 4],
    ],
    drums: true,
  },
};

class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private settings: AudioSettings;
  private mood: Mood = 'map';
  private playing = false;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private rng = mulberry(1850);
  private melodyPos = 4;
  private progression: number[] = MOODS.map.progressions[0];
  private wantMusic = false;

  constructor() {
    this.settings = { ...DEFAULTS, ...getSetting<Partial<AudioSettings>>('audio', {}) };
    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.ensure();
        if (this.ctx?.state === 'suspended') void this.ctx.resume();
        if (this.wantMusic) this.startMusic();
      };
      window.addEventListener('pointerdown', unlock, { capture: true });
      window.addEventListener('keydown', unlock, { capture: true });
    }
  }

  get config(): AudioSettings {
    return { ...this.settings };
  }

  configure(patch: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...patch };
    setSetting('audio', this.settings);
    this.applyVolumes();
    if (patch.music === false) this.stopMusic();
    if (patch.music === true && this.wantMusic) this.startMusic();
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      // Sanfter Hall durch kurze Rückkopplung
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.23;
      const fb = ctx.createGain();
      fb.gain.value = 0.22;
      const wet = ctx.createGain();
      wet.gain.value = 0.18;
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(this.master);
      this.musicGain = ctx.createGain();
      this.musicGain.connect(this.master);
      this.musicGain.connect(delay);
      this.sfxGain = ctx.createGain();
      this.sfxGain.connect(this.master);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.applyVolumes();
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.musicGain || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    this.musicGain.gain.setTargetAtTime(this.settings.music ? this.settings.musicVolume * 0.5 : 0, t, 0.2);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfx ? this.settings.sfxVolume : 0, t, 0.05);
  }

  // -------------------------------------------------------------------------
  // Musik
  // -------------------------------------------------------------------------

  /** Musik soll laufen (startet, sobald der Browser Ton erlaubt). */
  playMusic(mood: Mood = 'map'): void {
    this.wantMusic = true;
    this.setMood(mood);
    this.startMusic();
  }

  setMood(mood: Mood): void {
    if (this.mood === mood) return;
    this.mood = mood;
    this.step = Math.ceil(this.step / 32) * 32; // am Taktanfang wechseln
  }

  private startMusic(): void {
    if (!this.settings.music || this.playing) return;
    const ctx = this.ensure();
    if (!ctx || ctx.state !== 'running') return;
    this.playing = true;
    this.nextTime = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 120);
  }

  stopMusic(): void {
    this.playing = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    const m = MOODS[this.mood];
    const stepDur = 60 / m.tempo / 2; // Achtelnoten
    while (this.nextTime < ctx.currentTime + 0.6) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private playStep(step: number, t: number, dur: number): void {
    const m = MOODS[this.mood];
    const inBar = step % 8;
    const bar = Math.floor(step / 8);
    if (bar % 4 === 0 && inBar === 0) this.progression = m.progressions[Math.floor(this.rng() * m.progressions.length)];
    const degree = this.progression[bar % 4];
    const chord = [0, 2, 4].map((k) => m.root + this.scaleNote(m.scale, degree + k));
    // Klangteppich am Taktanfang
    if (inBar === 0) for (const n of chord) this.pad(midi(n - 12), t, dur * 8);
    // Bass auf 1 und 3 (Marsch: jede Viertel)
    if (inBar % (m.drums ? 2 : 4) === 0) this.bass(midi(chord[0] - 24 + (inBar === 4 && !m.drums ? 7 : 0)), t, dur * 2);
    // Melodie: auf schweren Zählzeiten Akkordtöne, sonst Schritte in der Tonleiter
    const play = inBar % 2 === 0 || this.rng() < (m.drums ? 0.55 : 0.35);
    if (play) {
      if (inBar % 4 === 0) {
        const target = degree + [0, 2, 4][Math.floor(this.rng() * 3)] + 7;
        this.melodyPos = this.melodyPos + Math.sign(target - this.melodyPos) * Math.min(2, Math.abs(target - this.melodyPos));
      } else {
        this.melodyPos += this.rng() < 0.5 ? -1 : 1;
      }
      this.melodyPos = Math.max(4, Math.min(13, this.melodyPos));
      this.pluck(midi(m.root + this.scaleNote(m.scale, this.melodyPos)), t, dur * (inBar % 4 === 0 ? 2.2 : 1.3));
    }
    if (m.drums) {
      if (inBar % 4 === 0) this.kick(t);
      if (inBar % 4 === 2) this.snare(t, 0.5);
      if (inBar === 7 && bar % 2 === 1) {
        this.snare(t, 0.25);
        this.snare(t + dur / 2, 0.3);
      }
    }
  }

  private scaleNote(scale: number[], degree: number): number {
    const oct = Math.floor(degree / scale.length);
    const idx = ((degree % scale.length) + scale.length) % scale.length;
    return oct * 12 + scale[idx];
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private osc(type: OscillatorType, freq: number, t: number, len: number, peak: number, attack: number, out: AudioNode, detune = 0): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = ctx.createGain();
    this.env(g, t, peak, attack, len);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + attack + len + 0.05);
  }

  private pad(freq: number, t: number, len: number): void {
    const out = this.musicGain!;
    this.osc('sine', freq, t, len, 0.035, len * 0.3, out, -4);
    this.osc('triangle', freq, t, len, 0.02, len * 0.35, out, 5);
  }

  private bass(freq: number, t: number, len: number): void {
    this.osc('sine', freq, t, len, 0.12, 0.01, this.musicGain!);
    this.osc('triangle', freq * 2, t, len * 0.5, 0.025, 0.01, this.musicGain!);
  }

  private pluck(freq: number, t: number, len: number): void {
    const out = this.musicGain!;
    this.osc('triangle', freq, t, len, 0.09, 0.005, out);
    this.osc('sine', freq * 2, t, len * 0.5, 0.03, 0.005, out);
    this.osc('sine', freq * 3, t, len * 0.25, 0.012, 0.005, out);
  }

  private noiseBurst(t: number, len: number, peak: number, freq: number, q: number, out: AudioNode, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    this.env(g, t, peak, 0.003, len);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + len + 0.05);
  }

  private kick(t: number, out: AudioNode = this.musicGain!, peak = 0.3): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.18);
    const g = ctx.createGain();
    this.env(g, t, peak, 0.004, 0.25);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + 0.3);
  }

  private snare(t: number, peak: number, out: AudioNode = this.musicGain!): void {
    this.noiseBurst(t, 0.12, peak * 0.25, 1800, 0.8, out);
  }

  // -------------------------------------------------------------------------
  // Geräusche
  // -------------------------------------------------------------------------

  play(name: Sfx): void {
    if (!this.settings.sfx) return;
    const ctx = this.ensure();
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const t = ctx.currentTime + 0.01;
    const out = this.sfxGain;
    switch (name) {
      case 'click':
        this.osc('sine', 880, t, 0.05, 0.08, 0.002, out);
        break;
      case 'error':
        this.osc('triangle', 220, t, 0.12, 0.1, 0.005, out);
        this.osc('triangle', 196, t + 0.1, 0.16, 0.1, 0.005, out);
        break;
      case 'build':
        this.noiseBurst(t, 0.06, 0.25, 2500, 1.2, out);
        this.kick(t, out, 0.18);
        this.noiseBurst(t + 0.16, 0.06, 0.18, 2800, 1.2, out);
        break;
      case 'turn':
        this.osc('sine', midi(74), t, 0.8, 0.09, 0.01, out);
        this.osc('sine', midi(81), t + 0.12, 1.0, 0.08, 0.01, out);
        break;
      case 'bell':
        for (const [k, a] of [
          [1, 0.12],
          [2.76, 0.05],
          [5.4, 0.025],
        ] as Array<[number, number]>) {
          this.osc('sine', 520 * k, t, 1.6, a, 0.003, out);
        }
        break;
      case 'volley':
        for (let k = 0; k < 5; k++) this.noiseBurst(t + k * 0.03 + Math.random() * 0.03, 0.12, 0.35, 1200 + Math.random() * 1500, 0.7, out);
        break;
      case 'cannon':
        this.kick(t, out, 0.6);
        this.noiseBurst(t, 0.6, 0.35, 300, 0.5, out, 'lowpass');
        break;
      case 'clash':
        for (let k = 0; k < 3; k++) {
          const tt = t + k * 0.07;
          this.osc('square', 1300 + Math.random() * 600, tt, 0.08, 0.04, 0.001, out);
          this.noiseBurst(tt, 0.05, 0.15, 4000, 2, out);
        }
        break;
      case 'victory':
        [67, 72, 76, 79].forEach((n, k) => {
          this.osc('triangle', midi(n), t + k * 0.16, 0.5, 0.12, 0.01, out);
          this.osc('sine', midi(n + 12), t + k * 0.16, 0.3, 0.03, 0.01, out);
        });
        this.osc('triangle', midi(84), t + 0.66, 1.2, 0.12, 0.01, out);
        break;
      case 'defeat':
        [69, 65, 62, 57].forEach((n, k) => this.osc('triangle', midi(n), t + k * 0.28, 0.7, 0.1, 0.02, out));
        break;
    }
  }
}

export const audio = new AudioManager();
