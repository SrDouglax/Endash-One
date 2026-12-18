export type SoundCue = "send" | "start" | "think" | "tool" | "delegate" | "approval" | "finish" | "done" | "error" | "drain";

interface Knock {
  readonly kind: "knock";
  readonly at: number;
  readonly pitch: number;
  readonly gain: number;
}

interface Click {
  readonly kind: "click";
  readonly at: number;
  readonly center: number;
  readonly gain: number;
}

interface Swish {
  readonly kind: "swish";
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly length: number;
  readonly gain: number;
}

interface Pop {
  readonly kind: "pop";
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly gain: number;
}

interface Thud {
  readonly kind: "thud";
  readonly at: number;
  readonly gain: number;
}

type Layer = Knock | Click | Swish | Pop | Thud;

const MASTER = 0.5;
const ROOM = 0.1;

const CUES: Record<SoundCue, readonly Layer[]> = {
  send: [{ kind: "swish", at: 0, from: 900, to: 3200, length: 0.09, gain: 0.16 }],
  start: [{ kind: "click", at: 0, center: 1900, gain: 0.22 }],
  think: [{ kind: "swish", at: 0, from: 520, to: 1250, length: 0.2, gain: 0.07 }],
  tool: [{ kind: "click", at: 0, center: 3400, gain: 0.09 }],
  delegate: [
    { kind: "swish", at: 0, from: 1400, to: 2600, length: 0.06, gain: 0.1 },
    { kind: "click", at: 0.055, center: 2300, gain: 0.14 },
  ],
  approval: [
    { kind: "knock", at: 0, pitch: 1, gain: 0.26 },
    { kind: "knock", at: 0.13, pitch: 0.94, gain: 0.22 },
  ],
  finish: [{ kind: "swish", at: 0, from: 2200, to: 900, length: 0.16, gain: 0.08 }],
  drain: [
    { kind: "swish", at: 0, from: 1600, to: 380, length: 0.34, gain: 0.09 },
    { kind: "thud", at: 0.3, gain: 0.1 },
  ],
  done: [{ kind: "pop", at: 0, from: 380, to: 820, gain: 0.22 }],
  error: [{ kind: "thud", at: 0, gain: 0.24 }],
};

const HIT: Record<SoundCue, number> = {
  send: 0,
  start: 0,
  think: 0.08,
  tool: 0,
  delegate: 0.055,
  approval: 0,
  finish: 0.06,
  drain: 0.3,
  done: 0.02,
  error: 0.01,
};

export class SoundSynth {
  hitOffsetMs(cue: SoundCue): number {
    return HIT[cue] * 1000;
  }

  private context: AudioContext | null = null;
  private dry: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  play(cue: SoundCue): void {
    const context = this.ensure();
    if (!context || !this.dry) return;
    if (context.state === "suspended") void context.resume();
    const start = context.currentTime + 0.01;
    for (const layer of CUES[cue]) this.layer(context, this.dry, layer, start + layer.at + SoundSynth.jitter(0.003));
  }

  unlock(): void {
    const context = this.ensure();
    if (context?.state === "suspended") void context.resume();
  }

  close(): void {
    void this.context?.close();
    this.context = null;
    this.dry = null;
    this.noise = null;
  }

  private ensure(): AudioContext | null {
    if (this.context) return this.context;
    if (typeof AudioContext === "undefined") return null;
    const context = new AudioContext({ latencyHint: "interactive" });
    const master = context.createGain();
    master.gain.value = MASTER;
    const tone = context.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 7000;
    master.connect(tone).connect(context.destination);
    const dry = context.createGain();
    dry.connect(master);
    const room = context.createConvolver();
    room.buffer = SoundSynth.room(context);
    const wet = context.createGain();
    wet.gain.value = ROOM;
    dry.connect(room).connect(wet).connect(master);
    this.context = context;
    this.dry = dry;
    this.noise = SoundSynth.whiteNoise(context, 0.3);
    return context;
  }

  private layer(context: AudioContext, output: AudioNode, layer: Layer, at: number): void {
    const level = layer.gain * (1 + SoundSynth.jitter(0.12));
    if (layer.kind === "knock") this.knock(context, output, layer.pitch, level, at);
    else if (layer.kind === "click") this.click(context, output, layer.center, level, at);
    else if (layer.kind === "swish") this.swish(context, output, layer, level, at);
    else if (layer.kind === "pop") this.pop(context, output, layer, level, at);
    else this.thud(context, output, level, at);
  }

  private knock(context: AudioContext, output: AudioNode, pitch: number, level: number, at: number): void {
    const body = context.createOscillator();
    const bodyGain = context.createGain();
    const base = 210 * pitch * (1 + SoundSynth.jitter(0.03));
    body.type = "sine";
    body.frequency.setValueAtTime(base * 1.5, at);
    body.frequency.exponentialRampToValueAtTime(base, at + 0.02);
    SoundSynth.envelope(bodyGain.gain, at, level, 0.0015, 0.05);
    body.connect(bodyGain).connect(output);
    body.start(at);
    body.stop(at + 0.2);
    body.onended = () => bodyGain.disconnect();
    this.noiseBurst(context, output, at, { type: "bandpass", frequency: 1100 * pitch, q: 2.2 }, level * 0.7, 0.0008, 0.018);
  }

  private click(context: AudioContext, output: AudioNode, center: number, level: number, at: number): void {
    this.noiseBurst(context, output, at, { type: "bandpass", frequency: center * (1 + SoundSynth.jitter(0.06)), q: 4 }, level, 0.0005, 0.008);
    this.noiseBurst(context, output, at + 0.004, { type: "highpass", frequency: center * 1.6, q: 0.7 }, level * 0.35, 0.0005, 0.004);
  }

  private swish(context: AudioContext, output: AudioNode, layer: Swish, level: number, at: number): void {
    if (!this.noise) return;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 1.1;
    band.frequency.setValueAtTime(layer.from, at);
    band.frequency.exponentialRampToValueAtTime(layer.to, at + layer.length);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.linearRampToValueAtTime(level, at + layer.length * 0.35);
    envelope.gain.linearRampToValueAtTime(0.0001, at + layer.length);
    source.connect(band).connect(envelope).connect(output);
    source.start(at, Math.random() * 0.15);
    source.stop(at + layer.length + 0.02);
    source.onended = () => envelope.disconnect();
  }

  private pop(context: AudioContext, output: AudioNode, layer: Pop, level: number, at: number): void {
    const bubble = context.createOscillator();
    const gain = context.createGain();
    bubble.type = "sine";
    bubble.frequency.setValueAtTime(layer.from, at);
    bubble.frequency.exponentialRampToValueAtTime(layer.to, at + 0.045);
    SoundSynth.envelope(gain.gain, at, level, 0.003, 0.03);
    bubble.connect(gain).connect(output);
    bubble.start(at);
    bubble.stop(at + 0.14);
    bubble.onended = () => gain.disconnect();
    this.noiseBurst(context, output, at, { type: "bandpass", frequency: 1600, q: 3 }, level * 0.25, 0.0008, 0.006);
  }

  private thud(context: AudioContext, output: AudioNode, level: number, at: number): void {
    const body = context.createOscillator();
    const gain = context.createGain();
    body.type = "sine";
    body.frequency.setValueAtTime(140, at);
    body.frequency.exponentialRampToValueAtTime(70, at + 0.09);
    SoundSynth.envelope(gain.gain, at, level, 0.003, 0.07);
    body.connect(gain).connect(output);
    body.start(at);
    body.stop(at + 0.3);
    body.onended = () => gain.disconnect();
    this.noiseBurst(context, output, at, { type: "lowpass", frequency: 500, q: 0.7 }, level * 0.5, 0.002, 0.03);
  }

  private noiseBurst(
    context: AudioContext,
    output: AudioNode,
    at: number,
    filter: { readonly type: BiquadFilterType; readonly frequency: number; readonly q: number },
    level: number,
    attack: number,
    decay: number,
  ): void {
    if (!this.noise) return;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const shape = context.createBiquadFilter();
    shape.type = filter.type;
    shape.frequency.value = filter.frequency;
    shape.Q.value = filter.q;
    const gain = context.createGain();
    SoundSynth.envelope(gain.gain, at, level, attack, decay);
    source.connect(shape).connect(gain).connect(output);
    source.start(at, Math.random() * 0.2);
    source.stop(at + attack + decay * 6 + 0.01);
    source.onended = () => gain.disconnect();
  }

  private static envelope(param: AudioParam, at: number, level: number, attack: number, decay: number): void {
    param.setValueAtTime(0.0001, at);
    param.linearRampToValueAtTime(Math.max(0.0002, level), at + attack);
    param.setTargetAtTime(0.0001, at + attack, decay / 3);
  }

  private static jitter(amount: number): number {
    return (Math.random() * 2 - 1) * amount;
  }

  private static whiteNoise(context: BaseAudioContext, seconds: number): AudioBuffer {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) data[index] = Math.random() * 2 - 1;
    return buffer;
  }

  private static room(context: BaseAudioContext): AudioBuffer {
    const length = Math.ceil(context.sampleRate * 0.35);
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let smooth = 0;
      for (let index = 0; index < length; index += 1) {
        smooth = smooth * 0.55 + (Math.random() * 2 - 1) * 0.45;
        data[index] = smooth * Math.exp((-index / length) * 8);
      }
    }
    return buffer;
  }
}
