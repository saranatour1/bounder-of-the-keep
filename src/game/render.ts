import { FLIER_RADIUS, HOOP_HALF, RADIUS, type Flier, type Game } from "./engine";

/** Red brick, blue sky, yellow hoops; steel and deep green from the design brief. */
export const C = {
  ink: "#1b1e1a",
  skyHi: "#c4e3f8",
  sky: "#9ccbef",
  skyLo: "#82b9e6",
  wallHi: "#ece8e0",
  wall: "#dfdad0",
  wallLo: "#cdc7ba",
  slot: "#cbc5b8",
  green: "#12402f",
  shadow: "#3d362a",
  red: "#c0321f",
  redHi: "#ef6a4f",
  redLo: "#6e1409",
  hoopHi: "#fff27a",
  hoop: "#ffcc12",
  hoopLo: "#e09a00",
  hoopEdge: "#5a3500",
  brick: "#ff3d12",
  brickLo: "#c42a0a",
  mortar: "#7a1a08",
};

const SEG = 32;
type Segment = { canvas: HTMLCanvasElement; tile: number; version: number };

export class Renderer {
  /** Pre-drawn stone and spikes, 32 columns per canvas. Generated columns never change. */
  private segments = new Map<number, Segment>();
  camX = 0;
  camY = 0;

  constructor(readonly calm: () => boolean) {}

  private steel(ctx: CanvasRenderingContext2D, y0: number, y1: number) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, "#a9acb0");
    g.addColorStop(0.3, "#6d7074");
    g.addColorStop(0.66, "#2b2d30");
    g.addColorStop(1, "#5d6064");
    return g;
  }

  /**
   * Bricks for one tile: two courses a tile, each brick a tile wide, every other course
   * shifted half a brick. Positions come from the world grid, so the pattern runs on
   * unbroken across tiles and segments.
   */
  private masonry(ctx: CanvasRenderingContext2D, x: number, y: number, tx: number, ty: number, tile: number) {
    ctx.fillStyle = C.mortar;
    ctx.fillRect(x, y, tile, tile);
    const h = tile / 2;
    const m = Math.max(1, tile * 0.035);
    for (let k = 0; k < 2; k++) {
      const course = ty * 2 + k;
      const shift = course % 2 ? h : 0;
      for (let j = -1; j <= 1; j++) {
        const bx = x + j * tile - shift;
        if (bx + tile < x || bx > x + tile) continue;
        const by = y + k * h;
        // A steady per-brick tint, so the wall isn't flat.
        const seed = hash((tx + j) * 31 + course * 17 + (shift ? 7 : 0));
        const g = ctx.createLinearGradient(bx, by, bx, by + h);
        g.addColorStop(0, seed > 0.66 ? "#ff6a3a" : seed > 0.33 ? "#ff5a2a" : "#f9512a");
        g.addColorStop(1, seed > 0.5 ? C.brickLo : "#b9270a");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(bx + m, by + m, tile - m * 2, h - m * 2, tile * 0.05);
        ctx.fill();
        ctx.strokeStyle = "#ff9a6e99";
        ctx.lineWidth = Math.max(1, tile * 0.02);
        ctx.beginPath();
        ctx.moveTo(bx + m * 2, by + m * 1.6);
        ctx.lineTo(bx + tile - m * 2, by + m * 1.6);
        ctx.stroke();
      }
    }
  }

  /** A dark rim only where a wall meets open air, with a lit lip along the top. */
  private edges(ctx: CanvasRenderingContext2D, game: Game, x: number, y: number, tx: number, ty: number, tile: number) {
    const open = (cx: number, cy: number) => {
      if (cx < 0 || cy < 0 || cx >= game.w || cy >= game.h) return false;
      const c = game.grid[cy][cx];
      return c !== "#" && c !== "/" && c !== "\\";
    };
    const w = Math.max(1.5, tile * 0.05);
    ctx.fillStyle = C.mortar;
    if (open(tx, ty - 1)) {
      ctx.fillRect(x, y, tile, w);
      ctx.fillStyle = "#ffb08a";
      ctx.fillRect(x, y + w, tile, Math.max(1, tile * 0.025));
      ctx.fillStyle = C.mortar;
    }
    if (open(tx, ty + 1)) ctx.fillRect(x, y + tile - w, tile, w);
    if (open(tx - 1, ty)) ctx.fillRect(x, y, w, tile);
    if (open(tx + 1, ty)) ctx.fillRect(x + tile - w, y, w, tile);
  }

  private segment(game: Game, index: number, tile: number) {
    const hit = this.segments.get(index);
    if (hit && hit.tile === tile && hit.version === game.tilesVersion) return hit.canvas;
    const canvas = hit?.canvas ?? document.createElement("canvas");
    // One spare column each side so cast shadows cross segment edges.
    const first = index * SEG - 1;
    canvas.width = Math.ceil((SEG + 2) * tile);
    canvas.height = Math.ceil(game.h * tile);
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const r = tile * 0.14;
    const inset = tile * 0.04;
    const cols: number[] = [];
    for (let tx = Math.max(0, first); tx < Math.min(game.w, first + SEG + 2); tx++) cols.push(tx);

    ctx.save();
    ctx.shadowColor = `${C.shadow}61`;
    ctx.shadowBlur = tile * 0.25;
    ctx.shadowOffsetX = tile * 0.12;
    ctx.shadowOffsetY = tile * 0.2;
    ctx.fillStyle = C.mortar;
    for (let ty = 0; ty < game.h; ty++)
      for (const tx of cols)
        if (game.grid[ty][tx] === "#") ctx.fillRect((tx - first) * tile, ty * tile, tile, tile);
    ctx.restore();

    for (let ty = 0; ty < game.h; ty++)
      for (const tx of cols) {
        const c = game.grid[ty][tx];
        const x = (tx - first) * tile;
        const y = ty * tile;
        if (c === "#") {
          // Solid masonry: neighbouring bricks join into one wall with staggered courses.
          ctx.save();
          ctx.beginPath();
          ctx.rect(x, y, tile, tile);
          ctx.clip();
          this.masonry(ctx, x, y, tx, ty, tile);
          ctx.restore();
          this.edges(ctx, game, x, y, tx, ty, tile);
        } else if (c === "/" || c === "\\") {
          // A ramp: brick below the diagonal, with a light edge along the slope.
          const up = c === "/";
          const tri = (k: number) => {
            ctx.beginPath();
            if (up) {
              ctx.moveTo(x + k * 0.4, y + tile - k * 0.2);
              ctx.lineTo(x + tile - k * 0.2, y + k * 0.4 + k * 0.6);
              ctx.lineTo(x + tile - k * 0.2, y + tile - k * 0.2);
            } else {
              ctx.moveTo(x + k * 0.2, y + k);
              ctx.lineTo(x + tile - k * 0.4, y + tile - k * 0.2);
              ctx.lineTo(x + k * 0.2, y + tile - k * 0.2);
            }
            ctx.closePath();
          };
          ctx.save();
          tri(0);
          ctx.clip();
          this.masonry(ctx, x, y, tx, ty, tile);
          ctx.restore();
          ctx.strokeStyle = C.mortar;
          ctx.lineWidth = Math.max(1.5, tile * 0.05);
          tri(0);
          ctx.stroke();
          ctx.strokeStyle = "#ff9a6e";
          ctx.lineWidth = Math.max(1, tile * 0.03);
          ctx.beginPath();
          if (up) {
            ctx.moveTo(x + inset * 3, y + tile - inset * 2);
            ctx.lineTo(x + tile - inset * 2, y + inset * 3);
          } else {
            ctx.moveTo(x + inset * 2, y + inset * 3);
            ctx.lineTo(x + tile - inset * 3, y + tile - inset * 2);
          }
          ctx.stroke();
        } else if (c === "^") {
          ctx.fillStyle = this.steel(ctx, y + tile * 0.35, y + tile);
          ctx.beginPath();
          const n = 3;
          for (let i = 0; i < n; i++) {
            const sx = x + (i * tile) / n;
            ctx.moveTo(sx + tile * 0.02, y + tile);
            ctx.lineTo(sx + tile / n / 2, y + tile * 0.38);
            ctx.lineTo(sx + tile / n - tile * 0.02, y + tile);
          }
          ctx.fill();
        }
      }
    this.segments.set(index, { canvas, tile, version: game.tilesVersion });
    return canvas;
  }

  /** Sky colours per twist: [top-left glow, middle, far corner]. */
  private static SKIES: Record<string, [number, number, number][]> = {
    day: [[196, 227, 248], [156, 203, 239], [130, 185, 230]],
    night: [[40, 56, 104], [20, 30, 66], [9, 14, 36]],
    moon: [[150, 136, 214], [96, 84, 170], [52, 44, 110]],
    gale: [[184, 196, 208], [140, 158, 176], [104, 122, 142]],
    rush: [[255, 226, 178], [255, 184, 140], [240, 128, 104]],
    swarm: [[214, 232, 200], [168, 206, 170], [128, 176, 150]],
    flight: [[255, 238, 210], [206, 222, 246], [160, 190, 234]],
  };
  private sky: [number, number, number][] = Renderer.SKIES.day.map((c) => [...c] as [number, number, number]);
  private trail: { x: number; y: number }[] = [];
  private lastDraw = 0;
  /** Eased values, so changes of state fade in and out rather than switch. */
  private stretchView = 0;
  private nightK = 0;
  /** How far the wings are out: 0 folded away, 1 spread for flight. */
  private wingK = 0;
  /** The drawn radius eases between small and big so the ball swells instead of popping. */
  private rDraw = RADIUS;

  draw(ctx: CanvasRenderingContext2D, game: Game, width: number, height: number, dpr: number) {
    const calm = this.calm();
    const tile = Math.round(Math.min(height / 9, width / 12) * dpr) / dpr;
    const viewW = width / tile;
    const viewH = height / tile;
    const twist = game.twist;
    // Frame time, for easing that feels the same at 60 Hz and 144 Hz.
    const now = performance.now();
    const dt = this.lastDraw ? Math.min(0.1, (now - this.lastDraw) / 1000) : 1 / 60;
    this.lastDraw = now;
    const towards = (rate: number) => (calm ? 1 : 1 - Math.exp(-rate * dt));
    // Draw the ball between its last two physics steps, so motion is even at any refresh rate.
    const a = game.alpha;
    const bx = game.prevX + (game.x - game.prevX) * a;
    const by = game.prevY + (game.y - game.prevY) * a;
    const ang = game.prevAngle + (game.angle - game.prevAngle) * a;

    // Camera leads the ball in the direction it rolls, and keeps the floor at the bottom edge.
    const lead = calm ? 0 : Math.max(-2, Math.min(3, game.vx * 0.45));
    const tx = Math.max(0, bx - viewW * 0.38 + lead);
    const ty = Math.max(0, game.h - viewH);
    const ease = towards(6);
    this.camX += (tx - this.camX) * ease;
    this.camY += (ty - this.camY) * ease;
    if (game.h < viewH) this.camY = (game.h - viewH) / 2;

    // Sky eases toward the twist's colours.
    const target = Renderer.SKIES[twist ?? "day"];
    const k = towards(1.8);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) this.sky[i][j] += (target[i][j] - this.sky[i][j]) * k;
    const rgb = (c: number[]) => `rgb(${c.map((v) => Math.round(v)).join(",")})`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = ctx.createRadialGradient(width * 0.26, height * 0.08, 0, width * 0.26, height * 0.08, Math.hypot(width, height) * 0.9);
    bg.addColorStop(0, rgb(this.sky[0]));
    bg.addColorStop(0.46, rgb(this.sky[1]));
    bg.addColorStop(1, rgb(this.sky[2]));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    const dark = (this.sky[1][0] + this.sky[1][1] + this.sky[1][2]) / 765 < 0.45;
    this.backdrop(ctx, game, tile, width, height, calm, dark);

    ctx.save();
    let sx = 0;
    let sy = 0;
    if (!calm && game.shake > 0) {
      // Smooth noise rather than a fresh random jump every frame.
      const t = game.time;
      const amp = game.shake * game.shake * 4 * tile * 0.15;
      sx = (Math.sin(t * 53) + Math.sin(t * 31.7) * 0.6) * amp;
      sy = (Math.sin(t * 47.3 + 1.7) + Math.sin(t * 29.1) * 0.6) * amp;
    }
    ctx.translate(Math.round((-this.camX * tile + sx) * dpr) / dpr, Math.round((-this.camY * tile + sy) * dpr) / dpr);

    const s0 = Math.floor(this.camX / SEG);
    const s1 = Math.floor((this.camX + viewW) / SEG);
    for (let i = s0; i <= s1; i++) {
      const seg = this.segment(game, i, tile * dpr);
      ctx.drawImage(seg, (i * SEG - 1) * tile, 0, (SEG + 2) * tile, game.h * tile);
    }
    for (const key of this.segments.keys()) if (key < s0 - 1) this.segments.delete(key);

    const x0 = Math.max(0, Math.floor(this.camX) - 1);
    const x1 = Math.min(game.w - 1, Math.ceil(this.camX + viewW) + 1);
    const hoops: [number, number][] = [];
    for (let ty2 = 0; ty2 < game.h; ty2++)
      for (let tx2 = x0; tx2 <= x1; tx2++) {
        const c = game.grid[ty2][tx2];
        if (c === "o") hoops.push([tx2, ty2]);
        else if (c === "+") this.ball(ctx, (tx2 + 0.5) * tile, (ty2 + 0.55) * tile, tile * 0.24, game.time * 1.3, 0, 0);
        else if (c === "C" || c === "c") this.flag(ctx, tx2, ty2, tile, c === "c", game.time, calm);
        else if (c === "u") this.updraft(ctx, tx2, ty2, tile, game.time, calm);
        else if (c === "B") this.bellows(ctx, tx2, ty2, tile, game.time, calm);
        else if (c === "p") this.pin(ctx, tx2, ty2, tile);
        else if (c === "G") this.gate(ctx, tx2, ty2, tile, game.time, calm);
      }

    // Hoops are drawn in two halves around the ball, so it rolls through them.
    for (const [hx, hy] of hoops) this.hoop(ctx, hx, hy, tile, "back");
    for (const f of game.fliers)
      if (f.alive && f.x > this.camX - 2 && f.x < this.camX + viewW + 2) this.flier(ctx, f, tile, game.time, calm);

    for (const b of game.bursts) {
      const kk = b.t / 0.8;
      const grow = easeOutCubic(kk);
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = (1 - kk) * (1 - kk) * easeOutCubic(Math.min(1, kk / 0.08));
      ctx.lineWidth = tile * 0.07 * (1 - grow * 0.8);
      ctx.beginPath();
      ctx.arc(b.x * tile, b.y * tile, tile * (0.3 + grow * (calm ? 0.3 : 1.1)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    this.rDraw += (game.r - this.rDraw) * towards(12);
    const R = this.rDraw;
    if (game.dying <= 0) {
      // Soft contact shadow on whatever is below the ball, smaller the higher it flies.
      let fy = Math.floor(by);
      while (fy < game.h && !game.solid(Math.floor(bx), fy) && !"/\\".includes(game.grid[fy]?.[Math.floor(bx)] ?? "")) fy++;
      const gap = Math.max(0, fy - (by + R));
      const shadowK = Math.max(0, 1 - gap / 4);
      if (shadowK > 0) {
        ctx.fillStyle = `rgba(60, 20, 8, ${0.28 * shadowK})`;
        ctx.beginPath();
        ctx.ellipse(bx * tile, fy * tile, R * tile * (0.5 + 0.5 * shadowK), R * tile * 0.18, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Faint trail when moving fast.
      const speed = Math.hypot(game.vx, game.vy);
      if (!calm && speed > 4) this.trail.push({ x: bx, y: by });
      else this.trail.shift();
      if (this.trail.length > 7) this.trail.shift();
      this.trail.forEach((t, i) => {
        ctx.globalAlpha = ((i + 1) / this.trail.length) * 0.18;
        ctx.fillStyle = C.red;
        ctx.beginPath();
        ctx.arc(t.x * tile, t.y * tile, R * tile * (0.5 + (0.5 * (i + 1)) / this.trail.length), 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      // Squash on landing, stretch along the fall when airborne.
      const target = calm || game.grounded ? 0 : Math.min(0.22, Math.abs(game.vy) / 60);
      this.stretchView += (target - this.stretchView) * towards(22);
      // Wings sprout for flight, beat on each flap, and fold away on landing.
      this.wingK += ((game.twist === "flight" ? 1 : 0) - this.wingK) * towards(7);
      const wk = this.wingK < 0.01 ? 0 : easeOutBack(Math.min(1, this.wingK));
      let stroke = 0;
      if (!calm) {
        const p = game.flapT;
        const down = p < 0.07 ? easeOutCubic(p / 0.07) : Math.max(0, 1 - easeInOut(Math.min(1, (p - 0.07) / 0.3)));
        stroke = 0.15 - down * 1.15 + Math.sin(game.time * 7) * 0.08 * (1 - down);
      }
      const r = this.rDraw * tile;
      if (wk > 0) this.wing(ctx, bx * tile + r * 0.12, by * tile, r, wk, stroke + 0.3, false);
      if (game.shield > 0) ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(game.time * 18));
      this.ball(ctx, bx * tile, by * tile, r, ang, calm ? 0 : game.squash, this.stretchView);
      ctx.globalAlpha = 1;
      if (wk > 0) this.wing(ctx, bx * tile - r * 0.05, by * tile + r * 0.05, r, wk, stroke, true);
    } else this.trail = [];
    for (const [hx, hy] of hoops) this.hoop(ctx, hx, hy, tile, "front");

    for (const q of game.particles) {
      const left = Math.max(0, 1 - q.t / q.life);
      ctx.globalAlpha = left * left * (3 - 2 * left);
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.arc(q.x * tile, q.y * tile, q.size * tile * (0.5 + left * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Night: darkness everywhere but a pool of light round the ball, and the hoops glow.
    this.nightK += ((twist === "night" || (dark && !twist) ? 1 : 0) - this.nightK) * towards(1.5);
    if (this.nightK > 0.01) {
      ctx.globalAlpha = this.nightK;
      const lx = bx * tile;
      const ly = by * tile;
      const g = ctx.createRadialGradient(lx, ly, tile * 1.6, lx, ly, tile * 6);
      g.addColorStop(0, "rgba(6, 10, 28, 0)");
      g.addColorStop(1, "rgba(6, 10, 28, 0.78)");
      ctx.fillStyle = g;
      ctx.fillRect(this.camX * tile - tile, this.camY * tile - tile, width + tile * 2, height + tile * 2);
      for (const [hx, hy] of hoops) {
        const hg = ctx.createRadialGradient((hx + 0.5) * tile, (hy + 0.5) * tile, 0, (hx + 0.5) * tile, (hy + 0.5) * tile, tile * 1.2);
        hg.addColorStop(0, "rgba(255, 214, 80, 0.55)");
        hg.addColorStop(1, "rgba(255, 214, 80, 0)");
        ctx.globalAlpha = this.nightK * (calm ? 1 : 0.85 + 0.15 * Math.sin(game.time * 2.2 + hx));
        ctx.fillStyle = hg;
        ctx.fillRect((hx - 1) * tile, (hy - 1) * tile, tile * 3, tile * 3);
      }
      ctx.globalAlpha = 1;
    }

    // Score pop-ups float up and fade.
    ctx.textAlign = "center";
    for (const q of game.popups) {
      const kk = q.t / 1.1;
      // Pop in with a little overshoot, drift up and slow down, then fade out.
      const pop = calm ? 1 : easeOutBack(Math.min(1, kk / 0.18));
      const fade = kk < 0.6 ? 1 : 1 - easeInOut((kk - 0.6) / 0.4);
      ctx.globalAlpha = Math.min(1, kk / 0.06) * fade;
      const py = (q.y - (calm ? 0 : easeOutCubic(kk) * 0.9)) * tile;
      ctx.save();
      ctx.translate(q.x * tile, py);
      ctx.scale(pop, pop);
      ctx.font = `italic ${Math.round(tile * 0.42)}px Newsreader, Georgia, serif`;
      ctx.lineWidth = tile * 0.08;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#5a1205";
      ctx.strokeText(q.text, 0, 0);
      ctx.fillStyle = "#fff7e0";
      ctx.fillText(q.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Weather and speed, in screen space.
    if (!calm && twist === "gale") {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 60; i++) {
        const rx = (((i * 97.3 + game.time * 900) % (width + 200)) + width + 200) % (width + 200) - 100;
        const ry = (((i * 53.7 + game.time * 600) % height) + height) % height;
        ctx.moveTo(width - rx, ry);
        ctx.lineTo(width - rx + 14, ry - 9);
      }
      ctx.stroke();
    }
    if (!calm && twist === "rush" && Math.abs(game.vx) > 6) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const ly = ((i * 71.3) % (height * 0.8)) + height * 0.05;
        const lx = (((i * 133.7 - game.time * 1400) % width) + width) % width;
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + 60 + (i % 3) * 30, ly);
      }
      ctx.stroke();
    }
    if (!calm && game.flash) {
      // A quick fade in, then a long soft fade out, instead of a hard white frame.
      const ft = game.flash.t / game.flash.dur;
      ctx.globalAlpha = 0.3 * easeOutCubic(Math.min(1, ft / 0.15)) * (1 - easeInOut(ft));
      ctx.fillStyle = game.flash.color;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  /** Parallax: stars or a moon, slow clouds, and a pale far rampart with towers. */
  private backdrop(ctx: CanvasRenderingContext2D, game: Game, tile: number, width: number, height: number, calm: boolean, dark: boolean) {
    const hash = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const cam = calm ? 0 : this.camX;
    if (dark) {
      ctx.fillStyle = "rgba(255, 255, 240, 0.8)";
      for (let i = 0; i < 70; i++) {
        const x = ((hash(i) * width * 1.5 - cam * tile * 0.03) % width + width) % width;
        const y = hash(i + 99) * height * 0.6;
        const tw = calm ? 1 : 0.6 + 0.4 * Math.sin(game.time * 3 + i);
        ctx.globalAlpha = tw;
        ctx.fillRect(x, y, 1.6, 1.6);
      }
      ctx.globalAlpha = 1;
    }
    if (game.twist === "moon") {
      const mx = width * 0.78;
      const my = height * 0.22;
      const mg = ctx.createRadialGradient(mx - 10, my - 10, 4, mx, my, tile * 1.4);
      mg.addColorStop(0, "#fffbe8");
      mg.addColorStop(1, "#d8cfa8");
      ctx.fillStyle = "rgba(255, 250, 220, 0.25)";
      ctx.beginPath();
      ctx.arc(mx, my, tile * 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, tile * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    // Clouds at 15% of camera speed.
    const cf = 0.15;
    const slot = 7;
    const first = Math.floor((cam * cf) / slot) - 1;
    ctx.fillStyle = dark ? "rgba(200, 210, 255, 0.12)" : "rgba(255, 255, 255, 0.75)";
    for (let i = first; i < first + Math.ceil(width / tile / slot) + 3; i++) {
      const cx = (i * slot + hash(i) * 4 - cam * cf) * tile;
      const cy = (0.8 + hash(i + 7) * 2.6) * tile;
      const r = tile * (0.45 + hash(i + 3) * 0.35);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.9, cy - r * 0.35, r * 0.85, 0, Math.PI * 2);
      ctx.arc(cx + r * 1.8, cy, r * 0.75, 0, Math.PI * 2);
      ctx.rect(cx, cy, r * 1.8, r * 0.7);
      ctx.fill();
    }
    // A far rampart at 40% of camera speed, with crenellations and towers.
    const rf = 0.4;
    const base = height - tile * 1.1;
    const top = base - tile * 1.9;
    ctx.fillStyle = dark ? "rgba(140, 150, 210, 0.16)" : "rgba(60, 90, 140, 0.16)";
    const off = (cam * rf * tile) % (tile * 0.8);
    ctx.fillRect(0, top + tile * 0.3, width, base - top);
    for (let x = -off - tile; x < width + tile; x += tile * 0.8) ctx.fillRect(x, top, tile * 0.4, tile * 0.3);
    const towerSlot = 11;
    const tf = Math.floor((cam * rf) / towerSlot) - 1;
    for (let i = tf; i < tf + Math.ceil(width / tile / towerSlot) + 3; i++) {
      const tx = (i * towerSlot + hash(i + 50) * 5 - cam * rf) * tile;
      const th = tile * (1 + hash(i + 80) * 1.2);
      ctx.fillRect(tx, top - th, tile * 1.1, th + tile * 0.3);
      for (let j = 0; j < 3; j++) ctx.fillRect(tx + j * tile * 0.4, top - th - tile * 0.25, tile * 0.25, tile * 0.25);
    }
  }

  /** A plum thistle-bug: spiky round body, one eye, flapping wings. */
  /** The level's end: a plaster archway two tiles tall with a raised grille and a green pennant. */
  private gate(ctx: CanvasRenderingContext2D, tx: number, ty: number, tile: number, time: number, calm: boolean) {
    const x = tx * tile;
    const base = (ty + 1) * tile;
    const w = tile * 1.3;
    const left = x + tile / 2 - w / 2;
    const top = base - tile * 2.2;
    ctx.save();
    ctx.fillStyle = "#3d362a55";
    ctx.fillRect(left + tile * 0.1, top + tile * 0.12, w, base - top);
    // Posts and arch.
    ctx.fillStyle = "#e7e2d8";
    ctx.strokeStyle = "#3d362a";
    ctx.lineWidth = Math.max(1.5, tile * 0.04);
    ctx.beginPath();
    ctx.moveTo(left, base);
    ctx.lineTo(left, top + w / 2);
    ctx.arc(left + w / 2, top + w / 2, w / 2, Math.PI, 0);
    ctx.lineTo(left + w, base);
    ctx.lineTo(left + w - tile * 0.22, base);
    ctx.lineTo(left + w - tile * 0.22, top + w / 2);
    ctx.arc(left + w / 2, top + w / 2, w / 2 - tile * 0.22, 0, Math.PI, true);
    ctx.lineTo(left + tile * 0.22, base);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // A raised grille, just its teeth showing under the arch.
    ctx.strokeStyle = "#12402f";
    ctx.lineWidth = Math.max(1, tile * 0.035);
    ctx.beginPath();
    for (let i = 1; i <= 3; i++) {
      const gx = left + tile * 0.22 + ((w - tile * 0.44) * i) / 4;
      ctx.moveTo(gx, top + w * 0.25);
      ctx.lineTo(gx, top + w * 0.62);
    }
    ctx.moveTo(left + tile * 0.24, top + w * 0.45);
    ctx.lineTo(left + w - tile * 0.24, top + w * 0.45);
    ctx.stroke();
    // Pennant on top.
    const wave = calm ? 0 : Math.sin(time * 4) * tile * 0.05;
    ctx.strokeStyle = "#3d362a";
    ctx.beginPath();
    ctx.moveTo(left + w / 2, top);
    ctx.lineTo(left + w / 2, top - tile * 0.55);
    ctx.stroke();
    ctx.fillStyle = "#12402f";
    ctx.beginPath();
    ctx.moveTo(left + w / 2, top - tile * 0.55);
    ctx.lineTo(left + w / 2 + tile * 0.45, top - tile * 0.45 + wave);
    ctx.lineTo(left + w / 2, top - tile * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /** An updraft well: a pale column of air with wisps rising through it. */
  private updraft(ctx: CanvasRenderingContext2D, tx: number, ty: number, tile: number, time: number, calm: boolean) {
    const x = tx * tile;
    const y = ty * tile;
    const g = ctx.createLinearGradient(x, 0, x + tile, 0);
    g.addColorStop(0, "rgba(255, 255, 255, 0)");
    g.addColorStop(0.5, "rgba(255, 255, 255, 0.22)");
    g.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, tile, tile);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
    ctx.lineWidth = Math.max(1, tile * 0.03);
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i < 2; i++) {
      const phase = hash(tx * 13 + ty * 7 + i * 3);
      const k = calm ? phase : (phase + time * 0.9) % 1;
      const wy = y + tile * (1 - k);
      const wx = x + tile * (0.25 + 0.5 * hash(tx + i * 5)) + (calm ? 0 : Math.sin(time * 3 + phase * 6) * tile * 0.06);
      ctx.moveTo(wx, wy + tile * 0.22);
      ctx.quadraticCurveTo(wx + tile * 0.08, wy + tile * 0.1, wx, wy);
    }
    ctx.stroke();
  }

  /** Bellows: a pleated leather bag with wooden boards and a brass nozzle. Touch it to puff up. */
  private bellows(ctx: CanvasRenderingContext2D, tx: number, ty: number, tile: number, time: number, calm: boolean) {
    const breathe = calm ? 0 : Math.sin(time * 3) * 0.06;
    const cx = (tx + 0.5) * tile;
    const base = (ty + 1) * tile;
    const w = tile * 0.62;
    const hgt = tile * (0.5 + breathe);
    ctx.save();
    ctx.translate(cx, base - tile * 0.08);
    // Leather body.
    ctx.fillStyle = "#8a5a34";
    ctx.strokeStyle = "#3d2414";
    ctx.lineWidth = Math.max(1, tile * 0.035);
    ctx.beginPath();
    ctx.moveTo(-w / 2, 0);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(w * 0.32, -hgt);
    ctx.lineTo(-w * 0.32, -hgt);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Pleats.
    ctx.strokeStyle = "#5b3a20";
    ctx.beginPath();
    for (let i = 1; i <= 2; i++) {
      const py = (-hgt * i) / 3;
      const half = w / 2 - ((w / 2 - w * 0.32) * i) / 3;
      ctx.moveTo(-half, py);
      ctx.lineTo(half, py);
    }
    ctx.stroke();
    // Boards top and bottom.
    ctx.fillStyle = "#c79a5b";
    ctx.fillRect(-w * 0.55, -tile * 0.02, w * 1.1, tile * 0.08);
    ctx.fillRect(-w * 0.38, -hgt - tile * 0.07, w * 0.76, tile * 0.08);
    // Brass nozzle pointing up, and a puff of air.
    ctx.fillStyle = "#e0b43a";
    ctx.fillRect(-tile * 0.04, -hgt - tile * 0.22, tile * 0.08, tile * 0.16);
    ctx.restore();
  }

  /** A pin: a steel needle with a red bead, point up. Roll onto it to let the air out. */
  private pin(ctx: CanvasRenderingContext2D, tx: number, ty: number, tile: number) {
    const cx = (tx + 0.5) * tile;
    const base = (ty + 1) * tile;
    ctx.save();
    ctx.fillStyle = "#c79a5b";
    ctx.fillRect(cx - tile * 0.2, base - tile * 0.1, tile * 0.4, tile * 0.1);
    ctx.fillStyle = this.steel(ctx, base - tile * 0.75, base);
    ctx.beginPath();
    ctx.moveTo(cx - tile * 0.035, base - tile * 0.1);
    ctx.lineTo(cx, base - tile * 0.78);
    ctx.lineTo(cx + tile * 0.035, base - tile * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#12402f";
    ctx.beginPath();
    ctx.arc(cx, base - tile * 0.28, tile * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private flier(ctx: CanvasRenderingContext2D, f: Flier, tile: number, time: number, calm: boolean) {
    const x = f.x * tile;
    const y = f.y * tile;
    const r = FLIER_RADIUS * tile;
    const flap = calm ? 0.5 : (Math.sin(time * 18 + f.phase) + 1) / 2;
    ctx.save();
    ctx.fillStyle = "#e9e4f2";
    ctx.strokeStyle = "#2a1838";
    ctx.lineWidth = Math.max(1, tile * 0.03);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + side * r * 0.4, y - r * 0.2);
      ctx.quadraticCurveTo(x + side * r * 1.9, y - r * (0.6 + flap * 1.2), x + side * r * 1.6, y + r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.shadowColor = `${C.shadow}55`;
    ctx.shadowBlur = tile * 0.12;
    ctx.shadowOffsetX = tile * 0.06;
    ctx.shadowOffsetY = tile * 0.1;
    ctx.fillStyle = "#2a1838";
    ctx.beginPath();
    const spikes = 10;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2 + (calm ? 0 : time * 1.5);
      const rr = i % 2 === 0 ? r * 1.12 : r * 0.82;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = "transparent";
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r * 0.8);
    g.addColorStop(0, "#7a4f9a");
    g.addColorStop(1, "#3b2152");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x + r * 0.15, y - r * 0.1, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#111";
    ctx.beginPath();
    ctx.arc(x + r * 0.22, y - r * 0.08, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private hoop(ctx: CanvasRenderingContext2D, tx: number, ty: number, tile: number, half: "back" | "front") {
    const cx = (tx + 0.5) * tile;
    const cy = (ty + 0.5) * tile;
    const rx = tile * 0.2;
    const ry = tile * HOOP_HALF;
    // Back half is the right side of the ellipse, front half the left.
    const [a0, a1] = half === "back" ? [-Math.PI / 2, Math.PI / 2] : [Math.PI / 2, (Math.PI * 3) / 2];
    ctx.save();
    if (half === "back") {
      ctx.shadowColor = `${C.shadow}55`;
      ctx.shadowBlur = tile * 0.12;
      ctx.shadowOffsetX = tile * 0.06;
      ctx.shadowOffsetY = tile * 0.1;
    }
    ctx.lineCap = "round";
    ctx.strokeStyle = C.hoopEdge;
    ctx.lineWidth = tile * 0.17;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, a0, a1);
    ctx.stroke();
    ctx.shadowColor = "transparent";
    const g = ctx.createLinearGradient(cx - rx, cy, cx + rx, cy);
    g.addColorStop(0, C.hoopLo);
    g.addColorStop(0.35, C.hoopHi);
    g.addColorStop(0.6, C.hoop);
    g.addColorStop(1, C.hoopLo);
    ctx.strokeStyle = g;
    ctx.lineWidth = tile * 0.09;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, a0, a1);
    ctx.stroke();
    ctx.restore();
  }

  private flag(ctx: CanvasRenderingContext2D, tx: number, ty: number, tile: number, lit: boolean, time: number, calm: boolean) {
    const x = (tx + 0.35) * tile;
    const y0 = (ty + 1) * tile;
    ctx.fillStyle = this.steel(ctx, y0 - tile, y0);
    ctx.fillRect(x, y0 - tile * 0.95, tile * 0.05, tile * 0.95);
    const wave = calm ? 0 : Math.sin(time * 4) * tile * 0.04;
    ctx.fillStyle = lit ? C.green : "#cbc5b8";
    ctx.strokeStyle = lit ? C.green : C.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + tile * 0.05, y0 - tile * 0.92);
    ctx.quadraticCurveTo(x + tile * 0.3, y0 - tile * 0.86 + wave, x + tile * 0.48, y0 - tile * 0.78);
    ctx.lineTo(x + tile * 0.05, y0 - tile * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  /**
   * A wing: a parchment-cream blade with three rounded feather tips and an ink outline,
   * pivoting at the ball's shoulder and pointing back and up. The back wing is shaded.
   */
  private wing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k: number, angle: number, front: boolean) {
    const L = r * 2.2;
    ctx.save();
    ctx.translate(x, y - r * 0.2);
    ctx.rotate(angle);
    ctx.scale(k, k);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-L * 0.42, -L * 0.62, -L, -L * 0.46);
    ctx.quadraticCurveTo(-L * 0.94, -L * 0.2, -L * 0.76, -L * 0.22);
    ctx.quadraticCurveTo(-L * 0.7, -L * 0.02, -L * 0.5, -L * 0.06);
    ctx.quadraticCurveTo(-L * 0.4, L * 0.13, -L * 0.22, L * 0.06);
    ctx.quadraticCurveTo(-L * 0.08, L * 0.12, 0, 0);
    ctx.closePath();
    if (front) {
      const g = ctx.createLinearGradient(0, -L * 0.5, -L * 0.6, L * 0.1);
      g.addColorStop(0, "#fffaf0");
      g.addColorStop(1, "#e4dccb");
      ctx.fillStyle = g;
    } else ctx.fillStyle = "#c9c0ad";
    ctx.fill();
    ctx.lineJoin = "round";
    ctx.lineWidth = r * 0.08;
    ctx.strokeStyle = "#3d362a";
    ctx.stroke();
    // Two feather lines from the shoulder into the gaps between the tips.
    ctx.lineWidth = r * 0.045;
    ctx.strokeStyle = front ? "#3d362a99" : "#3d362a66";
    ctx.beginPath();
    ctx.moveTo(-L * 0.1, -L * 0.06);
    ctx.quadraticCurveTo(-L * 0.45, -L * 0.22, -L * 0.74, -L * 0.24);
    ctx.moveTo(-L * 0.08, L * 0.0);
    ctx.quadraticCurveTo(-L * 0.3, -L * 0.04, -L * 0.48, -L * 0.07);
    ctx.stroke();
    ctx.restore();
  }

  private ball(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, squash: number, stretch: number) {
    const sxk = (1 + squash * 0.18) * (1 - stretch * 0.5);
    const syk = (1 - squash * 0.18) * (1 + stretch);
    ctx.save();
    ctx.translate(x, y + r * (1 - syk));
    ctx.scale(sxk, syk);
    ctx.shadowColor = `${C.shadow}61`;
    ctx.shadowBlur = r * 0.5;
    ctx.shadowOffsetX = r * 0.28;
    ctx.shadowOffsetY = r * 0.45;
    const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r);
    g.addColorStop(0, C.redHi);
    g.addColorStop(0.45, C.red);
    g.addColorStop(1, C.redLo);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = C.redLo;
    ctx.lineWidth = Math.max(1.5, r * 0.09);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(x, y + r * (1 - syk));
    ctx.scale(sxk, syk);
    // A seam line shows the roll.
    ctx.rotate(angle);
    ctx.strokeStyle = "#00000033";
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.82, -0.6, 0.6);
    ctx.stroke();
    ctx.rotate(-angle);
    const hl = ctx.createRadialGradient(-r * 0.38, -r * 0.42, 0, -r * 0.38, -r * 0.42, r * 0.45);
    hl.addColorStop(0, "#ffffffcc");
    hl.addColorStop(1, "#ffffff00");
    ctx.fillStyle = hl;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3;
}

function easeInOut(t: number) {
  return t * t * (3 - 2 * t);
}

function easeOutBack(t: number) {
  const c = 1.6;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
