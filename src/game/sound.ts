/** Small synthesized sound effects with the Web Audio API: no files, no packages. */
export type SoundKind = "bounce" | "jump" | "hoop" | "checkpoint" | "life" | "stomp" | "hurt" | "gameOver" | "stage";

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;

  /** Browsers only allow audio after a user gesture: call this from one. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    } else if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number, delay = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  play(kind: SoundKind, strength = 1) {
    if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;
    switch (kind) {
      case "bounce":
        this.tone(140 + strength * 160, 0.1, "sine", 0.1 + 0.25 * strength, 70);
        break;
      case "jump":
        this.tone(300, 0.14, "triangle", 0.18, 620);
        break;
      case "hoop":
        this.tone(988, 0.12, "sine", 0.22);
        this.tone(1480, 0.22, "sine", 0.18, undefined, 0.07);
        break;
      case "checkpoint":
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.16, "triangle", 0.18, undefined, i * 0.08));
        break;
      case "life":
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.14, "square", 0.08, undefined, i * 0.06));
        break;
      case "stomp":
        this.tone(260, 0.12, "square", 0.12, 90);
        this.tone(660, 0.1, "sine", 0.12, 990, 0.05);
        break;
      case "hurt":
        this.tone(440, 0.45, "sawtooth", 0.14, 110);
        break;
      case "gameOver":
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.25, "triangle", 0.16, undefined, i * 0.16));
        break;
      case "stage":
        this.tone(660, 0.12, "triangle", 0.14);
        this.tone(990, 0.2, "triangle", 0.14, undefined, 0.1);
        break;
    }
  }
}
