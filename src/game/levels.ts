/**
 * Endless course generator. The world is 10 rows tall: a stone ceiling,
 * 8 open rows and a stone floor. Stretches are appended column by column
 * and get harder as the run goes on. Every stretch starts and ends at floor
 * level, so any two stretches join up.
 *
 * Tiles: . air  # stone  o hoop (a little taller than the ball)
 *        ^ spikes  C checkpoint  + extra ball
 */
export const ROWS = 10;
const FLOOR = ROWS - 1;

type Col = { h?: number; spike?: boolean; ring?: number; ceil?: number; plat?: boolean; life?: boolean; flag?: boolean };

/** One column of tiles, top to bottom. `ring` is the hoop's row. */
function column(c: Col): string[] {
  const out = Array.from({ length: ROWS }, () => ".");
  out[0] = "#";
  out[FLOOR] = "#";
  for (let i = 1; i <= (c.ceil ?? 0); i++) out[i] = "#";
  for (let k = 1; k <= (c.h ?? 0); k++) out[FLOOR - k] = "#";
  const top = FLOOR - 1 - (c.h ?? 0);
  if (c.spike) out[top] = "^";
  if (c.plat) out[FLOOR - 2] = "#";
  if (c.ring !== undefined) out[c.ring] = "o";
  if (c.life) out[FLOOR - 2] = "+";
  if (c.flag) out[top] = "C";
  return out;
}

const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
const flat = (n: number, extra: Col = {}) => Array.from({ length: n }, (_, i) => column(i === 0 ? extra : {}));

/** Pieces, from gentle to mean. `d` is the difficulty, 0 and up. */
const pieces: { min: number; make: (d: number) => string[][] }[] = [
  // A hoop to roll through.
  { min: 0, make: () => [column({}), column({ ring: FLOOR - 1 }), column({})] },
  // Steps up to a hoop and back down.
  {
    min: 0,
    make: () => [column({ h: 1 }), column({ h: 2 }), column({ h: 2, ring: FLOOR - 3 }), column({ h: 2 }), column({ h: 1 })],
  },
  // A row of spikes with a hoop to jump through above it.
  {
    min: 1,
    make: (d) => {
      const n = Math.min(4, 1 + Math.floor(d / 2));
      const mid = Math.floor(n / 2);
      return [column({}), ...Array.from({ length: n }, (_, i) => column({ spike: true, ring: i === mid ? FLOOR - 3 : undefined })), column({})];
    },
  },
  // A low tunnel with a hoop inside, and a spike once things get going.
  {
    min: 2,
    make: (d) => {
      const n = 6;
      const spikeAt = d >= 4 ? 3 : -1;
      return Array.from({ length: n }, (_, i) => column({ ceil: 3, ring: i === 1 ? FLOOR - 1 : undefined, spike: i === spikeAt }));
    },
  },
  // Stepping stones over a spike pit, hoop above the middle one.
  {
    min: 3,
    make: (d) => {
      const stones = Math.min(4, 2 + Math.floor(d / 4));
      const cols: string[][] = [column({ h: 1 })];
      for (let s = 0; s < stones; s++) {
        cols.push(column({ spike: true }));
        cols.push(column({ spike: true, plat: true, ring: s === 1 ? FLOOR - 3 : undefined }));
        cols.push(column({ spike: true, plat: true }));
      }
      cols.push(column({ spike: true }), column({ h: 1 }));
      return cols;
    },
  },
  // A tall wall to bounce over.
  { min: 4, make: () => [column({ h: 1 }), column({ h: 2 }), column({ h: 2 }), column({ spike: true }), column({})] },
];

/** The opening stretch: flat ground with the start on the left. */
export function opening(): string[][] {
  return [column({ h: ROWS - 2 }), ...flat(7), column({ ring: FLOOR - 1 }), ...flat(3)];
}

/** One stretch of course for the given index. */
export function stretch(index: number): string[][] {
  const d = index / 2;
  const gap = Math.max(1, 4 - Math.floor(d / 2));
  const cols: string[][] = [];
  cols.push(...flat(gap, index % 3 === 2 ? { flag: true } : index % 8 === 7 ? { life: true } : {}));
  const count = 1 + Math.min(2, Math.floor(d / 3));
  for (let i = 0; i < count; i++) {
    cols.push(...pick(pieces.filter((p) => p.min <= d)).make(d));
    cols.push(...flat(gap));
  }
  return cols;
}
