import { useEffect, useRef, useState } from "react";
import { Game, type Hud, type Input } from "./engine";
import { LEVELS } from "./levels";
import { createLoop } from "./loop";
import { Renderer } from "./render";
import { Switch } from "./Switch";

/**
 * HTML-in-Canvas (WICG proposal, Chrome origin trial): with `layoutsubtree`
 * the canvas lays out its children, and `drawElementImage` paints them into
 * the canvas from its `paint` event. Browsers without it get the same HUD as
 * an overlay.
 */
type ElementCanvasContext = CanvasRenderingContext2D & {
  drawElementImage?: (el: Element, x: number, y: number) => DOMMatrix | undefined;
};
type PaintCanvas = HTMLCanvasElement & { requestPaint?: () => void; onpaint?: (() => void) | null };

function supportsHtmlInCanvas() {
  return (
    typeof CanvasRenderingContext2D !== "undefined" &&
    "drawElementImage" in CanvasRenderingContext2D.prototype &&
    "requestPaint" in HTMLCanvasElement.prototype
  );
}

const pad = (n: number) => String(n).padStart(7, "0");

function HudBar({ hud }: { hud: Hud }) {
  return (
    <div className="hud-row">
      <span className="hud-item" aria-label={`${hud.lives} balls left`}>
        <i className="hud-ball" aria-hidden="true" />
        <em>×{hud.lives}</em>
      </span>
      <span className="hud-item" aria-label={`${hud.ringsLeft} rings to find`}>
        <i className="hud-ring" aria-hidden="true" />
        <em>×{hud.ringsLeft}</em>
      </span>
      <span className="hud-level">
        {hud.level}. {hud.levelName}
      </span>
      <span className="hud-score" aria-label={`Score ${hud.score}`}>
        {pad(hud.score)}
      </span>
    </div>
  );
}

export function GameView({
  onRunEnd,
  saveNote,
}: {
  onRunEnd: (run: { score: number; level: number; completed: boolean }) => void;
  saveNote: string | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<PaintCanvas>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<Input>({ left: false, right: false, jump: false });
  const [inCanvas, setInCanvas] = useState(supportsHtmlInCanvas);
  const [calm, setCalm] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const calmRef = useRef(calm);
  calmRef.current = calm;
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const reported = useRef(false);
  const onRunEndRef = useRef(onRunEnd);
  onRunEndRef.current = onRunEnd;

  useEffect(() => {
    const game = new Game(inputRef.current, () => {
      const next = game.hud();
      setHud(next);
      if ((next.status === "gameOver" || next.status === "won") && !reported.current) {
        reported.current = true;
        onRunEndRef.current({ score: next.score, level: next.level, completed: next.status === "won" });
      }
      if (next.status === "playing") reported.current = false;
    });
    gameRef.current = game;
    setHud(game.hud());

    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ctx = canvas.getContext("2d") as ElementCanvasContext;
    const renderer = new Renderer(() => calmRef.current);
    let width = 0;
    let height = 0;
    let dpr = 1;
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = r.width;
      height = r.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const paint = () => {
      if (width === 0) return;
      renderer.draw(ctx, game, width, height, dpr);
      if (inCanvas && hudRef.current && ctx.drawElementImage) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        try {
          const m = ctx.drawElementImage(hudRef.current, 0, 0);
          if (m) hudRef.current.style.transform = m.toString();
        } catch {
          // An older shape of the API: fall back to the HUD overlay.
          setInCanvas(false);
        }
      }
    };
    if (inCanvas) canvas.onpaint = paint;
    const loop = createLoop(
      (h) => game.step(h),
      () => (inCanvas ? canvas.requestPaint!() : paint()),
    );

    const keys: Record<string, keyof Input> = {
      ArrowLeft: "left",
      KeyA: "left",
      ArrowRight: "right",
      KeyD: "right",
      ArrowUp: "jump",
      KeyW: "jump",
      Space: "jump",
    };
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const k = keys[e.code];
      if (!k) return;
      if (game.status === "ready") game.start();
      if (game.status !== "playing") return;
      e.preventDefault();
      inputRef.current[k] = true;
    };
    const up = (e: KeyboardEvent) => {
      const k = keys[e.code];
      if (k) inputRef.current[k] = false;
    };
    const blur = () => Object.assign(inputRef.current, { left: false, right: false, jump: false });
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      loop.stop();
      ro.disconnect();
      if (inCanvas) canvas.onpaint = null;
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [inCanvas]);

  const hold = (k: keyof Input) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      if (gameRef.current?.status === "ready") gameRef.current.start();
      inputRef.current[k] = true;
    },
    onPointerUp: () => (inputRef.current[k] = false),
    onPointerCancel: () => (inputRef.current[k] = false),
    onPointerLeave: () => (inputRef.current[k] = false),
  });

  const game = gameRef.current;
  return (
    <section className="stage-wrap" aria-label="Game">
      <div className="stage" ref={wrapRef}>
        <canvas
          ref={(el) => {
            canvasRef.current = el;
            if (el && inCanvas) {
              // The attribute was renamed during the origin trial; set both spellings.
              el.setAttribute("layoutsubtree", "");
              el.setAttribute("content", "drawable");
            }
          }}
          className="stage-canvas"
          role="img"
          aria-label="A red ball rolling through the castle"
        >
          {inCanvas && hud && (
            <div className="hud" ref={hudRef} {...{ drawable: "" }}>
              <HudBar hud={hud} />
            </div>
          )}
        </canvas>
        {!inCanvas && hud && (
          <div className="hud hud-overlay">
            <HudBar hud={hud} />
          </div>
        )}

        {hud?.status === "ready" && (
          <div className="sheet" role="dialog" aria-labelledby="sheet-title">
            <h2 id="sheet-title">Bounder of the Keep</h2>
            <p>
              Roll with <kbd>←</kbd> <kbd>→</kbd>, bounce with <kbd>Space</kbd>. Gather every golden ring to raise the
              portcullis.
            </p>
            <button className="btn" autoFocus onClick={() => game?.start()}>
              Begin
            </button>
          </div>
        )}
        {hud?.status === "levelDone" && (
          <div className="sheet" role="dialog" aria-labelledby="sheet-title">
            <h2 id="sheet-title">
              <em>{hud.levelName}</em> cleared
            </h2>
            <p>Next: {LEVELS[hud.level]?.name}</p>
            <button className="btn" autoFocus onClick={() => game?.nextLevel()}>
              Onward
            </button>
          </div>
        )}
        {(hud?.status === "gameOver" || hud?.status === "won") && (
          <div className="sheet" role="dialog" aria-labelledby="sheet-title">
            <h2 id="sheet-title">{hud.status === "won" ? "The keep is yours" : "The ball rests"}</h2>
            <p className="sheet-score">
              <em>{pad(hud.score)}</em>
            </p>
            {saveNote && <p className="muted">{saveNote}</p>}
            <button className="btn" autoFocus onClick={() => game?.restart()}>
              Play again
            </button>
          </div>
        )}
      </div>

      <div className="controls">
        <Switch label="Calm motion" checked={calm} onChange={setCalm} />
        <div className="touch" aria-hidden="true">
          <button className="pad" tabIndex={-1} {...hold("left")}>
            ←
          </button>
          <button className="pad" tabIndex={-1} {...hold("right")}>
            →
          </button>
          <button className="pad pad-jump" tabIndex={-1} {...hold("jump")}>
            Bounce
          </button>
        </div>
      </div>
    </section>
  );
}
