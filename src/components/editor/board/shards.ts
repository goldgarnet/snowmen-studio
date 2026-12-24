import surface from '../../../assets/board/ball_surface.webp';
import type { Direction } from '../../../types';
import { ballWidth } from './assets';
import { DIR_DELTA, rand, type Shift } from './motion';

// 공이 깨지는 그림(캔버스). 큰 공은 눌린 쪽에서 금이 가고, 그 금을 따라 두 반쪽으로 갈라져 날아가며 둥글어진다.
// 작은 공은 몇 조각으로 부서진다. 판의 물체(DOM)와 똑같이 생긴 공을 조각 모양으로 오려 그리므로 어디서 바뀌는지 보이지 않는다.
//
// 길이는 칸, 시간은 틱. 조각의 자리는 물리(perform.ts)가 정한 것을 그때그때 받아 쓴다.

/** What is drawn of a thing: its cell-sized box, how it is pressed around its middle, how high it is. */
export interface Drawn {
  x: number;
  y: number;
  sx: number;
  sy: number;
  lift: number;
}

/** How a cell places what stands in it: moved from the middle, and scaled. */
export interface Seat {
  x: number;
  y: number;
  scale: number;
}

interface Half {
  way: Direction;
  /** Something is in its way: it bumps into that and comes back. */
  blocked: boolean;
  /** Half the width of the ball that the board shows in the end; `drawn` says how much smaller that is while it grows. */
  radius: number;
  /** Null until it is on the board. */
  seat: () => Seat | null;
  /** Null when it is gone. */
  drawn: () => Drawn | null;
  /** It is round now: from here on the board shows it. */
  done: () => void;
}

export interface Breaking {
  size: number;
  /** The way the ball is pressed. */
  way: Shift;
  /** When the crack starts, and when the ball comes apart. */
  cracks: number;
  bursts: number;
  seat: Seat;
  /** The round box of the ball itself (Grid.css .ball); the crack is drawn on it, so that whatever hides the ball hides the crack. */
  skin: HTMLElement;
  ball: (t: number) => Drawn | null;
  /** Empty for a small ball: that one is crushed. */
  halves: Half[];
}

type Point = readonly [number, number];

const TAU = Math.PI * 2;
const INK = '#22385c';
/** The inside of a crack. */
const DARK = '#2f4d7d';
const BIG = ballWidth(2) / 2;
const SMALL = ballWidth(1) / 2;
/** Points on the line where the ball comes apart, and on the outside of a half. */
const CUT = 9;
const ARC = 15;
/** How wide the crack is on the side that is pressed when the ball comes apart (cells), and how long its dark stays between the halves (ticks). */
const AJAR = 0.09;
const SHUT = 0.3;
/** The size of the snow texture, in cells, and how far it turns per cell (Grid.css .ball-skin). */
const GRAIN = 0.62;
const ROLL = 0.9;

const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Draws a ball that breaks, from the first crack until its pieces are round or gone. Give it to ParticleField.show. */
export function breakUp(what: Breaking, cellSize: () => number, ticks: (now: number) => number): (g: CanvasRenderingContext2D, now: number) => boolean {
  void grain(cellSize()); // 그림을 미리 읽어 둔다
  if (what.size < 2) return crushed(what, cellSize, ticks);
  const [first, second] = what.halves;
  if (!first) return () => false;
  const { dr, dc } = what.way;
  // 금: 눌린 쪽(-1)에서 반대쪽(1)으로, 첫째 반쪽 쪽으로 들쭉날쭉하게.
  const cut = Array.from({ length: CUT }, (_, i) => (i % 2 ? 1 : -1) * rand(0.012, 0.05));
  const twigs = [0.24, 0.46, 0.68].map((at, i) => ({ at, side: i % 2 ? 1 : -1, turn: rand(0.6, 1), long: rand(0.09, 0.14) }));
  /** Where it was when it came apart. */
  let torn: Drawn | null = null;
  let sheet: HTMLCanvasElement | null = null;
  const alive = new Set<Half>(second ? [first, second] : [first]);

  return (g, now) => {
    const t = ticks(now);
    const cs = cellSize();
    if (t < what.cracks) return true;
    if (t < what.bursts) {
      if (!what.ball(t)) {
        sheet?.remove();
        return false;
      }
      sheet ??= sheetOn(what.skin);
      const { dr: wr, dc: wc } = DIR_DELTA[first.way];
      const side = sheet.width;
      const s = side / (2 * BIG);
      const paper = sheet.getContext('2d')!;
      paper.setTransform(1, 0, 0, 1, 0, 0);
      paper.clearRect(0, 0, side, side);
      paper.translate(side / 2, side / 2);
      crack(paper, cut, twigs, (t - what.cracks) / (what.bursts - what.cracks), ([a, b]) => [(a * dc + b * wc) * s, (a * dr + b * wr) * s], s);
      return true;
    }
    sheet?.remove();
    torn ??= what.ball(what.bursts);
    if (!torn) return false;
    const since = t - what.bursts;
    const shapes: { half: Half; at: Drawn | null; round: number; shape: Shape | null }[] = [];
    for (const half of alive) {
      const at = half.drawn();
      const round = smooth(half.blocked ? (since - 0.2) / 0.75 : (since - 0.34) / 0.72);
      shapes.push({ half, at, round, shape: at && shapeOf(cs, what, torn, half, at, half === first ? 1 : -1, cut, since, round) });
    }
    // 금 속의 그늘이 갈라지는 틈에 잠깐 남는다. 뒤쪽(위)에 있는 것부터 그린다.
    if (shapes.length === 2 && since < SHUT) gap(g, shapes[0].shape, shapes[1].shape, 1 - smooth(since / SHUT));
    shapes.sort((a, b) => DIR_DELTA[a.half.way].dr - DIR_DELTA[b.half.way].dr);
    for (const { half, at, round, shape } of shapes) {
      if (at && shape) drawHalf(g, torn, half, at, shape, round);
      if (!at || round >= 1) {
        half.done();
        alive.delete(half);
      }
    }
    return alive.size > 0;
  };
}

/** Something to draw on that lies on the ball and goes where it goes. */
function sheetOn(skin: HTMLElement): HTMLCanvasElement {
  const sheet = document.createElement('canvas');
  sheet.className = 'ball-crack';
  sheet.width = sheet.height = Math.round(skin.offsetWidth * 2);
  skin.appendChild(sheet);
  return sheet;
}

/** A crack that runs through the ball, `k` of its way. Points: along the push and to the side of the first half, in cells. */
function crack(
  g: CanvasRenderingContext2D, cut: readonly number[], twigs: readonly { at: number; side: number; turn: number; long: number }[], k: number,
  put: (point: Point) => Point, cs: number,
): void {
  const far = 1 - (1 - k) ** 2;
  const line = (s: number): Point => {
    const i = Math.min(CUT - 2, Math.floor(s * (CUT - 1)));
    return [BIG * (2 * s - 1), mix(cut[i], cut[i + 1], s * (CUT - 1) - i)];
  };
  // 금 간 틈: 눌린 쪽이 가장 넓고 끝으로 갈수록 가늘다.
  const wide = 0.022 + (AJAR - 0.022) * k ** 3;
  const stops = Array.from({ length: CUT }, (_, i) => (i / (CUT - 1)) * far);
  const edge = (side: number) => stops.map((s): Point => { const [a, b] = line(s); return [a, b + side * wide * (1 - s / far) ** 0.7 + side * 0.004]; });
  const gap = [...edge(1), ...edge(-1).reverse()];
  g.lineJoin = 'round';
  g.lineCap = 'round';
  path(g, gap.map(put));
  g.lineWidth = 0.03 * cs;
  g.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  g.stroke();
  g.lineWidth = Math.max(1, 0.012 * cs);
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = DARK;
  g.fill();
  for (const { at, side, turn, long } of twigs) {
    const grown = Math.min(1, Math.max(0, far - at) * 2.6) * long;
    if (grown <= 0.01) continue;
    const [a, b] = line(at);
    const tip: Point = [a + Math.cos(turn) * grown, b + side * Math.sin(turn) * grown];
    const bend: Point = [a + Math.cos(turn * 0.5) * grown * 0.5, b + side * Math.sin(turn * 0.5) * grown * 0.62];
    g.beginPath();
    for (const point of [[a, b] as Point, bend, tip]) g.lineTo(...put(point));
    g.lineWidth = Math.max(1, 0.016 * cs);
    g.strokeStyle = INK;
    g.stroke();
  }
}

/** The outline of half a ball, in px around `x`, `y` on the board. */
interface Shape {
  x: number;
  y: number;
  /** Px per cell. */
  unit: number;
  /** Where it broke off, and the edge of that white face on the front. */
  rim: Point[];
  inner: Point[];
  outside: Point[];
  /** How wide the face is, in cells. */
  face: number;
  /** The snow on it: the ball it was, scaled. */
  skin: readonly [number, number];
  shadow: { width: number; feet: number; dx: number; dy: number };
}

/** Half a ball on its way to being a small one: `k` 0 is the half that broke off, 1 the round ball. */
function shapeOf(
  cs: number, { way, seat }: Breaking, torn: Drawn, half: Half, at: Drawn, side: 1 | -1, cut: readonly number[], since: number, k: number,
): Shape {
  const { dr: wr, dc: wc } = DIR_DELTA[half.way];
  const { dr, dc } = way;
  // 깨질 때는 눌려 있었다: 곧 제 모양으로 돌아온다.
  const springs = smooth(since / 0.32);
  const along = mix(dc ? torn.sx : torn.sy, 1, springs);
  const across = mix(dc ? torn.sy : torn.sx, 1, springs);
  // 때린 쪽부터 벌어진다. 처음에는 금이 벌어져 있던 만큼이다.
  const opens = 0.36 * smooth(since / 0.4) * (1 - 0.7 * k);
  const ajar = (AJAR / (2 * BIG)) * (1 - smooth(since / 0.34));
  const middle = 0.42 * BIG * across;
  const big = ([a, b]: Point): Point => {
    const x = a * along;
    const y = b * across - middle;
    return [x * Math.cos(opens) + y * Math.sin(opens), middle + y * Math.cos(opens) - x * Math.sin(opens) + (BIG - a) * ajar];
  };
  const round = (degrees: number): Point => [half.radius * Math.sin(degrees * (TAU / 360)), half.radius * Math.cos(degrees * (TAU / 360))];
  /** It is pressed when it bumps into something or lands. Before it eats a snowflake it is only smaller. */
  const press = half.radius > SMALL ? { x: 1, y: 1 } : { x: at.sx, y: at.sy };
  /** A point of the half, and where it is on the round ball. */
  const put = (from: Point, to: Point): Point => {
    const [a0, b0] = big(from);
    const [x0, y0] = [(a0 * dc + b0 * wc) * press.x, (a0 * dr + b0 * wr) * press.y];
    const [x1, y1] = [(to[0] * dc + to[1] * wc) * at.sx, (to[0] * dr + to[1] * wr) * at.sy];
    return [mix(x0, x1, k) * unit, mix(y0, y1, k) * unit];
  };
  const own = half.seat() ?? seat;
  const lands = half.blocked ? 1 : smooth(since / 0.8);
  const scale = mix(seat.scale, own.scale, lands);
  const unit = cs * scale;

  const rim: Point[] = [];
  const inner: Point[] = [];
  const face = 0.17 * smooth(since / 0.28) * (1 - k);
  for (let i = 0; i < CUT; i++) {
    const s = i / (CUT - 1);
    const b = side * cut[i];
    const a = i === 0 || i === CUT - 1 ? Math.sign(s - 0.5) * Math.sqrt(BIG ** 2 - b ** 2) : BIG * (2 * s - 1);
    const to = round(-108 - 144 * s);
    rim.push(put([a, b], to));
    inner.push(put([a * 0.97, side * cut[i] * 0.3 + face * (1 - (2 * s - 1) ** 2)], to));
  }
  const outside = Array.from({ length: ARC - 1 }, (_, i): Point => {
    const s = (i + 1) / ARC;
    return put([BIG * Math.cos(Math.PI * s), BIG * Math.sin(Math.PI * s)], round(108 - 216 * s));
  });
  return {
    x: (at.x + 0.5 + mix(seat.x, own.x, lands)) * cs, y: (at.y + 0.5 + mix(seat.y, own.y, lands)) * cs - at.lift * unit,
    unit, rim, inner, outside, face, skin: dc ? [along, across] : [across, along],
    shadow: { width: mix(0.3, half.radius * 2.1, k), feet: mix(BIG, half.radius * at.sy, k) - 0.0125, dx: wc * (1 - k) * 0.4 * BIG, dy: wr * (1 - k) * 0.3 * BIG },
  };
}

function drawHalf(g: CanvasRenderingContext2D, torn: Drawn, { radius }: Half, at: Drawn, shape: Shape, k: number): void {
  const { unit, rim, inner, outside, face, skin: [sx, sy], shadow: under } = shape;
  g.save();
  g.translate(shape.x, shape.y + at.lift * unit);
  shadow(g, unit, under.width, under.feet, at.lift, under.dx, under.dy);
  g.translate(0, -at.lift * unit);
  path(g, [...rim, ...outside]);
  g.save();
  g.clip();
  ball(g, unit, BIG, torn.x, torn.y, sx, sy);
  if (k > 0.3) {
    g.globalAlpha = smooth((k - 0.3) / 0.6);
    ball(g, unit, radius, at.x, at.y, at.sx, at.sy);
    g.globalAlpha = 1;
  }
  g.restore();
  // 갈라진 면: 겉보다 희고 고운 속눈.
  if (face > 0.004) {
    path(g, [...rim, ...[...inner].reverse()]);
    g.fillStyle = '#ffffff';
    g.fill();
    g.beginPath();
    for (const point of inner) g.lineTo(...point);
    g.lineWidth = Math.max(1, 0.02 * unit);
    g.strokeStyle = `rgba(116, 158, 214, ${0.95 * Math.min(1, face / 0.05)})`;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.stroke();
  }
  path(g, [...rim, ...outside]);
  outline(g, unit);
  g.restore();
}

/** The dark of the crack between the two halves that part. */
function gap(g: CanvasRenderingContext2D, a: Shape | null, b: Shape | null, dark: number): void {
  if (!a || !b) return;
  path(g, [...a.rim.map(([x, y]): Point => [a.x + x, a.y + y]), ...b.rim.map(([x, y]): Point => [b.x + x, b.y + y]).reverse()]);
  g.globalAlpha = dark;
  g.fillStyle = DARK;
  g.fill();
  g.globalAlpha = 1;
}

/** A small ball that is crushed: it breaks into lumps that fly off the wall, get round and crumble. */
function crushed({ way, bursts, seat, ball: at }: Breaking, cellSize: () => number, ticks: (now: number) => number) {
  const count = 6;
  const from = rand(0, TAU);
  // 가운데에서 갈라진 금: 옆 조각과 같은 선을 나눠 가진다.
  const heart: Point = [rand(-0.05, 0.05), rand(-0.05, 0.05)];
  const cracks = Array.from({ length: count }, (_, i) => {
    const angle = from + ((i + rand(-0.22, 0.22)) / count) * TAU;
    const half = rand(0.4, 0.62) * SMALL;
    return { angle, bend: [Math.cos(angle + rand(-0.35, 0.35)) * half, Math.sin(angle + rand(-0.35, 0.35)) * half] as Point };
  });
  const pieces = cracks.map(({ angle: a, bend }, i) => {
    const next = cracks[(i + 1) % count];
    const b = next.angle < a ? next.angle + TAU : next.angle;
    const shape: Point[] = [
      heart, bend, ...[0, 0.33, 0.67, 1].map((s): Point => [Math.cos(mix(a, b, s)) * SMALL, Math.sin(mix(a, b, s)) * SMALL]), next.bend,
    ];
    const middle: Point = [shape.reduce((sum, [x]) => sum + x, 0) / shape.length, shape.reduce((sum, [, y]) => sum + y, 0) / shape.length];
    const angle = Math.atan2(middle[1], middle[0]);
    const speed = rand(0.2, 0.38);
    const lump = rand(0.09, 0.135);
    return {
      shape: shape.map(([x, y]): Point => [x - middle[0], y - middle[1]]),
      /** The lump of snow that it is when it lands: a point for every corner. */
      lump: shape.map(([x, y]): Point => {
        const turn = Math.atan2(y - middle[1], x - middle[0]);
        const r = lump * rand(0.82, 1.15);
        return [Math.cos(turn) * r, Math.sin(turn) * r * 0.9];
      }),
      middle,
      goes: [Math.cos(angle) * speed - way.dc * rand(0.12, 0.3), Math.sin(angle) * speed * 0.8 - way.dr * rand(0.12, 0.3)] as Point,
      high: rand(0.16, 0.34), spin: rand(-1.8, 1.8), last: rand(2, 2.7),
    };
  });
  return (g: CanvasRenderingContext2D, now: number): boolean => {
    const since = ticks(now) - bursts;
    if (since < 0) return true;
    const torn = at(bursts);
    if (!torn) return false;
    const cs = cellSize();
    const unit = cs * seat.scale;
    const springs = smooth(since / 0.3);
    const [sx, sy] = [mix(torn.sx, 1, springs), mix(torn.sy, 1, springs)];
    const rounds = smooth(since / 0.75);
    let busy = false;
    for (const { shape, lump, middle, goes, high, spin, last } of pieces) {
      const k = since / last;
      if (k >= 1) continue;
      busy = true;
      // 바닥에 떨어질 때까지 날고, 떨어진 자리에서 스러진다.
      const u = Math.min(1, since / 1.5);
      const flown = 1 - (1 - u) ** 1.7;
      const up = 4 * u * (1 - u) * high;
      const scale = k > 0.7 ? 1 - ((k - 0.7) / 0.3) ** 2 : 1;
      const x = (torn.x + 0.5 + seat.x + middle[0] * sx + goes[0] * flown * 1.9) * cs;
      const y = (torn.y + 0.5 + seat.y + middle[1] * sy + goes[1] * flown * 1.9 + 0.1 * u) * cs;
      const points = shape.map(([px, py], i): Point => [mix(px * sx, lump[i][0], rounds) * unit, mix(py * sy, lump[i][1], rounds) * unit]);
      g.save();
      g.translate(x, y);
      shadow(g, unit, 0.2 * scale, 0.08, up, 0, 0);
      g.translate(0, -up * cs);
      g.rotate(spin * flown);
      g.scale(scale, scale);
      soft(g, points, 0.25 + 0.75 * rounds);
      g.save();
      g.clip();
      g.rotate(-spin * flown);
      // 뭉치마다 제 그늘이 있다.
      ball(g, unit, mix(SMALL, 0.13, rounds), torn.x + middle[0], torn.y + middle[1], 1, 1);
      g.restore();
      soft(g, points, 0.25 + 0.75 * rounds);
      outline(g, unit * mix(1, 0.72, rounds));
      g.restore();
    }
    return busy;
  };
}

/** A closed line with its corners rounded off, `k` of the way. */
function soft(g: CanvasRenderingContext2D, points: readonly Point[], k: number): void {
  const between = (a: Point, b: Point, s: number): Point => [mix(a[0], b[0], s), mix(a[1], b[1], s)];
  g.beginPath();
  points.forEach((point, i) => {
    const before = points[(i + points.length - 1) % points.length];
    const after = points[(i + 1) % points.length];
    g.lineTo(...between(point, before, k / 2));
    g.quadraticCurveTo(...point, ...between(point, after, k / 2));
  });
  g.closePath();
}

function path(g: CanvasRenderingContext2D, points: readonly Point[]): void {
  g.beginPath();
  for (const point of points) g.lineTo(...point);
  g.closePath();
}

/** The ink line around the snow, inside the current path. */
function outline(g: CanvasRenderingContext2D, unit: number): void {
  g.save();
  g.clip();
  g.lineWidth = 2 * Math.max(1, 0.024 * unit);
  g.lineJoin = 'round';
  g.strokeStyle = INK;
  g.stroke();
  g.restore();
}

/** The snow of a ball without its outline, around the origin; the same as Grid.css .ball-skin and .ball-shade. */
function ball(g: CanvasRenderingContext2D, unit: number, radius: number, x: number, y: number, sx: number, sy: number): void {
  const d = 2 * radius * unit;
  g.save();
  g.scale(sx, sy);
  g.translate(-d / 2, -d / 2);
  g.fillStyle = '#f1f7ff';
  g.fillRect(0, 0, d, d);
  const snow = grain(unit);
  const pattern = snow && g.createPattern(snow, 'repeat');
  if (pattern) {
    const k = (GRAIN * unit) / snow.width;
    pattern.setTransform(new DOMMatrix([k, 0, 0, k, x * ROLL * unit, y * ROLL * unit]));
    g.fillStyle = pattern;
    g.fillRect(0, 0, d, d);
  }
  const shade = (cx: number, cy: number, r: number, stops: readonly (readonly [number, string])[]) => {
    const fill = g.createRadialGradient(cx * d, cy * d, 0, cx * d, cy * d, r * d);
    for (const [at, color] of stops) fill.addColorStop(at, color);
    g.fillStyle = fill;
    g.fillRect(0, 0, d, d);
  };
  shade(0.36, 0.28, 0.9633, [[0.38, 'rgba(150, 184, 234, 0)'], [0.66, 'rgba(150, 184, 234, 0.55)'], [0.92, 'rgba(96, 136, 206, 0.8)'], [1, 'rgba(74, 112, 184, 0.85)']]);
  shade(0.6, 0.88, 1.0651, [[0, 'rgba(214, 234, 255, 0.55)'], [0.24, 'rgba(214, 234, 255, 0)']]);
  shade(0.33, 0.25, 1.0057, [[0, 'rgba(255, 255, 255, 1)'], [0.15, 'rgba(255, 255, 255, 0.6)'], [0.38, 'rgba(255, 255, 255, 0)']]);
  g.restore();
}

/** The shadow at the feet of a piece (Grid.css .obj-shadow). */
function shadow(g: CanvasRenderingContext2D, unit: number, width: number, feet: number, lift: number, dx: number, dy: number): void {
  const scale = Math.max(0, 1 - lift * 1.4);
  const r = (width / 2) * unit * scale;
  if (r <= 0) return;
  g.save();
  g.globalAlpha = Math.max(0, 1 - lift * 2.3);
  g.translate(dx * unit, (feet + dy) * unit);
  g.scale(1, 0.3);
  const fill = g.createRadialGradient(0, 0, 0, 0, 0, r);
  fill.addColorStop(0, 'rgba(20, 40, 80, 0.55)');
  fill.addColorStop(0.58, 'rgba(20, 40, 80, 0.34)');
  fill.addColorStop(1, 'rgba(20, 40, 80, 0)');
  g.fillStyle = fill;
  g.fillRect(-r, -r, r * 2, r * 2);
  g.restore();
}

let snowImage: HTMLImageElement | null = null;
let snowTile: HTMLCanvasElement | null = null;

/** The snow texture at the size it has on the board (drawn smaller in one step it would flicker). Null while it loads. */
function grain(unit: number): HTMLCanvasElement | null {
  if (!snowImage) {
    snowImage = new Image();
    snowImage.src = surface;
  }
  const side = Math.max(4, Math.round(GRAIN * unit * Math.min(2, window.devicePixelRatio || 1)));
  if (snowTile?.width === side) return snowTile;
  if (!snowImage.complete || !snowImage.naturalWidth) return null;
  snowTile = document.createElement('canvas');
  snowTile.width = side;
  snowTile.height = side;
  const g = snowTile.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(snowImage, 0, 0, side, side);
  return snowTile;
}
