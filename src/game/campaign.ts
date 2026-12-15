import { column, flat, flightStretch, FLOOR, ROWS } from "./levels";
import type { TwistKind } from "./engine";

/**
 * Hand-built levels. Each is a run of named pieces from left to right, ending at a gate.
 * Zones turn a twist on for part of a level.
 */
export type Level = {
  name: string;
  goal: string;
  columns: string[][];
  zones: { kind: TwistKind; x0: number; x1: number }[];
};

type Part = string[][] | { zone: TwistKind; parts: Part[] };

const run = (n: number) => flat(n);
const hoop = () => [column({}), column({ ring: FLOOR - 1 }), column({})];
const flag = () => [column({ flag: true }), column({})];
const life = () => [column({ life: true }), column({})];
const steps = () => [column({ h: 1 }), column({ h: 2 }), column({ h: 2, ring: FLOOR - 3 }), column({ h: 2 }), column({ h: 1 })];
const rampHill = () => [
  column({ ramp: "/" }),
  column({ h: 1, ramp: "/" }),
  column({ h: 2 }),
  column({ h: 2, ring: FLOOR - 3 }),
  column({ h: 2 }),
  column({ h: 1, ramp: "\\" }),
  column({ ramp: "\\" }),
];
const spikes = (n: number, ring = true) =>
  Array.from({ length: n }, (_, i) => column({ spike: true, ring: ring && i === Math.floor(n / 2) ? FLOOR - 3 : undefined }));
const stones = (n: number) => {
  const cols = [column({ h: 1 })];
  for (let s = 0; s < n; s++) cols.push(column({ spike: true }), column({ spike: true, plat: true }), column({ spike: true, plat: true }));
  cols.push(column({ spike: true }), column({ h: 1 }));
  return cols;
};
const launch = (n: number) => [
  column({ ramp: "/" }),
  column({ h: 1, ramp: "/" }),
  ...Array.from({ length: n }, (_, i) => column({ spike: true, ring: i === Math.floor(n / 2) ? FLOOR - 4 : undefined })),
  column({}),
];
/** A low squeeze: only a small ball fits, and a pin at the mouth lets the air out. */
const squeeze = (n: number) => [
  column({ pin: true }),
  column({}),
  ...Array.from({ length: n }, (_, i) => column({ ceil: 7, ring: i === Math.floor(n / 2) ? FLOOR - 1 : undefined })),
  column({}),
];
/** A rampart too tall to jump, with bellows and an updraft in front of it. */
const climb = (height = 5) => [
  column({ bellows: true }),
  column({}),
  column({ updraft: true }),
  column({ updraft: true }),
  column({ h: height }),
  column({ h: height, ring: FLOOR - height - 1 }),
  column({ h: height }),
  column({ h: Math.max(1, height - 2) }),
  column({ h: 1 }),
  column({}),
];
/** A spike pit under an updraft: a big ball floats across, a small one sinks. */
const floatPit = (n: number) => [
  column({ bellows: true }),
  column({}),
  // The well starts a column early and ends a column late, so you can catch it before the spikes.
  column({ updraft: true }),
  ...Array.from({ length: n }, (_, i) => column({ spike: true, updraft: true, ring: i === Math.floor(n / 2) ? 3 : undefined })),
  column({ updraft: true }),
  column({}),
];
const bobbers = (n: number) => {
  const cols = run(2);
  for (let i = 0; i < n; i++) cols.push(column({ flier: { row: FLOOR - 2, kind: "v" } }), ...run(3));
  return cols;
};
const patrol = () => [column({}), column({ spike: true }), column({ spike: true, flier: { row: FLOOR - 4, kind: "w" } }), column({ spike: true }), column({})];
// The gate, then a solid rampart to the end of the world so nothing past it looks unfinished.
const gate = () => [column({}), column({ gate: true }), column({}), ...Array.from({ length: 16 }, () => column({ h: ROWS - 2 }))];
const night = (...parts: Part[]): Part => ({ zone: "night", parts });
/** A flying stretch, as hard as the endless one at the given stretch index. */
const flight = (index: number, walls?: number): Part => ({ zone: "flight", parts: [flightStretch(index, walls).flight] });

function build(name: string, goal: string, parts: Part[]): Level {
  const columns: string[][] = [column({ h: ROWS - 2 }), ...run(3)];
  const zones: Level["zones"] = [];
  const add = (part: Part) => {
    if (Array.isArray(part)) columns.push(...part);
    else {
      const x0 = columns.length;
      part.parts.forEach(add);
      zones.push({ kind: part.zone, x0, x1: columns.length });
    }
  };
  parts.forEach(add);
  columns.push(...gate());
  return { name, goal, columns, zones };
}

/** Built once per play, so random flight gaps differ a little each time. */
export function levels(): Level[] {
  return [
    build("The Gatehouse", "Roll to the gate. Squeeze through the low tunnel on the way.", [
      run(4), hoop(), run(2), steps(), run(3), rampHill(), run(2), spikes(2), run(3), flag(), run(2),
      squeeze(5), run(3), hoop(), launch(3), run(4),
    ]),
    build("Bellows Yard", "Puff up at the bellows to ride the updrafts, let the air out to fit the tunnels, then take wing at the end.", [
      run(4), hoop(), run(2), climb(), run(3), floatPit(4), run(2), flag(), squeeze(6), run(3), bobbers(1), run(2),
      climb(5), run(2), flag(), flight(4, 3), run(2), flag(), run(3),
    ]),
    build("The Long Wall", "Fliers knock the air out of a big ball, and pop a small one.", [
      run(3), spikes(3), run(2), stones(2), run(2), [column({ bellows: true }), column({})], bobbers(2),
      floatPit(5), run(2), flag(), patrol(), run(2), climb(5), squeeze(6), run(2), life(), launch(4), run(2), flag(), flight(8, 5), run(2), flag(), run(3),
    ]),
    build("Night Watch", "The lamps go out halfway. Follow the glow of the hoops.", [
      run(4), hoop(), flag(), run(2),
      night(steps(), run(2), bobbers(1), climb(5), floatPit(4), run(2), squeeze(5), run(2), spikes(3)),
      run(3), flag(), patrol(), run(2), flight(10, 6), run(2), flag(), run(3),
    ]),
    build("Over the Battlements", "Climb the rampart, then take wing over the walls.", [
      run(4), climb(5), run(2), floatPit(5), run(2), flag(), squeeze(6), run(3), flag(), run(2),
      flight(12), run(2), flag(), run(4),
    ]),
  ];
}
