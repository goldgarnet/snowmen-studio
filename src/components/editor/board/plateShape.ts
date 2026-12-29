import type { Tile } from '../../../types';
import { wallKind } from '../../../utils/buttonGroups';
import { groove } from './groove';
import { B, HIGH, L, MAKE_ROOM, R, RIM, T } from './terrain';

// 버튼(board/Plate.tsx)이 칸에 놓이는 자리와 테두리의 길. 좌표는 한 칸 = 40.
// 버튼은 칸이 허락하는 만큼 크다(2026-12-29 팀 요청): 그래야 위에 무엇이 서도 테두리의 등이 물체 밖으로 다 보인다.

/** The face of a plate; its side shows a little further down (measures). */
export interface Face { left: number; top: number; right: number; bottom: number }

/** A plate alone in its cell. A narrow edge of the ground stays in sight: it says whether the cell is warm, cold or in the shade. */
export const FULL: Face = { left: 2.4, top: 2.2, right: 37.6, bottom: 35.8 };

const within = (a: Face, b: Partial<Face>): Face => ({
  left: Math.max(a.left, b.left ?? 0), top: Math.max(a.top, b.top ?? 0),
  right: Math.min(a.right, b.right ?? 40), bottom: Math.min(a.bottom, b.bottom ?? 40),
});

/** Whether whatever stands on it hides pieces of its border: the opening of a wall or a tunnel leaves no room for a plate of full size. */
export const isCramped = ({ top, bottom }: Face): boolean => bottom - top < 28;

/**
 * How thick everything on a plate is drawn. A small plate is the large one made smaller, never pressed flat, and in a cramped
 * cell its border is only a thin line: a thick one fills the little plate and looks squashed (2026-12-29 user request).
 */
export function measures(face: Face) {
  const k = Math.min(face.right - face.left, face.bottom - face.top) / (FULL.bottom - FULL.top);
  const thin = isCramped(face) ? k ** 2.6 : k;
  const lamp = 2.9 * thin;
  const bed = lamp + 1.5 * k;
  return { k, lamp, bed, core: 1.1 * thin, line: 1.2 * k, inset: bed / 2 + 0.3 * k, gap: 9 * k ** 1.3, corner: 7.5 * k, thick: 2 * k };
}

/** What a colored wall leaves free, up or down, with arches on it or without. */
function opening(arch: number): Face {
  const room = (side: keyof typeof MAKE_ROOM) => (arch & side ? MAKE_ROOM[side] : 0);
  const high = (RIM * (40 - room(T) - room(B))) / 40;
  const wide = (RIM * (40 - room(L) - room(R))) / 40;
  const air = 0.9;
  return {
    left: room(L) + wide + air, right: 40 - room(R) - wide - air,
    top: room(T) + high + air, bottom: 40 - room(B) - high - HIGH - air - 1.55,
  };
}

/** Where the plate of a button lies in its cell. */
export function plateFace(tile: Tile, arch: number): Face {
  let face = FULL;
  // The sign of an arch reaches into the cell: the lamps stay beside it.
  if (arch & T) face = within(face, { top: 4.9 });
  if (arch & B) face = within(face, { bottom: 33.7 });
  if (arch & L) face = within(face, { left: 3.1 });
  if (arch & R) face = within(face, { right: 36.9 });
  if (wallKind(tile)) face = within(face, opening(arch));
  // Between the sides of a tunnel (CellArt.tsx TunnelArt).
  if (tile.isRowArch) face = within(face, { left: 7.7, right: 32.3, top: 7 });
  if (tile.isColumnArch) face = within(face, { left: 7.3, right: 32.7, top: 11.3, bottom: 30.3 });
  // In the free part beside a corner wall.
  if (tile.triangle) {
    face = within(face, tile.triangle[1] === 'l' ? { left: 10.6, right: 38.4 } : { left: 1.6, right: 29.4 });
    face = within(face, tile.triangle[0] === 't' ? { top: 9.4 } : { bottom: 26.4 });
  }
  // Its shape is the same everywhere: as wide as it is tall, like the one alone in its cell.
  const [w, h] = [face.right - face.left, face.bottom - face.top];
  const most = (FULL.right - FULL.left) / (FULL.bottom - FULL.top);
  const [dx, dy] = [Math.max(0, w - h * most) / 2, Math.max(0, h - w) / 2];
  return { left: face.left + dx, right: face.right - dx, top: face.top + dy, bottom: face.bottom - dy };
}

/** A square in the middle of the face, `share` of it wide: left, top, width and height in % of the cell. */
export function middleOf(face: Face, share: number): { left: string; top: string; width: string; height: string } {
  const side = Math.min(face.right - face.left, face.bottom - face.top) * share;
  const percent = (n: number) => `${(n * 2.5).toFixed(2)}%`;
  return {
    left: percent((face.left + face.right - side) / 2), top: percent((face.top + face.bottom - side) / 2), width: percent(side), height: percent(side),
  };
}

const at = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;

/** The outline of the face. */
export function outline(face: Face, round: boolean): string {
  const { left, top, right, bottom } = face;
  if (round) {
    const [rx, ry, y] = [(right - left) / 2, (bottom - top) / 2, (top + bottom) / 2];
    return `M${at(left, y)}A${rx} ${ry} 0 0 1 ${at(right, y)}A${rx} ${ry} 0 0 1 ${at(left, y)}Z`;
  }
  const r = measures(face).corner;
  return `M${left + r} ${top}H${right - r}A${r} ${r} 0 0 1 ${right} ${top + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`;
}

/** An ellipse as pieces of one length, against the clock from its top. */
function arcs(cx: number, cy: number, rx: number, ry: number, count: number, gap: number): string[] {
  const point = (a: number) => at(cx - rx * Math.sin(a), cy - ry * Math.cos(a));
  if (count === 1) return [`M${point(0)}A${rx} ${ry} 0 0 0 ${point(Math.PI)}A${rx} ${ry} 0 0 0 ${point(0)}Z`];
  const STEPS = 360;
  const long = [0];
  for (let i = 1; i <= STEPS; i++) {
    const a = ((i - 0.5) / STEPS) * 2 * Math.PI;
    long.push(long[i - 1] + (Math.hypot(rx * Math.cos(a), ry * Math.sin(a)) * 2 * Math.PI) / STEPS);
  }
  /** The angle at which so much of the way is behind. */
  const angle = (d: number) => {
    const i = Math.min(STEPS, Math.max(1, long.findIndex((sum) => sum >= d)));
    return ((i - 1 + (d - long[i - 1]) / (long[i] - long[i - 1])) / STEPS) * 2 * Math.PI;
  };
  const share = long[STEPS] / count;
  return Array.from({ length: count }, (_, i) => (
    `M${point(angle(i * share + gap / 2))}A${rx} ${ry} 0 0 0 ${point(angle((i + 1) * share - gap / 2))}`
  ));
}

const known = new Map<string, string[]>();

/** The border of a plate, in as many pieces of one length as it needs mass, in the order in which they light up. */
export function lampPaths(face: Face, round: boolean, need: number): string[] {
  const { left, top, right, bottom } = face;
  const key = [round, need, left, top, right, bottom].join();
  let paths = known.get(key);
  if (!paths) {
    const { inset, gap, corner } = measures(face);
    paths = round
      ? arcs((left + right) / 2, (top + bottom) / 2, (right - left) / 2 - inset, (bottom - top) / 2 - inset, need, gap)
      : groove(left + inset, top + inset, right - inset, bottom - inset, Math.max(1, corner - inset), need, gap);
    known.set(key, paths);
  }
  return paths;
}

/** The same border, small and round, for the tag of a button that has no room around the thing on it. The drawing is 24 wide. */
export const tagLamps = (need: number): string[] => arcs(12, 12, 9.3, 9.3, need, 6.4);
