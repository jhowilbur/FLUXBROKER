// Procedural WebAudio SFX + soft twilight ambience. No external files.

import type { Settings } from "../core/types";

type SfxName =
  | "collect" | "upgrade" | "build" | "recruit" | "expStart" | "expDone"
  | "craft" | "caravan" | "hammer" | "bubble" | "milestone" | "region"
  | "rivalReveal" | "missionStart" | "good" | "perfect" | "miss"
  | "beacon" | "prestige" | "offlineCollect" | "fanfare" | "alert" | "click" | "dash" | "hit";

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambience: { nodes: AudioNode[]; gain: GainNode } | null = null;
  private settings: Settings = { mute: false, volume: 0.7, reducedIntensity: false, missionNotifications: true, autosave: true };

  applySettings(s: Settings): void {
    this.settings = s;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(s.mute ? 0 : s.volume * 0.5, this.ctx.currentTime, 0.05);
    }
    if (s.mute || s.reducedIntensity) this.stopAmbience();
    else if (this.ctx) this.startAmbience();
  }

  /** Must be called from a user gesture at least once (browser policy). */
  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.settings.mute ? 0 : this.settings.volume * 0.5;
      this.master.connect(this.ctx.destination);
      if (!this.settings.mute && !this.settings.reducedIntensity) this.startAmbience();
    } catch { this.ctx = null; }
  }

  private startAmbience(): void {
    if (!this.ctx || !this.master || this.ambience) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    g.connect(this.master);
    const o1 = this.ctx.createOscillator(); o1.type = "sine"; o1.frequency.value = 73.4;
    const o2 = this.ctx.createOscillator(); o2.type = "sine"; o2.frequency.value = 110.3;
    const og = this.ctx.createGain(); og.gain.value = 0.35;
    o1.connect(og); o2.connect(og); og.connect(g);
    // wind: filtered noise with a slow LFO
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = this.ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const filt = this.ctx.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 240; filt.Q.value = 0.7;
    const ng = this.ctx.createGain(); ng.gain.value = 0.18;
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.1;
    lfo.connect(lfoG); lfoG.connect(ng.gain);
    noise.connect(filt); filt.connect(ng); ng.connect(g);
    o1.start(); o2.start(); noise.start(); lfo.start();
    this.ambience = { nodes: [o1, o2, noise, lfo], gain: g };
  }
  private stopAmbience(): void {
    if (!this.ambience) return;
    for (const n of this.ambience.nodes) { try { (n as OscillatorNode).stop(); } catch { /* already stopped */ } }
    this.ambience.gain.disconnect();
    this.ambience = null;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    if (!this.ctx || !this.master || this.settings.mute) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  private noiseBurst(dur: number, vol: number, freq = 800, delay = 0): void {
    if (!this.ctx || !this.master || this.settings.mute) return;
    const t0 = this.ctx.currentTime + delay;
    const buf = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filt = this.ctx.createBiquadFilter(); filt.type = "bandpass"; filt.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t0);
  }

  play(name: SfxName): void {
    if (!this.ctx || this.settings.mute) return;
    switch (name) {
      case "click":      this.tone(700, 0.05, "square", 0.06); break;
      case "collect":    this.tone(520, 0.07, "triangle", 0.14); this.tone(780, 0.09, "triangle", 0.12, undefined, 0.05); break;
      case "upgrade":    this.tone(440, 0.1, "square", 0.1); this.tone(660, 0.12, "square", 0.1, undefined, 0.08); break;
      case "build":      this.noiseBurst(0.12, 0.16, 400); this.tone(220, 0.15, "triangle", 0.12, undefined, 0.1); break;
      case "recruit":    this.tone(390, 0.1, "triangle", 0.12); this.tone(490, 0.1, "triangle", 0.12, undefined, 0.09); this.tone(590, 0.14, "triangle", 0.12, undefined, 0.18); break;
      case "expStart":   this.tone(330, 0.2, "sawtooth", 0.07, 440); this.noiseBurst(0.15, 0.05, 1200, 0.05); break;
      case "expDone":    this.tone(523, 0.12, "triangle", 0.13); this.tone(659, 0.12, "triangle", 0.13, undefined, 0.1); this.tone(784, 0.2, "triangle", 0.13, undefined, 0.2); break;
      case "craft":      this.tone(880, 0.06, "sine", 0.1); this.tone(1100, 0.08, "sine", 0.08, undefined, 0.06); break;
      case "caravan":    this.noiseBurst(0.2, 0.04, 300); break;
      case "hammer":     this.noiseBurst(0.05, 0.1, 1800); this.tone(180, 0.08, "square", 0.06, 120, 0.01); break;
      case "bubble":     this.tone(300, 0.12, "sine", 0.07, 520); break;
      case "milestone":  this.tone(523, 0.15, "triangle", 0.14); this.tone(784, 0.2, "triangle", 0.14, undefined, 0.12); break;
      case "region":     for (let i = 0; i < 4; i++) this.tone(392 * Math.pow(1.26, i), 0.22, "triangle", 0.12, undefined, i * 0.13); break;
      case "rivalReveal":this.tone(196, 0.25, "sawtooth", 0.09, 165); this.tone(294, 0.2, "square", 0.06, undefined, 0.12); break;
      case "missionStart": this.tone(440, 0.1, "square", 0.1, 660); this.tone(880, 0.1, "square", 0.06, undefined, 0.1); break;
      case "good":       this.tone(660, 0.09, "triangle", 0.13); break;
      case "perfect":    this.tone(880, 0.08, "triangle", 0.14); this.tone(1320, 0.14, "triangle", 0.12, undefined, 0.06); break;
      case "miss":       this.tone(160, 0.18, "sawtooth", 0.1, 110); break;
      case "beacon":     for (let i = 0; i < 3; i++) this.tone(330 * (i + 1), 0.5, "sine", 0.1, undefined, i * 0.05); break;
      case "prestige":   for (let i = 0; i < 6; i++) this.tone(262 * Math.pow(1.335, i), 0.4, "triangle", 0.11, undefined, i * 0.12); break;
      case "offlineCollect": this.tone(392, 0.12, "triangle", 0.14); this.tone(523, 0.12, "triangle", 0.14, undefined, 0.08); this.tone(659, 0.18, "triangle", 0.14, undefined, 0.16); break;
      case "fanfare":    for (let i = 0; i < 4; i++) this.tone([523, 659, 784, 1046][i], 0.3, "triangle", 0.13, undefined, i * 0.14); break;
      case "alert":      this.tone(740, 0.1, "square", 0.08); this.tone(740, 0.1, "square", 0.08, undefined, 0.16); break;
      case "dash":       this.noiseBurst(0.1, 0.1, 2400); break;
      case "hit":        this.noiseBurst(0.08, 0.14, 600); this.tone(140, 0.12, "sawtooth", 0.1, 90, 0.01); break;
    }
  }
}

export const audio = new AudioEngine();
export type { SfxName };
