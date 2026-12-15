/**
 * Endless course generator. The world is 10 rows tall: a stone ceiling,
 * 8 open rows and a stone floor. Stretches are appended column by column
 * and get harder as the run goes on. Every stretch starts and ends at floor
 * level, so any two stretches join up.
 *
 * Tiles: . air  # stone  o hoop (a little taller than the ball)
 *        ^ spikes  C checkpoint  + extra ball
 *        / \ ramps (brick below the diagonal)
 *        v hovering flier  w patrolling flier (turned into enemies on load)
 *        B bellows (puffs the ball up)  p pin (lets the air out)  u updraft (lifts a big ball)
 */
export const ROWS = 10;
export const FLOOR = ROWS - 1;

export type Col = {
  h?: number;
  spike?: boolean;
  ring?: number;
  ceil?: number;
  plat?: boolean;
  life?: boolean;
  flag?: boolean;
  /** A ramp tile sitting on top of the stack. */
  ramp?: "/" | "\\";
  /** A flier's starting row and kind. */
  flier?: { row: number; kind: "v" | "w" };
  /** A bellows or a pin standing on the ground. */
  bellows?: boolean;
  pin?: boolean;
  /** The level's end gate. */
  gate?: boolean;
  /** Fill every open tile of the column with a rising updraft. */
  updraft?: boolean;
};

/** One column of tiles, top to bottom. `ring` is the hoop's row. */
export function column(c: Col): string[] {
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
  if (c.ramp) out[top] = c.ramp;
  if (c.flier) out[c.flier.row] = c.flier.kind;
  if (c.bellows) out[top] = "B";
  if (c.pin) out[top] = "p";
  if (c.gate) out[top] = "G";
  if (c.updraft) for (let i = 1; i < FLOOR; i++) if (out[i] === ".") out[i] = "u";
  return out;
}

const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
export const flat = (n: number, extra: Col = {}) => Array.from({ length: n }, (_, i) => column(i === 0 ? extra : {}));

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
      // Three at most: a fourth leaves a takeoff window of about 40 ms at full speed.
      const n = Math.min(3, 1 + Math.floor(d / 2));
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
  // A ramp up to a plateau with a hoop, and a ramp back down.
  {
    min: 0,
    make: () => [
      column({ ramp: "/" }),
      column({ h: 1, ramp: "/" }),
      column({ h: 2 }),
      column({ h: 2, ring: FLOOR - 3 }),
      column({ h: 2 }),
      column({ h: 1, ramp: "\\" }),
      column({ ramp: "\\" }),
    ],
  },
  // A launch ramp over a spike pit.
  {
    min: 2,
    make: (d) => {
      const n = Math.min(3, 2 + Math.floor(d / 3));
      return [
        column({ ramp: "/" }),
        column({ h: 1, ramp: "/" }),
        ...Array.from({ length: n }, (_, i) => column({ spike: true, ring: i === Math.floor(n / 2) ? FLOOR - 4 : undefined })),
        column({}),
      ];
    },
  },
  // Fliers bobbing over open ground: time it, or land on them.
  {
    min: 2,
    make: (d) => {
      const n = d >= 6 ? 2 : 1;
      const cols = flat(3);
      for (let i = 0; i < n; i++) cols.push(column({ flier: { row: FLOOR - 2, kind: "v" } }), ...flat(3));
      return cols;
    },
  },
  // A flier patrolling above a row of spikes.
  {
    min: 4,
    make: () => [
      column({}),
      column({ spike: true }),
      column({ spike: true, flier: { row: FLOOR - 4, kind: "w" } }),
      column({ spike: true }),
      column({}),
    ],
  },
  // A low squeeze tunnel: only a small ball fits. A pin at the mouth lets the air out.
  {
    min: 1,
    make: () => [
      column({ pin: true }),
      column({}),
      ...Array.from({ length: 5 }, (_, i) => column({ ceil: 7, ring: i === 2 ? FLOOR - 1 : undefined })),
      column({}),
    ],
  },
  // A rampart too tall to jump: puff up at the bellows and ride the updraft over it.
  {
    min: 2,
    make: () => [
      column({ bellows: true }),
      column({}),
      column({ updraft: true }),
      column({ updraft: true }),
      column({ h: 5 }),
      column({ h: 5, ring: FLOOR - 6 }),
      column({ h: 5 }),
      column({ h: 3 }),
      column({ h: 1 }),
      column({}),
      // A pin under a low hood on the way out: the big ball can't bounce over it, so it always
      // leaves small and the spikes that follow stay fair.
      column({ ceil: 6 }),
      column({ ceil: 6, pin: true }),
      column({ ceil: 6 }),
      column({}),
    ],
  },
  // A tall wall to bounce over.
  { min: 4, make: () => [column({ h: 1 }), column({ h: 2 }), column({ h: 2 }), column({ spike: true }), column({})] },
];

/** The opening stretch: flat ground with the start on the left. */
export function opening(): string[][] {
  return [column({ h: ROWS - 2 }), ...flat(7), column({ ring: FLOOR - 1 }), ...flat(3)];
}

/** One stretch of course for the given index. With `swarm`, fliers hang over the gaps too. */
export function stretch(index: number, swarm = false): string[][] {
  // Difficulty climbs by one every three stretches, so the hard pieces take a while to show up.
  const d = index / 3;
  const gap = Math.max(1, 4 - Math.floor(d / 2));
  const cols: string[][] = [];
  cols.push(...flat(gap, index % 3 === 2 ? { flag: true } : index % 8 === 7 ? { life: true } : {}));
  const count = 1 + Math.min(2, Math.floor(d / 3));
  for (let i = 0; i < count; i++) {
    cols.push(...pick(pieces.filter((p) => p.min <= d)).make(d));
    cols.push(...flat(gap));
    if (swarm) cols.push(column({ flier: { row: FLOOR - 2 - (i % 2), kind: i % 2 ? "w" : "v" } }), ...flat(2));
  }
  return cols;
}

/**
 * A flight stretch: brick walls from floor to ceiling, each with a gap to fly through and a
 * hoop in the gap. Spikes line the floor between walls, so you have to stay up.
 * Returns the flying part and a flat landing strip to roll out onto.
 */
export function flightStretch(index: number, wallCount?: number): { flight: string[][]; landing: string[][] } {
  const d = index / 2;
  const walls = wallCount ?? 6 + Math.min(4, Math.floor(d / 3));
  const spacing = Math.max(4, 6 - Math.floor(d / 6));
  // A short run-up to start flapping before the first spikes.
  const flight: string[][] = flat(6);
  let gapTop = 3;
  for (let w = 0; w < walls; w++) {
    for (let s = 0; s < spacing; s++) flight.push(column({ spike: true }));
    // The gap drifts up or down by up to two rows from the last one. It's 3 rows tall.
    gapTop = Math.max(1, Math.min(5, gapTop + Math.floor(Math.random() * 5) - 2));
    // Walls are two bricks thick, like a real rampart.
    flight.push(column({ ceil: gapTop - 1, h: 6 - gapTop }), column({ ceil: gapTop - 1, h: 6 - gapTop, ring: gapTop + 1 }));
  }
  for (let s = 0; s < spacing; s++) flight.push(column({ spike: true }));
  return { flight, landing: flat(5, { flag: true }) };
}
