export type SoundCue = "send" | "start" | "think" | "tool" | "delegate" | "approval" | "finish" | "done" | "error" | "drain";

interface CueSpec {
  readonly samples: readonly string[];
  readonly level: number;
  readonly spread: number;
}

interface Take {
  readonly buffer: AudioBuffer;
  readonly hitSeconds: number;
  readonly normal: number;
}

const FILES = import.meta.glob("./samples/*.ogg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

const CUES: Record<SoundCue, CueSpec> = {
  send: { samples: ["scratch_001", "scratch_002", "scratch_003"], level: 0.5, spread: 0.06 },
  start: { samples: ["switch_002", "switch_005", "switch_006"], level: 0.55, spread: 0.05 },
  think: { samples: ["switch_002", "switch_005", "switch_006"], level: 0.45, spread: 0.05 },
  tool: { samples: ["click_002", "click_003", "click_005"], level: 0.32, spread: 0.08 },
  delegate: { samples: ["drop_002", "drop_003", "drop_004"], level: 0.6, spread: 0.05 },
  approval: { samples: ["question_002", "question_004"], level: 1.6, spread: 0.02 },
  finish: { samples: ["minimize_008"], level: 0.9, spread: 0.04 },
  done: { samples: ["confirmation_001", "confirmation_003"], level: 0.85, spread: 0.02 },
  error: { samples: ["error_005", "error_006", "error_008"], level: 0.6, spread: 0.03 },
  drain: { samples: ["maximize_006"], level: 0.55, spread: 0.03 },
};

const MASTER = 0.3;
const ROOM = 0.08;
const TARGET_RMS = 0.12;

export class SoundSynth {
  private context: AudioContext | null = null;
  private dry: GainNode | null = null;
  private loading: Promise<void> | null = null;
  private readonly takes = new Map<string, Take>();
  private readonly last = new Map<SoundCue, string>();

  hitOffsetMs(cue: SoundCue): number {
    const hits = CUES[cue].samples.map((name) => this.takes.get(name)?.hitSeconds).filter((value): value is number => value !== undefined);
    if (hits.length === 0) return 0;
    return (hits.reduce((sum, value) => sum + value, 0) / hits.length) * 1000;
  }

  play(cue: SoundCue): void {
    const context = this.ensure();
    if (!context || !this.dry) return;
    if (context.state === "suspended") void context.resume();
    const take = this.pick(cue);
    if (!take) return;
    const spec = CUES[cue];
    const source = context.createBufferSource();
    source.buffer = take.buffer;
    source.playbackRate.value = 1 + SoundSynth.jitter(spec.spread);
    const tone = context.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 5200 * (1 + SoundSynth.jitter(0.15));
    const gain = context.createGain();
    gain.gain.value = spec.level * take.normal * (1 + SoundSynth.jitter(0.12));
    const pan = context.createStereoPanner();
    pan.pan.value = SoundSynth.jitter(0.18);
    source.connect(tone).connect(gain).connect(pan).connect(this.dry);
    source.start(context.currentTime + 0.005);
    source.onended = () => pan.disconnect();
  }

  unlock(): void {
    const context = this.ensure();
    if (context?.state === "suspended") void context.resume();
  }

  close(): void {
    void this.context?.close();
    this.context = null;
    this.dry = null;
    this.loading = null;
    this.takes.clear();
  }

  private pick(cue: SoundCue): Take | null {
    const names = CUES[cue].samples.filter((name) => this.takes.has(name));
    if (names.length === 0) return null;
    const previous = this.last.get(cue);
    const fresh = names.length > 1 ? names.filter((name) => name !== previous) : names;
    const name = fresh[Math.floor(Math.random() * fresh.length)] ?? names[0];
    if (!name) return null;
    this.last.set(cue, name);
    return this.takes.get(name) ?? null;
  }

  private ensure(): AudioContext | null {
    if (this.context) return this.context;
    if (typeof AudioContext === "undefined") return null;
    const context = new AudioContext({ latencyHint: "interactive" });
    const master = context.createGain();
    master.gain.value = MASTER;
    master.connect(context.destination);
    const dry = context.createGain();
    dry.connect(master);
    const room = context.createConvolver();
    room.buffer = SoundSynth.room(context);
    const wet = context.createGain();
    wet.gain.value = ROOM;
    dry.connect(room).connect(wet).connect(master);
    this.context = context;
    this.dry = dry;
    this.loading ??= this.load(context);
    return context;
  }

  private async load(context: AudioContext): Promise<void> {
    const names = new Set(Object.values(CUES).flatMap((spec) => spec.samples));
    await Promise.all(
      [...names].map(async (name) => {
        const url = FILES[`./samples/${name}.ogg`];
        if (!url) return;
        try {
          const data = await (await fetch(url)).arrayBuffer();
          const buffer = await context.decodeAudioData(data);
          this.takes.set(name, SoundSynth.measure(buffer));
        } catch {
          return;
        }
      }),
    );
  }

  private static measure(buffer: AudioBuffer): Take {
    const data = buffer.getChannelData(0);
    let peak = 0;
    let peakIndex = 0;
    let sum = 0;
    for (let index = 0; index < data.length; index += 1) {
      const value = Math.abs(data[index] ?? 0);
      sum += value * value;
      if (value > peak) {
        peak = value;
        peakIndex = index;
      }
    }
    const span = Math.min(data.length, Math.ceil(buffer.sampleRate * 0.12));
    let loud = 0;
    for (let index = 0; index < span; index += 1) loud += (data[index] ?? 0) ** 2;
    const rms = Math.sqrt(Math.max(loud / Math.max(1, span), sum / Math.max(1, data.length)));
    return { buffer, hitSeconds: peakIndex / buffer.sampleRate, normal: Math.min(4, TARGET_RMS / Math.max(rms, 1e-4)) };
  }

  private static jitter(amount: number): number {
    return (Math.random() * 2 - 1) * amount;
  }

  private static room(context: BaseAudioContext): AudioBuffer {
    const length = Math.ceil(context.sampleRate * 0.3);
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
