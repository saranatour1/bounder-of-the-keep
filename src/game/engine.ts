import { flightStretch, opening, ROWS, stretch } from "./levels";
import type { SoundKind } from "./sound";
import type { Level } from "./campaign";

/** Physics constants, in tiles and seconds. */
const GRAVITY = 32;
const JUMP = 12.5;
const ACCEL = 24;
const MAX_SPEED = 6.5;
const FRICTION = 11;
const RESTITUTION = 0.5;
const BOUNCE_MIN = 4.5;
/**
 * Ramps: a ball rolling into one keeps its speed and follows the slope, and while you push
 * uphill the slope only pulls back with this share of gravity, so a rolling ball can climb.
 */
const RAMP_GRIP = 0.45;
/** Forgiveness: a jump still counts just after rolling off a ledge, or just before landing. */
const COYOTE = 0.09;
const JUMP_BUFFER = 0.12;
/** Squash and stretch is a damped spring, so the ball wobbles back instead of snapping. */
const SQUASH_K = 360;
const SQUASH_DAMP = 20;
/** Flight: the wall scrolls you forward and every tap is a flap. */
const FLY_SPEED = 5;
const FLAP = 8.6;
const FLY_GRAVITY = 24;
const FLY_MAX_FALL = 11;
/**
 * The stretch from which each twist can turn up. The gentle ones come first, and flight is
 * the late game: its first one is guaranteed at its stretch, several minutes into a run.
 */
const UNLOCK: Record<TwistKind, number> = { night: 5, gale: 5, moon: 15, swarm: 20, rush: 25, flight: 30 };
const FLIGHT_FROM = UNLOCK.flight;
export const RADIUS = 0.42;
/** The inflated ball: too big for the low tunnels, light enough to ride an updraft. */
export const BIG_RADIUS = 0.64;
/** Half the hoop's height, in tiles: tall enough for the ball to pass through. */
export const HOOP_HALF = 0.62;

export const RING_POINTS = 500;
export const CHECKPOINT_POINTS = 250;
export const LIFE_POINTS = 1000;
export const DISTANCE_POINTS = 10;
export const STOMP_POINTS = 300;
export const FLIER_RADIUS = 0.36;
const LOOKAHEAD = 64;

export type Status = "ready" | "playing" | "gameOver" | "cleared";
export type Input = { left: boolean; right: boolean; jump: boolean; /** Set on each press, so a tap shorter than a frame still counts. */ tapped?: boolean };
export type Hud = {
  lives: number;
  rings: number;
  score: number;
  distance: number;
  stage: number;
  status: Status;
  combo: number;
  twist: TwistKind | null;
  banner: { title: string; sub: string } | null;
  /** Set when playing a hand-built level. */
  level: { index: number; name: string; goal: string; time: number; ringsTotal: number } | null;
};
export type TwistKind = "night" | "gale" | "moon" | "swarm" | "rush" | "flight";
/** Twists: two-stretch surprises that change the run, each with a line of story. */
export const TWISTS: Record<TwistKind, { title: string; sub: string }> = {
  night: { title: "Night falls on the rampart", sub: "The lamps are out. Roll by the glow of the hoops." },
  gale: { title: "A gale off the sea", sub: "The wind wants you back where you started. Lean into it." },
  moon: { title: "The old moon rises", sub: "It pulls on everything up here. Bounces float." },
  swarm: { title: "The bugs have woken", sub: "A whole swarm. Land on their heads." },
  rush: { title: "The wall tilts downhill", sub: "Faster now. Much faster." },
  flight: { title: "The wind lifts you off the wall", sub: "Tap to flap. Thread the gaps, and keep off the spikes." },
};
export type Particle = { x: number; y: number; vx: number; vy: number; t: number; life: number; color: string; size: number; g: number };
export type Popup = { x: number; y: number; text: string; t: number };
export type Flash = { color: string; t: number; dur: number };
export type Burst = { x: number; y: number; t: number; color: string };
/** A flier: "v" bobs up and down in place, "w" patrols side to side. */
export type Flier = { kind: "v" | "w"; x0: number; y0: number; x: number; y: number; phase: number; alive: boolean };

export class Game {
  /** grid[row][column]; columns are appended as the ball heads right. */
  grid: string[][] = [];
  w = 0;
  h = ROWS;
  stretches = 0;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  angle = 0;
  squash = 0;
  squashV = 0;
  /** The ball's radius: RADIUS, or BIG_RADIUS once a bellows has blown it up. */
  r = RADIUS;
  /** Seconds of grace after a flier knocks the air out of a big ball. */
  shield = 0;
  /** Where the ball was one step ago; the renderer blends toward the current position. */
  prevX = 0;
  prevY = 0;
  prevAngle = 0;
  /** How far the clock is between the last step and the next, from 0 to 1. */
  alpha = 1;
  /** Seconds since the last flap, for the wing stroke. */
  flapT = 99;
  private coyote = 0;
  private buffer = 0;
  private jumpHeld = false;
  spawnX = 0;
  spawnY = 0;
  grounded = false;
  /** Set while the ball rolls on a ramp: the slope's normal, and how long ago it touched. */
  slopeNx = 0;
  slopeT = 0;
  lives = 3;
  rings = 0;
  score = 0;
  bestX = 0;
  status: Status = "ready";
  dying = 0;
  time = 0;
  shake = 0;
  bursts: Burst[] = [];
  fliers: Flier[] = [];
  particles: Particle[] = [];
  popups: Popup[] = [];
  flash: Flash | null = null;
  combo = 0;
  comboTimer = 0;
  /** Hit-stop: the world pauses for a few frames on a heavy impact. */
  freeze = 0;
  zones: { kind: TwistKind; x0: number; x1: number }[] = [];
  twist: TwistKind | null = null;
  banner: { title: string; sub: string; t: number } | null = null;
  private lastTwist: TwistKind | null = null;
  private flown = false;
  /** The hand-built level being played, or null for the endless run. */
  level: Level | null = null;
  levelIndex = -1;
  ringsTotal = 0;
  /** Seconds spent rolling in this run, not counting the ready sheet. */
  runTime = 0;
  /** Preview a twist from the start of the run (the page's ?twist= parameter). */
  previewTwist: TwistKind | null = null;
  /** Set by the view to hear game events. */
  onSound: (kind: SoundKind, strength?: number) => void = () => {};
  /** Bumped whenever the course is rebuilt, so the renderer drops its cache. */
  tilesVersion = 0;
  private lastStage = 1;

  constructor(
    readonly input: Input,
    readonly onChange: () => void,
  ) {
    this.reset();
  }

  get distance() {
    return Math.max(0, Math.floor(this.bestX - this.spawnStart));
  }
  private spawnStart = 0;

  /** Stages tick over every 60 tiles; the generator ramps difficulty by stretch. */
  get stage() {
    return 1 + Math.floor(this.distance / 60);
  }

  hud(): Hud {
    return {
      lives: this.lives,
      rings: this.rings,
      score: this.score,
      distance: this.distance,
      stage: this.stage,
      status: this.status,
      combo: this.comboTimer > 0 ? this.combo : 0,
      twist: this.twist,
      banner: this.banner ? { title: this.banner.title, sub: this.banner.sub } : null,
      level: this.level
        ? { index: this.levelIndex, name: this.level.name, goal: this.level.goal, time: Math.floor(this.runTime), ringsTotal: this.ringsTotal }
        : null,
    };
  }

  private append(cols: string[][]) {
    for (const col of cols) {
      const tx = this.grid[0].length;
      for (let r = 0; r < ROWS; r++) {
        const c = col[r];
        if (c === "v" || c === "w") {
          this.fliers.push({ kind: c, x0: tx + 0.5, y0: r + 0.5, x: tx + 0.5, y: r + 0.5, phase: Math.random() * 6, alive: true });
          this.grid[r].push(".");
        } else this.grid[r].push(c);
      }
    }
    this.w = this.grid[0].length;
  }

  private ensureAhead() {
    if (this.level) return;
    while (this.w < this.x + LOOKAHEAD) {
      const i = this.stretches;
      const previewFlight = this.previewTwist === "flight" && i === 1;
      if (previewFlight || (i >= 5 && (i - 5) % 5 === 0)) {
        const kinds = (Object.keys(TWISTS) as TwistKind[]).filter(
          (k) => k !== this.lastTwist && i >= UNLOCK[k],
        );
        const firstFlight = i === FLIGHT_FROM && !this.flown;
        const kind = previewFlight || firstFlight ? "flight" : kinds[Math.floor(Math.random() * kinds.length)];
        this.lastTwist = kind;
        const x0 = this.w;
        if (kind === "flight") {
          // One flying stretch, then a landing strip outside the zone to roll out onto.
          this.flown = true;
          const { flight, landing } = flightStretch(this.stretches++);
          this.append(flight);
          this.zones.push({ kind, x0, x1: this.w });
          this.append(landing);
          continue;
        }
        this.append(stretch(this.stretches++, kind === "swarm"));
        this.append(stretch(this.stretches++, kind === "swarm"));
        this.zones.push({ kind, x0, x1: this.w });
      } else this.append(stretch(this.stretches++));
    }
  }

  /** Little bits of stuff flying off an impact. */
  private emit(x: number, y: number, n: number, color: string, speed: number, g: number, life = 0.5, size = 0.08) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (g ? speed * 0.4 : 0), t: 0, life: life * (0.7 + Math.random() * 0.5), color, size: size * (0.6 + Math.random() * 0.8), g });
    }
  }

  private popup(x: number, y: number, text: string) {
    this.popups.push({ x, y, text, t: 0 });
  }

  /** Hoops and stomps chain into a combo for 2.5 s; points multiply up to ×5. */
  private chain(base: number, x: number, y: number) {
    this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
    this.comboTimer = 2.5;
    const mult = Math.min(this.combo, 5);
    const pts = base * mult;
    this.score += pts;
    this.popup(x, y - 0.6, mult > 1 ? `+${pts} ×${mult}` : `+${pts}`);
  }

  reset() {
    this.grid = Array.from({ length: ROWS }, () => []);
    this.w = 0;
    this.stretches = 0;
    this.fliers = [];
    this.particles = [];
    this.popups = [];
    this.zones = [];
    this.twist = null;
    this.banner = null;
    this.flash = null;
    this.combo = 0;
    this.comboTimer = 0;
    this.freeze = 0;
    this.lastTwist = null;
    this.flown = false;
    if (this.level) {
      this.append(this.level.columns.map((c) => [...c]));
      this.zones = this.level.zones.map((z) => ({ ...z }));
      this.ringsTotal = this.grid.reduce((n, row) => n + row.filter((c) => c === "o").length, 0);
    } else this.append(opening());
    this.runTime = 0;
    this.spawnX = 2.5;
    this.spawnY = ROWS - 1 - RADIUS;
    this.spawnStart = this.spawnX;
    this.bestX = this.spawnX;
    this.lives = 3;
    this.rings = 0;
    this.score = 0;
    this.lastStage = 1;
    this.bursts = [];
    this.tilesVersion++;
    this.respawn();
    if (!this.level && this.previewTwist && this.previewTwist !== "flight") this.zones.push({ kind: this.previewTwist, x0: 0, x1: this.w + 40 });
    this.ensureAhead();
  }

  /** Play a hand-built level, or the endless run with null. */
  loadLevel(level: Level | null, index = -1) {
    this.level = level;
    this.levelIndex = index;
    this.reset();
    this.status = "ready";
    this.onChange();
  }

  start() {
    if (this.status === "ready") this.status = "playing";
    this.onChange();
  }

  restart() {
    this.reset();
    this.status = "playing";
    this.onChange();
  }

  respawn() {
    this.x = this.spawnX;
    this.y = this.spawnY;
    this.vx = 0;
    this.vy = 0;
    this.dying = 0;
    this.squash = 0;
    this.squashV = 0;
    this.r = RADIUS;
    this.shield = 0;
    this.coyote = 0;
    this.buffer = 0;
    this.snap();
  }

  /** Line the drawn position up with the real one, so a respawn doesn't streak across the screen. */
  snap() {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevAngle = this.angle;
  }

  solid(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return true;
    return this.grid[ty][tx] === "#";
  }

  /** Advance the simulation by one fixed step of h seconds. */
  step(h: number) {
    this.time += h;
    this.flapT += h;
    this.shield = Math.max(0, this.shield - h);
    this.slopeT = Math.max(0, this.slopeT - h);
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevAngle = this.angle;
    // Semi-implicit spring: positive squashes flat, negative stretches tall.
    this.squashV += (-SQUASH_K * this.squash - SQUASH_DAMP * this.squashV) * h;
    this.squash = Math.max(-0.6, Math.min(1, this.squash + this.squashV * h));
    if (Math.abs(this.squash) < 1e-4 && Math.abs(this.squashV) < 1e-3) this.squash = this.squashV = 0;
    this.shake = Math.max(0, this.shake - h * 3);
    for (const b of this.bursts) b.t += h;
    if (this.bursts.length && this.bursts[0].t > 0.8) this.bursts = this.bursts.filter((b) => b.t <= 0.8);
    if (this.flash && (this.flash.t += h) > this.flash.dur) this.flash = null;
    for (const q of this.popups) q.t += h;
    if (this.popups.length && this.popups[0].t > 1.1) this.popups = this.popups.filter((q) => q.t <= 1.1);
    if (this.banner && (this.banner.t += h) > 3.4) {
      this.banner = null;
      this.onChange();
    }
    if (this.freeze > 0) {
      this.freeze -= h;
      return;
    }
    for (const q of this.particles) {
      q.t += h;
      q.vy += q.g * h;
      q.x += q.vx * h;
      q.y += q.vy * h;
    }
    if (this.particles.length && this.particles.some((q) => q.t > q.life)) this.particles = this.particles.filter((q) => q.t <= q.life);
    if (this.comboTimer > 0 && (this.comboTimer -= h) <= 0) {
      this.combo = 0;
      this.onChange();
    }
    if (this.status !== "playing") return;

    // Which twist, if any, is the ball rolling through?
    const zone = this.zones.find((z) => this.x >= z.x0 && this.x < z.x1);
    const twist = zone?.kind ?? null;
    if (twist !== this.twist) {
      this.twist = twist;
      if (twist) {
        this.banner = { ...TWISTS[twist], t: 0 };
        this.flash = { color: "#ffffff", t: 0, dur: 0.35 };
        this.onSound("stage");
      }
      this.onChange();
    }
    this.runTime += h;
    if (this.dying > 0) {
      this.dying -= h;
      if (this.dying <= 0) this.respawn();
      return;
    }

    const moon = this.twist === "moon";
    const rush = this.twist === "rush";
    const gravity = moon ? GRAVITY * 0.55 : GRAVITY;
    const maxSpeed = rush ? MAX_SPEED * 1.45 : MAX_SPEED;
    const dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const pressed = (this.input.jump && !this.jumpHeld) || !!this.input.tapped;
    this.input.tapped = false;
    this.jumpHeld = this.input.jump;
    if (this.twist === "flight") {
      this.fly(h, dir, pressed);
      return;
    }
    if (dir !== 0) this.vx += dir * (rush ? ACCEL * 1.4 : ACCEL) * h;
    else {
      const f = FRICTION * h * (this.grounded ? 1 : 0.25);
      this.vx = Math.abs(this.vx) <= f ? 0 : this.vx - Math.sign(this.vx) * f;
    }
    if (this.twist === "gale") this.vx -= (5 + 3 * Math.sin(this.time * 1.7)) * h;
    this.vx = Math.max(-maxSpeed, Math.min(maxSpeed, this.vx));
    // Coyote time and a jump buffer make the timing forgiving.
    this.coyote = this.grounded ? COYOTE : Math.max(0, this.coyote - h);
    this.buffer = pressed ? JUMP_BUFFER : Math.max(0, this.buffer - h);
    if ((this.buffer > 0 || this.input.jump) && this.coyote > 0) {
      this.vy = (moon ? -JUMP * 0.78 : -JUMP) * (this.big ? 0.9 : 1);
      this.emit(this.x, this.y + this.r, 4, "#fff6e8", 2, 6, 0.35, 0.07);
      this.grounded = false;
      this.coyote = 0;
      this.buffer = 0;
      // A quick stretch upward on takeoff, which springs back in the air.
      this.squashV -= 9;
      this.onSound("jump");
    }
    // Updraft wells: a big ball is light enough to be carried up; a small one only slows.
    const lift = this.inUpdraft() ? (this.big ? -GRAVITY * 2.3 : -GRAVITY * 0.35) : 0;
    // Pushing up a ramp: the slope holds part of the ball's weight, so the climb doesn't stall.
    const climbing = this.slopeT > 0 && dir !== 0 && dir * this.slopeNx < 0;
    this.vy = Math.min(this.vy + (gravity * (climbing ? RAMP_GRIP : 1) + lift) * h, 22);
    if (lift && this.big) {
      // Air drag in the well, so a falling ball is caught softly and rises at an easy pace.
      this.vy *= 1 - Math.min(1, h * 3);
      this.vy = Math.max(this.vy, -6);
    }
    this.advance(h);
  }

  get big() {
    return this.r > RADIUS;
  }

  private inUpdraft() {
    const tx = Math.floor(this.x);
    const ty = Math.floor(this.y);
    return ty >= 0 && ty < this.h && tx >= 0 && tx < this.w && this.grid[ty][tx] === "u";
  }

  /** Blow the ball up, or let the air out. */
  private setBig(big: boolean) {
    if (big === this.big) return;
    this.r = big ? BIG_RADIUS : RADIUS;
    this.squashV += big ? -14 : 14;
    this.popup(this.x, this.y - 1, big ? "Puffed up" : "Shrunk");
    this.emit(this.x, this.y, 12, big ? "#fff6e8" : "#ffd84a", 4, 2, 0.5, 0.08);
    this.bursts.push({ x: this.x, y: this.y, t: 0, color: big ? "#ffffff" : "#ffcc12" });
    this.onSound(big ? "life" : "stomp");
    this.onChange();
  }

  /**
   * Flight: the ball is carried forward (left and right only nudge the pace), each tap is a
   * flap, and there's no pause on the way in or out: the speed eases over.
   */
  private fly(h: number, dir: number, pressed: boolean) {
    const target = FLY_SPEED + dir * 1.4;
    this.vx += (target - this.vx) * Math.min(1, h * 3);
    if (pressed) {
      this.vy = -FLAP;
      this.flapT = 0;
      this.squashV -= 7;
      this.emit(this.x - this.r * 0.6, this.y + this.r * 0.3, 5, "#fff6e8", 2.2, 3, 0.4, 0.07);
      this.onSound("jump", 0.6);
    }
    this.vy = Math.min(this.vy + FLY_GRAVITY * h, FLY_MAX_FALL);
    this.advance(h);
  }

  /** Move, collide, pick things up, and count the distance. Shared by rolling and flying. */
  private advance(h: number) {
    this.x += this.vx * h;
    this.y += this.vy * h;
    this.angle += (this.vx * h) / this.r;
    this.collide();
    this.pickups();
    if (this.status === "playing" && this.dying <= 0) this.updateFliers();

    if (this.x > this.bestX) {
      const before = Math.floor(this.bestX);
      this.bestX = this.x;
      const gained = Math.floor(this.bestX) - before;
      if (gained > 0) {
        this.score += gained * DISTANCE_POINTS;
        if (this.stage !== this.lastStage) {
          this.lastStage = this.stage;
          this.bursts.push({ x: this.x, y: this.y, t: 0, color: "#ffffff" });
          this.onSound("stage");
        }
        this.onChange();
      }
      this.ensureAhead();
    }
  }

  /** Push the ball out along (nx, ny) by pen tiles and bounce off that surface. */
  private resolve(nx: number, ny: number, pen: number, ramp = false) {
    this.x += nx * pen;
    this.y += ny * pen;
    const vn = this.vx * nx + this.vy * ny;
    const speed = Math.hypot(this.vx, this.vy);
    if (ramp && ny < -0.5 && this.twist !== "flight") {
      this.slopeNx = nx;
      this.slopeT = 0.05;
    }
    if (ramp && ny < -0.5 && vn < 0 && -vn < speed * 0.75 && this.twist !== "flight") {
      // Rolling onto a slope: turn along it and keep the speed, instead of bouncing off it like a wall.
      const tx = -ny;
      const ty = nx;
      const along = Math.sign(this.vx * tx + this.vy * ty) || 1;
      this.vx = along * speed * tx;
      this.vy = along * speed * ty;
    } else if (vn < 0) {
      const hard = -vn > BOUNCE_MIN;
      const e = hard ? RESTITUTION : 0;
      this.vx -= (1 + e) * vn * nx;
      this.vy -= (1 + e) * vn * ny;
      if (hard) {
        // Kick the spring rather than set it, so the squash builds over a few milliseconds.
        this.squashV += Math.min(1, -vn / 14) * 32;
        this.shake = Math.max(this.shake, Math.min(0.25, -vn / 60));
        this.onSound("bounce", Math.min(1, -vn / 16));
        if (ny < -0.6) this.emit(this.x, this.y + this.r * 0.9, Math.min(10, Math.round(-vn / 2)), "#fff6e8", 2.5, 7, 0.45, 0.08);
      }
    }
    if (ny < -0.6) this.grounded = true;
    // Flying into the face of a wall costs a ball.
    if (this.twist === "flight" && Math.abs(nx) > 0.7 && this.dying <= 0) this.die();
  }

  /** Circle against a convex polygon (a ramp triangle). */
  private collidePoly(pts: [number, number][]) {
    let best = Infinity;
    let bx = 0;
    let by = 0;
    let inside = true;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [cx, cy] = pts[(i + 1) % pts.length];
      const ex = cx - ax;
      const ey = cy - ay;
      if (ex * (this.y - ay) - ey * (this.x - ax) < 0) inside = false;
      const t = Math.max(0, Math.min(1, ((this.x - ax) * ex + (this.y - ay) * ey) / (ex * ex + ey * ey)));
      const qx = ax + ex * t;
      const qy = ay + ey * t;
      const d2 = (this.x - qx) ** 2 + (this.y - qy) ** 2;
      if (d2 < best) {
        best = d2;
        bx = qx;
        by = qy;
      }
    }
    const d = Math.sqrt(best);
    if (!inside && d >= this.r) return;
    let nx = this.x - bx;
    let ny = this.y - by;
    if (d < 1e-6) {
      nx = 0;
      ny = -1;
    } else {
      nx /= d;
      ny /= d;
    }
    if (inside) this.resolve(-nx, -ny, this.r + d, true);
    else this.resolve(nx, ny, this.r - d, true);
  }

  private collide() {
    this.grounded = false;
    for (let pass = 0; pass < 2; pass++)
      for (let ty = Math.floor(this.y - this.r); ty <= Math.floor(this.y + this.r); ty++)
        for (let tx = Math.floor(this.x - this.r); tx <= Math.floor(this.x + this.r); tx++) {
          const c = ty >= 0 && ty < this.h && tx >= 0 && tx < this.w ? this.grid[ty][tx] : "#";
          // Ramps: "/" rises to the right, "\\" falls. Points go clockwise on screen.
          if (c === "/") {
            this.collidePoly([[tx, ty + 1], [tx + 1, ty], [tx + 1, ty + 1]]);
            continue;
          }
          if (c === "\\") {
            this.collidePoly([[tx, ty], [tx + 1, ty + 1], [tx, ty + 1]]);
            continue;
          }
          if (c !== "#") continue;
          const px = Math.max(tx, Math.min(this.x, tx + 1));
          const py = Math.max(ty, Math.min(this.y, ty + 1));
          let dx = this.x - px;
          let dy = this.y - py;
          const d2 = dx * dx + dy * dy;
          if (d2 >= this.r * this.r) continue;
          let d = Math.sqrt(d2);
          if (d < 1e-6) {
            dx = 0;
            dy = -1;
            d = 0;
          } else {
            dx /= d;
            dy /= d;
          }
          this.resolve(dx, dy, this.r - d);
        }
  }

  private updateFliers() {
    for (const f of this.fliers) {
      if (!f.alive || Math.abs(f.x0 - this.x) > 30) continue;
      if (f.kind === "v") {
        f.y = f.y0 + Math.sin(this.time * 2.2 + f.phase) * 1.2;
      } else {
        f.x = f.x0 + Math.sin(this.time * 1.3 + f.phase) * 2.4;
        f.y = f.y0 + Math.sin(this.time * 4 + f.phase) * 0.25;
      }
      const dx = this.x - f.x;
      const dy = this.y - f.y;
      if (Math.hypot(dx, dy) >= this.r + FLIER_RADIUS) continue;
      if (this.vy > 0 && dy < -0.25) {
        // Landed on it from above.
        f.alive = false;
        this.vy = -JUMP * 0.8;
        this.chain(STOMP_POINTS, f.x, f.y);
        this.emit(f.x, f.y, 14, "#4a2a66", 5, 14, 0.6, 0.1);
        this.emit(f.x, f.y, 6, "#e9e4f2", 4, 10, 0.5, 0.08);
        this.freeze = 0.06;
        this.shake = Math.max(this.shake, 0.2);
        this.bursts.push({ x: f.x, y: f.y, t: 0, color: "#2a1838" });
        this.onSound("stomp");
        this.onChange();
      } else if (this.shield > 0) {
        continue;
      } else if (this.big) {
        // A big ball only loses its air; a small one pops.
        this.setBig(false);
        this.shield = 1.2;
        this.vx = Math.sign(dx || 1) * 4;
        this.vy = -6;
        this.shake = Math.max(this.shake, 0.2);
      } else return this.die();
    }
    if (this.fliers.length > 40) this.fliers = this.fliers.filter((f) => f.alive && f.x0 > this.x - 40);
  }

  private pickups() {
    for (let ty = Math.floor(this.y) - 1; ty <= Math.floor(this.y) + 1; ty++)
      for (let tx = Math.floor(this.x) - 1; tx <= Math.floor(this.x) + 1; tx++) {
        if (ty < 0 || tx < 0 || ty >= this.h || tx >= this.w) continue;
        const c = this.grid[ty][tx];
        const cx = tx + 0.5;
        const cy = ty + 0.5;
        const dist = Math.hypot(this.x - cx, this.y - cy);
        if (c === "o" && Math.abs(this.x - cx) < 0.3 && Math.abs(this.y - cy) < HOOP_HALF) {
          this.grid[ty][tx] = ".";
          this.rings++;
          this.chain(RING_POINTS, cx, cy);
          this.emit(cx, cy, 12, "#ffd84a", 4.5, 0, 0.5, 0.07);
          this.onSound("hoop");
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#ffcc12" });
          this.onChange();
        } else if (c === "+" && dist < 0.8) {
          this.grid[ty][tx] = ".";
          this.lives++;
          this.score += LIFE_POINTS;
          this.popup(cx, cy - 0.6, "+1 ball");
          this.emit(cx, cy, 10, "#ff6a4a", 3.5, 0, 0.5, 0.08);
          this.onSound("life");
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#b3271b" });
          this.onChange();
        } else if (c === "C" && dist < 0.9) {
          this.grid[ty][tx] = "c";
          this.spawnX = cx;
          this.spawnY = ty + 1 - RADIUS;
          this.score += CHECKPOINT_POINTS;
          this.popup(cx, cy - 0.8, "Checkpoint");
          this.flash = { color: "#bfe8cf", t: 0, dur: 0.3 };
          this.onSound("checkpoint");
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#12402f" });
          this.onChange();
        } else if (c === "G" && dist < 0.5 + this.r) {
          this.status = "cleared";
          this.score += this.lives * LIFE_POINTS;
          this.popup(cx, cy - 1, "Through the gate");
          this.emit(cx, cy, 24, "#ffd84a", 6, 4, 0.8, 0.09);
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#12402f" });
          this.onSound("checkpoint");
          this.onChange();
          return;
        } else if (c === "B" && dist < 0.5 + this.r) {
          this.setBig(true);
        } else if (c === "p" && dist < 0.35 + this.r) {
          this.setBig(false);
        } else if (c === "^") {
          const nx = Math.max(tx + 0.12, Math.min(this.x, tx + 0.88));
          const ny = Math.max(ty + 0.45, Math.min(this.y, ty + 1));
          if (Math.hypot(this.x - nx, this.y - ny) < this.r * 0.9) return this.die();
        }
      }
  }

  private die() {
    if (this.dying > 0 || this.status !== "playing") return;
    this.lives--;
    this.emit(this.x, this.y, 16, "#c0321f", 6, 18, 0.7, 0.11);
    this.freeze = 0.12;
    this.flash = { color: "#ff3d12", t: 0, dur: 0.35 };
    this.combo = 0;
    this.comboTimer = 0;
    this.bursts.push({ x: this.x, y: this.y, t: 0, color: "#b3271b" });
    this.shake = 0.35;
    if (this.lives <= 0) {
      this.lives = 0;
      this.status = "gameOver";
      this.onSound("gameOver");
    } else {
      this.dying = 0.9;
      this.onSound("hurt");
    }
    this.onChange();
  }
}
