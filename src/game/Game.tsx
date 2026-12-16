import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Game, TWISTS, type Hud, type Input, type TwistKind } from "./engine";
import { createLoop } from "./loop";
import { levels } from "./campaign";
import { Renderer } from "./render";
import { Sound } from "./sound";
import { Switch } from "./Switch";

/**
 * HTML-in-Canvas (WICG proposal, Chrome origin trial): with `layoutsubtree`
 * the canvas lays out its children, and `drawElementImage` paints them into
 * the canvas from its `paint` event. Browsers without it get the same HUD as
 * an overlay.
 */
type ElementCanvasContext = CanvasRenderingContext2D & {
  drawElementImage?: (el: Element, x: number, y: number, w: number, h: number) => DOMMatrix | undefined;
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

/** Space and Enter on a focused control should press it, not drive the ball. */
const isControl = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest("button, a[href], select, summary, [role='switch'], [role='button']");

/**
 * A button on a sheet that pops up mid-play (game over, level cleared). It is focused so the
 * keyboard can reach it, but a key press in the first moments is someone still mashing
 * bounce, so it's ignored until the sheet has been on screen long enough to read.
 */
const SHEET_ARM_MS = 900;
function SheetButton({ onPress, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { onPress: () => void }) {
  const shownAt = useRef(performance.now());
  return (
    <button
      {...props}
      onClick={(e) => {
        // detail is 0 for a click made with the keyboard.
        if (e.detail === 0 && performance.now() - shownAt.current < SHEET_ARM_MS) return;
        onPress();
      }}
    />
  );
}

function HudBar({ hud }: { hud: Hud }) {
  return (
    <div className={hud.twist === "night" || hud.twist === "moon" ? "hud-row hud-row-dark" : "hud-row"}>
      <span className="hud-item" aria-label={`${hud.lives} balls left`}>
        <i className="hud-ball" aria-hidden="true" />
        <em>×{hud.lives}</em>
      </span>
      <span className="hud-item" aria-label={`${hud.rings} hoops`}>
        <i className="hud-ring" aria-hidden="true" />
        <em>×{hud.rings}</em>
      </span>
      {hud.combo > 1 && <span key={hud.combo} className="hud-combo">Combo ×{Math.min(hud.combo, 5)}</span>}
      <span className="hud-level">
        {hud.level ? `${hud.level.name} · ${hud.level.time} s` : `Stage ${hud.stage} · ${hud.distance} m`}
      </span>
      <span className="hud-score" aria-label={`Score ${hud.score}`}>
        {pad(hud.score)}
      </span>
    </div>
  );
}

export type LevelBest = { level: number; score: number; time: number };
export type LevelClear = { level: number; score: number; time: number; rings: number };

export function GameView({
  onRunEnd,
  afterRun,
  progress,
  onLevelClear,
  afterLevel,
}: {
  onRunEnd: (run: { score: number; distance: number; time: number }) => void;
  /** Shown on the game-over sheet: where the run landed, and the name prompt. */
  afterRun: ReactNode;
  /** Best results per cleared level, from Convex. */
  progress: LevelBest[];
  onLevelClear: (clear: LevelClear) => void;
  /** Shown on the level-cleared sheet. */
  afterLevel: ReactNode;
}) {
  const levelList = useMemo(() => levels(), []);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  pickingRef.current = picking;
  const onLevelClearRef = useRef(onLevelClear);
  onLevelClearRef.current = onLevelClear;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<PaintCanvas>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<Input>({ left: false, right: false, jump: false });
  const [inCanvas, setInCanvas] = useState(supportsHtmlInCanvas);
  const [calm, setCalm] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const calmRef = useRef(calm);
  calmRef.current = calm;
  const soundRef = useRef<Sound>(null as unknown as Sound);
  if (!soundRef.current) soundRef.current = new Sound();
  const [soundOn, setSoundOn] = useState(true);
  soundRef.current.enabled = soundOn;
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const reported = useRef(false);
  const onRunEndRef = useRef(onRunEnd);
  onRunEndRef.current = onRunEnd;

  useEffect(() => {
    const game = new Game(inputRef.current, () => {
      const next = game.hud();
      setHud(next);
      if (next.status === "gameOver" && !reported.current) {
        reported.current = true;
        if (!next.level) onRunEndRef.current({ score: next.score, distance: next.distance, time: game.runTime });
      }
      if (next.status === "cleared" && !reported.current && next.level) {
        reported.current = true;
        onLevelClearRef.current({ level: next.level.index, score: next.score, time: next.level.time, rings: next.rings });
      }
      if (next.status === "playing") reported.current = false;
    });
    gameRef.current = game;
    const preview = new URLSearchParams(window.location.search).get("twist");
    if (preview && preview in TWISTS) {
      game.previewTwist = preview as TwistKind;
      game.reset();
    }
    // ?level=2 previews a level (1-based) without unlocking it; results only save once it is open.
    const lv = Number(new URLSearchParams(window.location.search).get("level"));
    if (Number.isInteger(lv) && lv >= 1 && lv <= levelList.length) game.loadLevel(levels()[lv - 1], lv - 1);
    // ?debug exposes the game for automated play-throughs and screenshots.
    if (new URLSearchParams(window.location.search).has("debug")) (window as unknown as { __rampart?: Game }).__rampart = game;
    game.onSound = (kind, strength) => soundRef.current.play(kind, strength);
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
        // Draw in device pixels at an explicit size, so the HUD scales the same on every screen.
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        try {
          const el = hudRef.current;
          const m = ctx.drawElementImage(el, 0, 0, el.offsetWidth * dpr, el.offsetHeight * dpr);
          if (m) el.style.transform = m.toString();
        } catch {
          // An older shape of the API: fall back to the HUD overlay.
          setInCanvas(false);
        }
      }
    };
    if (inCanvas) canvas.onpaint = paint;
    const loop = createLoop(
      (h) => game.step(h),
      (alpha) => {
        game.alpha = alpha;
        if (inCanvas) canvas.requestPaint!();
        else paint();
      },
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
      soundRef.current.unlock();
      if (pickingRef.current) return;
      // Off the field, Space on a focused button or switch presses that control. Arrows and
      // W/A/D still start a run from the title sheet.
      if (game.status !== "playing" && e.code === "Space" && isControl(e.target)) return;
      if (game.status === "ready") game.start();
      if (game.status !== "playing") return;
      e.preventDefault();
      inputRef.current[k] = true;
      if (k === "jump" && !(e as { repeat?: boolean }).repeat) inputRef.current.tapped = true;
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
      soundRef.current.unlock();
      if (gameRef.current?.status === "ready") gameRef.current.start();
      inputRef.current[k] = true;
      if (k === "jump" && !(e as { repeat?: boolean }).repeat) inputRef.current.tapped = true;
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
          aria-label="A red ball rolling along an endless brick rampart"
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

        <div className="banner-slot" aria-live="polite">
          {hud?.banner && hud.status === "playing" && (
            <div className="banner" key={hud.banner.title}>
              <strong>{hud.banner.title}</strong>
              <span>{hud.banner.sub}</span>
            </div>
          )}
        </div>
        {hud?.status === "ready" && !picking && (
          <div className="sheet" role="dialog" aria-labelledby="sheet-title">
            <h2 id="sheet-title">{hud.level ? hud.level.name : "Rampart Rebound"}</h2>
            {hud.level ? (
              <p>{hud.level.goal}</p>
            ) : (
              <p>
                Roll with <kbd>←</kbd> <kbd>→</kbd>, bounce with <kbd>Space</kbd> (or the on-screen buttons on a phone).
                Roll through golden hoops, dodge spikes, and land on fliers to pop them. Bellows puff you up, pins let the
                air out. The endless run never ends, and it gets meaner.
              </p>
            )}
            <div className="sheet-actions">
              <button className="btn" autoFocus onClick={() => {
                  soundRef.current.unlock();
                  game?.start();
                }}>
                {hud.level ? "Start the level" : "Start rolling"}
              </button>
              <button className="btn btn-quiet" onClick={() => setPicking(true)}>
                Levels
              </button>
            </div>
          </div>
        )}
        {picking && (
          <div className="sheet sheet-levels" role="dialog" aria-labelledby="levels-title">
            <h2 id="levels-title">Levels</h2>
            <ol className="level-list">
              {levelList.map((lv, i) => {
                const best = progress.find((p) => p.level === i);
                const open = i === 0 || progress.some((p) => p.level === i - 1);
                return (
                  <li key={lv.name} className={open ? "level-item" : "level-item level-locked"}>
                    {open ? (
                      <button
                        className="level-pick"
                        onClick={() => {
                          setPicking(false);
                          game?.loadLevel(levels()[i], i);
                        }}
                      >
                        <span className="level-num">{i + 1}</span>
                        <span className="level-name">{lv.name}</span>
                        <span className="level-best">{best ? `${best.score} · ${best.time} s` : "Not cleared"}</span>
                      </button>
                    ) : (
                      <div className="level-pick" aria-label={`${lv.name}, locked`}>
                        <span className="level-num">{i + 1}</span>
                        <span className="level-name">{lv.name}</span>
                        <span className="level-best">Clear level {i} to open</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            <div className="sheet-actions">
              <button className="btn btn-quiet" onClick={() => {
                  setPicking(false);
                  game?.loadLevel(null);
                }}>
                Endless run
              </button>
              <button className="btn btn-quiet" onClick={() => setPicking(false)}>
                Back
              </button>
            </div>
          </div>
        )}
        {hud?.status === "cleared" && hud.level && !picking && (
          <div className="sheet" role="dialog" aria-labelledby="sheet-title">
            <h2 id="sheet-title">Through the gate</h2>
            <p className="sheet-score">
              <em>{pad(hud.score)}</em>
            </p>
            <p>
              {hud.level.name}: {hud.level.time} s, {hud.rings} of {hud.level.ringsTotal} hoops
            </p>
            {afterLevel}
            <div className="sheet-actions">
              {hud.level.index + 1 < levelList.length && (
                <SheetButton className="btn" autoFocus onPress={() => {
                    const next = hud.level!.index + 1;
                    game?.loadLevel(levels()[next], next);
                    game?.start();
                  }}>
                  Next level
                </SheetButton>
              )}
              <SheetButton className="btn btn-quiet" onPress={() => game?.restart()}>
                Play again
              </SheetButton>
              <button className="btn btn-quiet" onClick={() => setPicking(true)}>
                Levels
              </button>
            </div>
          </div>
        )}
        {hud?.status === "gameOver" && !picking && (
          <div className="sheet" role="dialog" aria-labelledby="sheet-title">
            <h2 id="sheet-title">Out of balls</h2>
            <p className="sheet-score">
              <em>{pad(hud.score)}</em>
            </p>
            <p>
              {hud.level
                ? `${hud.level.name}: ${hud.rings} of ${hud.level.ringsTotal} hoops`
                : `${hud.distance} m, ${hud.rings} ${hud.rings === 1 ? "hoop" : "hoops"}, stage ${hud.stage}`}
            </p>
            {!hud.level && afterRun}
            <div className="sheet-actions">
              <SheetButton className="btn" autoFocus onPress={() => {
                  soundRef.current.unlock();
                  game?.restart();
                }}>
                {hud.level ? "Try again" : "Roll again"}
              </SheetButton>
              <SheetButton className="btn btn-quiet" onPress={() => setPicking(true)}>
                Levels
              </SheetButton>
            </div>
          </div>
        )}
      </div>

      <div className="controls">
        <div className="switches">
          <Switch
            label="Sound"
            checked={soundOn}
            onChange={(next) => {
              if (next) soundRef.current.unlock();
              setSoundOn(next);
            }}
          />
          <Switch label="Calm motion" checked={calm} onChange={setCalm} />
        </div>
        <div className="touch" aria-hidden="true">
          <div className="touch-dir">
            <button className="pad" tabIndex={-1} {...hold("left")}>
              ←
            </button>
            <button className="pad" tabIndex={-1} {...hold("right")}>
              →
            </button>
          </div>
          <button className="pad pad-jump" tabIndex={-1} {...hold("jump")}>
            Bounce
          </button>
        </div>
      </div>
    </section>
  );
}
