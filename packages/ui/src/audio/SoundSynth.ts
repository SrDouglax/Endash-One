export type SoundCue =
  | "send" | "think" | "tool" | "delegate" | "task" | "result" | "ask" | "question" | "answer"
  | "approval" | "approved" | "denied" | "finish" | "done" | "error" | "drain" | "stop";

interface Take {
  readonly buffer: AudioBuffer;
  readonly accent: number;
}

const FILES = import.meta.glob("./samples/*.ogg", { eager: true, query: "?inline", import: "default" }) as Record<string, string>;

export class SoundSynth {
  private context: AudioContext | null = null;
  private readonly takes = new Map<string, Promise<Take>>();
  private readonly last = new Map<SoundCue, number>();
  private readonly active = new Map<AudioBufferSourceNode, GainNode>();

  unlock(): void {
    if (typeof AudioContext === "undefined") return;
    this.context ??= new AudioContext({ latencyHint: "interactive" });
    if (this.context.state === "suspended") void this.context.resume().catch(() => {});
  }

  async prepare(cue: SoundCue) {
    this.unlock();
    const context = this.context;
    if (!context) return;
    const previous = this.last.get(cue);
    const index = previous === undefined ? Math.floor(Math.random() * 3) : (previous + 1 + Math.floor(Math.random() * 2)) % 3;
    const name = cue + "-" + (index + 1);
    try {
      const loading = this.takes.get(name) ?? this.decode(context, name);
      this.takes.set(name, loading);
      const { buffer, accent } = await loading;
      if (this.context !== context || context.state !== "running") return;
      const speed = 2 ** (SoundSynth.jitter(7) / 1200);
      const lead = 1000 * (accent / speed + (context.outputLatency || context.baseLatency || 0));
      return {
        lead,
        strike: (at: number, mirror: boolean) => {
          this.last.set(cue, index);
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.playbackRate.value = speed;
          const gain = context.createGain();
          gain.gain.value = (1 + SoundSynth.jitter(0.055)) / Math.sqrt(1 + this.active.size * 0.75);
          const tone = context.createBiquadFilter();
          tone.type = "highshelf";
          tone.frequency.value = 1500;
          tone.gain.value = SoundSynth.jitter(0.85);
          if (mirror) {
            const split = context.createChannelSplitter(2);
            const join = context.createChannelMerger(2);
            source.connect(split);
            split.connect(join, 0, 1);
            split.connect(join, 1, 0);
            join.connect(tone);
          } else source.connect(tone);
          tone.connect(gain).connect(context.destination);
          this.active.set(source, gain);
          source.onended = () => {
            this.active.delete(source);
            gain.disconnect();
          };
          source.start(context.currentTime + Math.max(0, at - performance.now() - lead) / 1000);
        },
      };
    } catch {
      this.takes.delete(name);
      return;
    }
  }

  silence(): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const [source, gain] of this.active) {
      gain.gain.setTargetAtTime(0, now, 0.003);
      source.stop(now + 0.016);
    }
    this.active.clear();
  }

  close(): void {
    this.silence();
    void this.context?.close();
    this.context = null;
    this.takes.clear();
    this.last.clear();
  }

  private async decode(context: AudioContext, name: string): Promise<Take> {
    const url = FILES[`./samples/${name}.ogg`];
    if (!url) throw new Error("sound.missingTake");
    const bytes = url.startsWith("data:")
      ? Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (char) => char.charCodeAt(0)).buffer
      : await (await fetch(url)).arrayBuffer();
    const buffer = await context.decodeAudioData(bytes);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    const span = Math.round(buffer.sampleRate * 0.005);
    let sum = 0;
    let maximum = 0;
    let hit = 0;
    for (let i = 0; i < buffer.length; i++) {
      sum += left[i]! ** 2 + right[i]! ** 2;
      if (i >= span) sum -= left[i - span]! ** 2 + right[i - span]! ** 2;
      if (sum > maximum) {
        maximum = sum;
        hit = i;
      }
    }
    return { buffer, accent: Math.max(0, hit - span / 2) / buffer.sampleRate };
  }

  private static jitter(amount: number): number {
    return (Math.random() * 2 - 1) * amount;
  }
}
