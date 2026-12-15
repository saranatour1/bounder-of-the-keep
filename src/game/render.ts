import { RADIUS, type Game } from "./engine";

/** Palette taken from the design brief: plaster wall, ink, steel and a deep green. */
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

type Cache = { canvas: HTMLCanvasElement; tile: number; version: number; level: number };

export class Renderer {
  private cache: Cache | null = null;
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

  /** Stone, spikes and gate frames rarely change: draw them once per level, size or gate state. */
  private buildCache(game: Game, tile: number) {
    const canvas = this.cache?.canvas ?? document.createElement("canvas");
    canvas.width = Math.ceil(game.w * tile);
    canvas.height = Math.ceil(game.h * tile);
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const r = tile * 0.14;
    const inset = tile * 0.04;

    // Soft cast shadows first, so neighbouring stones don't shade each other's faces.
    ctx.save();
    ctx.shadowColor = `${C.shadow}61`;
    ctx.shadowBlur = tile * 0.25;
    ctx.shadowOffsetX = tile * 0.12;
    ctx.shadowOffsetY = tile * 0.2;
    ctx.fillStyle = C.mortar;
    for (let ty = 0; ty < game.h; ty++)
      for (let tx = 0; tx < game.w; tx++)
        if (game.grid[ty][tx] === "#") {
          ctx.beginPath();
          ctx.roundRect(tx * tile + inset, ty * tile + inset, tile - inset * 2, tile - inset * 2, r);
          ctx.fill();
        }
    ctx.restore();

    for (let ty = 0; ty < game.h; ty++)
      for (let tx = 0; tx < game.w; tx++) {
        const c = game.grid[ty][tx];
        const x = tx * tile;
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
          ctx.strokeStyle = "#5a120540";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(x + inset + 0.5, y + inset + 0.5, tile - inset * 2 - 1, tile - inset * 2 - 1, r);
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
        } else if (c === "E") {
          const top = ty === 0 || game.grid[ty - 1][tx] !== "E";
          if (game.ringsLeft > 0) {
            ctx.fillStyle = "#cbc5b880";
            ctx.fillRect(x + tile * 0.1, y, tile * 0.8, tile);
            ctx.fillStyle = this.steel(ctx, y, y + tile);
            for (let i = 0; i < 4; i++) ctx.fillRect(x + tile * (0.16 + i * 0.21), y, tile * 0.07, tile);
            if (top) ctx.fillRect(x + tile * 0.1, y + tile * 0.08, tile * 0.8, tile * 0.07);
          } else {
            const g = ctx.createLinearGradient(x, y, x, y + tile);
            g.addColorStop(0, "#1d5c44");
            g.addColorStop(1, C.green);
            ctx.fillStyle = g;
            ctx.beginPath();
            if (top) ctx.roundRect(x + tile * 0.08, y + tile * 0.05, tile * 0.84, tile * 0.95, [tile * 0.42, tile * 0.42, 0, 0]);
            else ctx.rect(x + tile * 0.08, y, tile * 0.84, tile);
            ctx.fill();
          }
        }
      }
    this.cache = { canvas, tile, version: game.tilesVersion, level: game.level };
  }

  draw(ctx: CanvasRenderingContext2D, game: Game, width: number, height: number, dpr: number) {
    const calm = this.calm();
    const tile = Math.round(Math.min(height / 9, width / 12) * dpr) / dpr;
    if (!this.cache || this.cache.tile !== tile * dpr || this.cache.version !== game.tilesVersion || this.cache.level !== game.level)
      this.buildCache(game, tile * dpr);

    // Camera eases toward the ball and stays inside the map.
    const viewW = width / tile;
    const viewH = height / tile;
    const tx = Math.max(0, Math.min(game.w - viewW, game.x - viewW / 2));
    const ty = Math.max(0, Math.min(game.h - viewH, game.y - viewH * 0.55));
    const ease = calm ? 1 : 0.12;
    this.camX += (tx - this.camX) * ease;
    this.camY += (ty - this.camY) * ease;
    if (game.w < viewW) this.camX = (game.w - viewW) / 2;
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
    ctx.drawImage(this.cache!.canvas, 0, 0, game.w * tile, game.h * tile);

    const x0 = Math.max(0, Math.floor(this.camX) - 1);
    const x1 = Math.min(game.w - 1, Math.ceil(this.camX + viewW) + 1);
    const y0 = Math.max(0, Math.floor(this.camY) - 1);
    const y1 = Math.min(game.h - 1, Math.ceil(this.camY + viewH) + 1);
    for (let ty2 = y0; ty2 <= y1; ty2++)
      for (let tx2 = x0; tx2 <= x1; tx2++) {
        const c = game.grid[ty2][tx2];
        if (c === "o") this.ring(ctx, game, tx2, ty2, tile, calm);
        else if (c === "+") this.ball(ctx, (tx2 + 0.5) * tile, (ty2 + 0.55) * tile, tile * 0.24, game.time * 1.3, 0);
        else if (c === "C" || c === "c") this.flag(ctx, tx2, ty2, tile, c === "c", game.time, calm);
      }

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
    ctx.restore();
  }

  private ring(ctx: CanvasRenderingContext2D, game: Game, tx: number, ty: number, tile: number, calm: boolean) {
    // Rings hang on a fine wire from the stone above, like a cradle, and sway a little.
    let top = ty;
    while (top > 0 && !game.solid(tx, top - 1) && ty - top < 3) top--;
    const hasAnchor = top > 0 && game.solid(tx, top - 1);
    const ax = (tx + 0.5) * tile;
    const ay = top * tile;
    const sway = calm || !hasAnchor ? 0 : Math.sin(game.time * 2.1 + tx * 0.9) * 0.05;
    const len = (ty + 0.5) * tile - ay;
    const cx = hasAnchor ? ax + Math.sin(sway) * len : ax;
    const cy = hasAnchor ? ay + Math.cos(sway) * len : (ty + 0.5) * tile;
    if (hasAnchor) {
      ctx.strokeStyle = "#25272ac7";
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(cx, cy - tile * 0.42);
      ctx.stroke();
    }
    ctx.save();
    ctx.shadowColor = `${C.shadow}55`;
    ctx.shadowBlur = tile * 0.12;
    ctx.shadowOffsetX = tile * 0.06;
    ctx.shadowOffsetY = tile * 0.1;
    const g = ctx.createLinearGradient(cx - tile * 0.2, cy, cx + tile * 0.2, cy);
    g.addColorStop(0, C.hoopLo);
    g.addColorStop(0.35, C.hoopHi);
    g.addColorStop(0.6, C.hoop);
    g.addColorStop(1, C.hoopLo);
    // Yellow hoop with a dark outline on both edges.
    ctx.strokeStyle = C.hoopEdge;
    ctx.lineWidth = tile * 0.15;
    ctx.beginPath();
    ctx.ellipse(cx, cy, tile * 0.16, tile * 0.38, sway, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = g;
    ctx.lineWidth = tile * 0.08;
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
