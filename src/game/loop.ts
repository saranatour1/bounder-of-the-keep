/** Fixed-step loop: the simulation advances in equal steps whatever the frame rate. */
const H = 1 / 240;
const MAX_DT = 1 / 30;

/** draw gets alpha, how far the clock sits between the last step and the next, for interpolation. */
export function createLoop(step: (h: number) => void, draw: (alpha: number) => void) {
  let last = performance.now();
  let acc = 0;
  let raf = 0;
  const frame = () => {
    const now = performance.now();
    acc += Math.min(Math.max(now - last, 0) / 1000, MAX_DT);
    last = now;
    while (acc >= H) {
      step(H);
      acc -= H;
    }
    draw(acc / H);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return { stop: () => cancelAnimationFrame(raf) };
}
