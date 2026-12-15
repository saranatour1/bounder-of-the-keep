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
          // Red brick with a dark mortar edge, lit from the top left.
          ctx.fillStyle = C.mortar;
          ctx.fillRect(x, y, tile, tile);
          const g = ctx.createLinearGradient(x, y, x + tile * 0.6, y + tile);
          g.addColorStop(0, "#ff5a2a");
          g.addColorStop(0.55, C.brick);
          g.addColorStop(1, C.brickLo);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.roundRect(x + inset, y + inset, tile - inset * 2, tile - inset * 2, r);
          ctx.fill();
          ctx.strokeStyle = "#ff9a6e";
          ctx.lineWidth = Math.max(1, tile * 0.025);
          ctx.beginPath();
          ctx.moveTo(x + inset + r, y + inset + 1);
          ctx.lineTo(x + tile - inset - r, y + inset + 1);
          ctx.stroke();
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
          ctx.fillStyle = C.mortar;
          tri(0);
          ctx.fill();
          const g = ctx.createLinearGradient(x, y, x + tile * 0.6, y + tile);
          g.addColorStop(0, "#ff5a2a");
          g.addColorStop(0.55, C.brick);
          g.addColorStop(1, C.brickLo);
          ctx.fillStyle = g;
          tri(inset * 2);
          ctx.fill();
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

  draw(ctx: CanvasRenderingContext2D, game: Game, width: number, height: number, dpr: number) {
    const calm = this.calm();
    const tile = Math.round(Math.min(height / 9, width / 12) * dpr) / dpr;
    const viewW = width / tile;
    const viewH = height / tile;

    // Camera leads the ball a little and stays inside the course.
    const tx = Math.max(0, game.x - viewW * 0.4);
    // Keep the floor at the bottom edge; only the ceiling row may be cropped.
    const ty = Math.max(0, game.h - viewH);
    const ease = calm ? 1 : 0.12;
    this.camX += (tx - this.camX) * ease;
    this.camY += (ty - this.camY) * ease;
    if (game.h < viewH) this.camY = (game.h - viewH) / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = ctx.createRadialGradient(width * 0.26, height * 0.08, 0, width * 0.26, height * 0.08, Math.hypot(width, height) * 0.9);
    bg.addColorStop(0, C.skyHi);
    bg.addColorStop(0.46, C.sky);
    bg.addColorStop(1, C.skyLo);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    let sx = 0;
    let sy = 0;
    if (!calm && game.shake > 0) {
      sx = (Math.random() - 0.5) * game.shake * tile * 0.3;
      sy = (Math.random() - 0.5) * game.shake * tile * 0.3;
    }
    ctx.translate(Math.round((-this.camX * tile + sx) * dpr) / dpr, Math.round((-this.camY * tile + sy) * dpr) / dpr);

    const s0 = Math.floor(this.camX / SEG);
    const s1 = Math.floor((this.camX + viewW) / SEG);
    for (let i = s0; i <= s1; i++) {
      const seg = this.segment(game, i, tile * dpr);
      ctx.drawImage(seg, (i * SEG - 1) * tile, 0, (SEG + 2) * tile, game.h * tile);
    }
    for (const k of this.segments.keys()) if (k < s0 - 1) this.segments.delete(k);

    const x0 = Math.max(0, Math.floor(this.camX) - 1);
    const x1 = Math.min(game.w - 1, Math.ceil(this.camX + viewW) + 1);
    const hoops: [number, number][] = [];
    for (let ty2 = 0; ty2 < game.h; ty2++)
      for (let tx2 = x0; tx2 <= x1; tx2++) {
        const c = game.grid[ty2][tx2];
        if (c === "o") hoops.push([tx2, ty2]);
        else if (c === "+") this.ball(ctx, (tx2 + 0.5) * tile, (ty2 + 0.55) * tile, tile * 0.24, game.time * 1.3, 0);
        else if (c === "C" || c === "c") this.flag(ctx, tx2, ty2, tile, c === "c", game.time, calm);
      }

    // Hoops are drawn in two halves around the ball, so it rolls through them.
    for (const [hx, hy] of hoops) this.hoop(ctx, hx, hy, tile, "back");
    for (const f of game.fliers)
      if (f.alive && f.x > this.camX - 2 && f.x < this.camX + viewW + 2) this.flier(ctx, f, tile, game.time, calm);

    for (const b of game.bursts) {
      const k = b.t / 0.8;
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = 1 - k;
      ctx.lineWidth = tile * 0.06 * (1 - k);
      ctx.beginPath();
      ctx.arc(b.x * tile, b.y * tile, tile * (0.3 + k * (calm ? 0.3 : 1.1)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (game.dying <= 0)
      this.ball(ctx, game.x * tile, game.y * tile, RADIUS * tile, game.angle, calm ? 0 : game.squash);
    for (const [hx, hy] of hoops) this.hoop(ctx, hx, hy, tile, "front");
    ctx.restore();
  }

  /** A plum thistle-bug: spiky round body, one eye, flapping wings. */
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

  private ball(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, squash: number) {
    const sxk = 1 + squash * 0.18;
    const syk = 1 - squash * 0.18;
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
