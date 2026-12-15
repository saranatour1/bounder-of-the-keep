import { LEVELS } from "./levels";

/** Physics constants, in tiles and seconds. */
const GRAVITY = 32;
const JUMP = 12.5;
const ACCEL = 24;
const MAX_SPEED = 6.5;
const FRICTION = 11;
const RESTITUTION = 0.5;
const BOUNCE_MIN = 4.5;
export const RADIUS = 0.42;

export const RING_POINTS = 500;
export const CHECKPOINT_POINTS = 250;
export const LIFE_POINTS = 1000;
export const LEVEL_POINTS = 2000;

export type Status = "ready" | "playing" | "levelDone" | "gameOver" | "won";
export type Input = { left: boolean; right: boolean; jump: boolean };
export type Hud = {
  lives: number;
  ringsLeft: number;
  score: number;
  level: number;
  levelName: string;
  status: Status;
};
export type Burst = { x: number; y: number; t: number; color: string };

export class Game {
  grid: string[][] = [];
  w = 0;
  h = 0;
  level = 0;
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
  score = 0;
  ringsLeft = 0;
  status: Status = "ready";
  dying = 0;
  time = 0;
  shake = 0;
  bursts: Burst[] = [];
  /** Bumped whenever a static tile changes, so the renderer rebuilds its cache. */
  tilesVersion = 0;

  constructor(
    readonly input: Input,
    readonly onChange: () => void,
  ) {
    this.load(0);
  }

  hud(): Hud {
    return {
      lives: this.lives,
      ringsLeft: this.ringsLeft,
      score: this.score,
      level: this.level + 1,
      levelName: LEVELS[this.level].name,
      status: this.status,
    };
  }

  load(index: number) {
    const map = LEVELS[index].map;
    const inner = map[0].length;
    const wall = "#".repeat(inner + 2);
    const rows = [wall, ...map.map((r) => `#${r}#`), wall];
    this.grid = rows.map((r) => r.split(""));
    this.h = this.grid.length;
    this.w = this.grid[0].length;
    this.level = index;
    this.ringsLeft = 0;
    for (let ty = 0; ty < this.h; ty++)
      for (let tx = 0; tx < this.w; tx++) {
        const c = this.grid[ty][tx];
        if (c === "o") this.ringsLeft++;
        if (c === "S") {
          this.spawnX = tx + 0.5;
          this.spawnY = ty + 1 - RADIUS;
          this.grid[ty][tx] = ".";
        }
      }
    this.bursts = [];
    this.tilesVersion++;
    this.respawn();
  }

  start() {
    if (this.status === "ready") this.status = "playing";
    this.onChange();
  }

  nextLevel() {
    if (this.level + 1 < LEVELS.length) {
      this.load(this.level + 1);
      this.status = "playing";
    } else this.status = "won";
    this.onChange();
  }

  restart() {
    this.lives = 3;
    this.score = 0;
    this.load(0);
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
    const c = this.grid[ty][tx];
    return c === "#" || (c === "E" && this.ringsLeft > 0);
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
        if (c === "o" && Math.abs(this.x - cx) < 0.45 && Math.abs(this.y - cy) < 0.75) {
          this.grid[ty][tx] = ".";
          this.ringsLeft--;
          this.score += RING_POINTS;
          this.bursts.push({ x: cx, y: cy, t: 0, color: "#b8913a" });
          if (this.ringsLeft === 0) this.tilesVersion++;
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
        } else if (c === "E" && this.ringsLeft === 0 && Math.abs(this.x - cx) < 0.9 && Math.abs(this.y - cy) < 1) {
          this.score += LEVEL_POINTS * (this.level + 1);
          this.status = this.level + 1 < LEVELS.length ? "levelDone" : "won";
          this.onChange();
          return;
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
