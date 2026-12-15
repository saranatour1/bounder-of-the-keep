import { opening, ROWS, stretch } from "./levels";

/** Physics constants, in tiles and seconds. */
const GRAVITY = 32;
const JUMP = 12.5;
const ACCEL = 24;
const MAX_SPEED = 6.5;
const FRICTION = 11;
const RESTITUTION = 0.5;
const BOUNCE_MIN = 4.5;
export const RADIUS = 0.42;
/** Half the hoop's height, in tiles: tall enough for the ball to pass through. */
export const HOOP_HALF = 0.62;

export const RING_POINTS = 500;
export const CHECKPOINT_POINTS = 250;
export const LIFE_POINTS = 1000;
export const DISTANCE_POINTS = 10;
const LOOKAHEAD = 64;

export type Status = "ready" | "playing" | "gameOver";
export type Input = { left: boolean; right: boolean; jump: boolean };
export type Hud = {
  lives: number;
  rings: number;
  score: number;
  distance: number;
  stage: number;
  status: Status;
};
export type Burst = { x: number; y: number; t: number; color: string };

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
  spawnX = 0;
  spawnY = 0;
  grounded = false;
  lives = 3;
  rings = 0;
  score = 0;
  bestX = 0;
  status: Status = "ready";
  dying = 0;
  time = 0;
  shake = 0;
  bursts: Burst[] = [];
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
    };
  }

  private append(cols: string[][]) {
    for (const col of cols) for (let r = 0; r < ROWS; r++) this.grid[r].push(col[r]);
    this.w = this.grid[0].length;
  }

  private ensureAhead() {
    while (this.w < this.x + LOOKAHEAD) this.append(stretch(this.stretches++));
  }

  reset() {
    this.grid = Array.from({ length: ROWS }, () => []);
    this.w = 0;
    this.stretches = 0;
    this.append(opening());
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
    this.ensureAhead();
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
  }

  solid(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return true;
    return this.grid[ty][tx] === "#";
  }

  /** Advance the simulation by one fixed step of h seconds. */
  step(h: number) {
    this.time += h;
    this.squash = Math.max(0, this.squash - h * 6);
    this.shake = Math.max(0, this.shake - h * 3);
    for (const b of this.bursts) b.t += h;
    if (this.bursts.length && this.bursts[0].t > 0.8) this.bursts = this.bursts.filter((b) => b.t <= 0.8);
    if (this.status !== "playing") return;
    if (this.dying > 0) {
      this.dying -= h;
      if (this.dying <= 0) this.respawn();
      return;
    }

    const dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    if (dir !== 0) this.vx += dir * ACCEL * h;
    else {
      const f = FRICTION * h * (this.grounded ? 1 : 0.25);
      this.vx = Math.abs(this.vx) <= f ? 0 : this.vx - Math.sign(this.vx) * f;
    }
    this.vx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, this.vx));
    if (this.input.jump && this.grounded) {
      this.vy = -JUMP;
      this.grounded = false;
    }
    this.vy = Math.min(this.vy + GRAVITY * h, 22);
    this.x += this.vx * h;
    this.y += this.vy * h;
    this.angle += (this.vx * h) / RADIUS;
    this.collide();
    this.pickups();

    if (this.x > this.bestX) {
      const before = Math.floor(this.bestX);
      this.bestX = this.x;
      const gained = Math.floor(this.bestX) - before;
      if (gained > 0) {
        this.score += gained * DISTANCE_POINTS;
        if (this.stage !== this.lastStage) {
          this.lastStage = this.stage;
          this.bursts.push({ x: this.x, y: this.y, t: 0, color: "#ffffff" });
        }
        this.onChange();
      }
      this.ensureAhead();
    }
  }

  private collide() {
    this.grounded = false;
    for (let pass = 0; pass < 2; pass++)
      for (let ty = Math.floor(this.y - RADIUS); ty <= Math.floor(this.y + RADIUS); ty++)
        for (let tx = Math.floor(this.x - RADIUS); tx <= Math.floor(this.x + RADIUS); tx++) {
          if (!this.solid(tx, ty)) continue;
          const px = Math.max(tx, Math.min(this.x, tx + 1));
          const py = Math.max(ty, Math.min(this.y, ty + 1));
          let dx = this.x - px;
          let dy = this.y - py;
          const d2 = dx * dx + dy * dy;
          if (d2 >= RADIUS * RADIUS) continue;
          let d = Math.sqrt(d2);
          if (d < 1e-6) {
            dx = 0;
            dy = -1;
            d = 0;
          } else {
            dx /= d;
            dy /= d;
          }
          const pen = RADIUS - d;
          this.x += dx * pen;
          this.y += dy * pen;
          const vn = this.vx * dx + this.vy * dy;
          if (vn < 0) {
            const e = -vn > BOUNCE_MIN ? RESTITUTION : 0;
            this.vx -= (1 + e) * vn * dx;
            this.vy -= (1 + e) * vn * dy;
            if (-vn > BOUNCE_MIN) {
              this.squash = Math.min(1, -vn / 14);
              this.shake = Math.max(this.shake, Math.min(0.25, -vn / 60));
            }
          }
          if (dy < -0.6) this.grounded = true;
        }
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
          this.score += RING_POINTS;
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#ffcc12" });
          this.onChange();
        } else if (c === "+" && dist < 0.8) {
          this.grid[ty][tx] = ".";
          this.lives++;
          this.score += LIFE_POINTS;
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#b3271b" });
          this.onChange();
        } else if (c === "C" && dist < 0.9) {
          this.grid[ty][tx] = "c";
          this.spawnX = cx;
          this.spawnY = ty + 1 - RADIUS;
          this.score += CHECKPOINT_POINTS;
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#12402f" });
          this.onChange();
        } else if (c === "^") {
          const nx = Math.max(tx + 0.12, Math.min(this.x, tx + 0.88));
          const ny = Math.max(ty + 0.45, Math.min(this.y, ty + 1));
          if (Math.hypot(this.x - nx, this.y - ny) < RADIUS * 0.9) return this.die();
        }
      }
  }

  private die() {
    this.lives--;
    this.bursts.push({ x: this.x, y: this.y, t: 0, color: "#b3271b" });
    this.shake = 0.35;
    if (this.lives <= 0) {
      this.lives = 0;
      this.status = "gameOver";
    } else this.dying = 0.9;
    this.onChange();
  }
}
