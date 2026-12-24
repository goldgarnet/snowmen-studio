// Board art (2026-12-23 redesign): sprites drawn once per object, shared by the play board,
// the editor palette and the hub thumbnails. Textures (floors, stone, snowball skin) are
// referenced from Grid.css.
import type { Direction, GameObject } from '../../../types';
import crack from '../../../assets/board/crack.webp';
import crackArmed from '../../../assets/board/crack_armed.webp';
import crackWarm from '../../../assets/board/crack_warm.webp';
import crate from '../../../assets/board/crate.webp';
import drop from '../../../assets/board/drop.svg';
import empty from '../../../assets/board/empty.webp';
import fairy from '../../../assets/board/fairy.webp';
import flake from '../../../assets/board/flake.svg';
import flakeMark from '../../../assets/board/flake_mark.svg';
import flakeRing from '../../../assets/board/flake_ring.svg';
import goal from '../../../assets/board/goal.webp';
import goalLocked from '../../../assets/board/goal_locked.webp';
import hit from '../../../assets/board/hit.svg';
import laser from '../../../assets/board/laser.webp';
import laserDown from '../../../assets/board/laser_down.webp';
import laserUp from '../../../assets/board/laser_up.webp';
import plateGoal from '../../../assets/board/plate_goal.webp';
import hex0 from '../../../assets/board/plate_hex_0.webp';
import hex1 from '../../../assets/board/plate_hex_1.webp';
import hex2 from '../../../assets/board/plate_hex_2.webp';
import hex3 from '../../../assets/board/plate_hex_3.webp';
import hex4 from '../../../assets/board/plate_hex_4.webp';
import hex5 from '../../../assets/board/plate_hex_5.webp';
import hex6 from '../../../assets/board/plate_hex_6.webp';
import hex7 from '../../../assets/board/plate_hex_7.webp';
import round0 from '../../../assets/board/plate_round_0.webp';
import round1 from '../../../assets/board/plate_round_1.webp';
import round2 from '../../../assets/board/plate_round_2.webp';
import round3 from '../../../assets/board/plate_round_3.webp';
import round4 from '../../../assets/board/plate_round_4.webp';
import round5 from '../../../assets/board/plate_round_5.webp';
import round6 from '../../../assets/board/plate_round_6.webp';
import round7 from '../../../assets/board/plate_round_7.webp';
import player from '../../../assets/board/player.webp';
import puddle from '../../../assets/board/puddle.svg';
import soul from '../../../assets/board/soul.webp';
import splat from '../../../assets/board/splat.svg';
import tree from '../../../assets/board/tree.webp';

export const ART = {
  crack, crackArmed, crackWarm, crate, drop, empty, fairy, flake, flakeMark, flakeRing, goal, goalLocked, hit,
  laser, laserDown, laserUp, plateGoal, player, puddle, soul, splat, tree,
} as const;

/** AND (round) and OR (hexagon) plates, by the group color index in utils/buttonGroups.ts. */
export const PLATES: Record<'and' | 'or', readonly string[]> = {
  and: [round0, round1, round2, round3, round4, round5, round6, round7],
  or: [hex0, hex1, hex2, hex3, hex4, hex5, hex6, hex7],
};

// 그림마다 폭/높이 비율(자른 원본 그대로). 화면 크기는 칸 비율로 정한다(bodySize).
export const ASPECT = {
  player: 208 / 300,
  empty: 204 / 292,
  crate: 257 / 260,
  tree: 238 / 320,
  laser: 287 / 260,
  laserUp: 207 / 260,
  laserDown: 230 / 260,
} as const;

/** Width of a snowman's lower ball, in cells, by size — the same for a body with or without a soul. */
export function bodyWidth(size: number): number {
  return size <= 1 ? 0.46 : size === 2 ? 0.6 : 0.74;
}

/** Diameter of a snowball, in cells. */
export function ballWidth(size: number): number {
  return size <= 1 ? 0.46 : 0.7;
}

export const CRATE_WIDTH = 0.82;
export const treeTall = (height: number) => (height <= 1 ? 0.92 : height === 2 ? 1.06 : 1.18);
export const laserTall = (dir: Direction) => (dir === 'left' || dir === 'right' ? 0.8 : 0.84);
/** Height of a snowman over the width of its lower ball. */
export const PLAYER_TALL = 1.022 / ASPECT.player;
export const EMPTY_TALL = 1.003 / ASPECT.empty;

/** How tall the drawing of a thing is, in cells. */
function tallness(obj: GameObject): number {
  switch (obj.type) {
    case 'snowball': return ballWidth(obj.size);
    case 'player':
    case 'snowman':
      if (obj.skin) return 0.8 * bodyScale('snowman', obj.size);
      return bodyWidth(obj.size) * (obj.type === 'player' ? PLAYER_TALL : EMPTY_TALL);
    case 'block': return obj.triangleCorner ? 1 : CRATE_WIDTH / ASPECT.crate;
    case 'tree': return treeTall(obj.treeHeight ?? 1);
    case 'laser': return laserTall(obj.laserDirection ?? 'right');
    default: return 1;
  }
}

/**
 * How far the feet of a thing are above the lower edge of its cell, in cells: it stands in the
 * middle of the cell, and one that is too tall for that starts just above the edge.
 */
export function footLine(obj: GameObject): number {
  return Math.max(0.06, (1 - tallness(obj)) / 2);
}

/** Width and height of the meltwater under a body, in cells. */
export function puddleSize(size: number): { width: number; height: number } {
  return size <= 1 ? { width: 0.76, height: 0.25 } : size === 2 ? { width: 0.94, height: 0.29 } : { width: 1, height: 0.3 };
}

/** How big the drawing of a body is, relative to its size-3 (snowball: size-2) drawing. */
export function bodyScale(type: string, size: number): number {
  if (type === 'snowball') return ballWidth(size) / ballWidth(2);
  if (type === 'player' || type === 'snowman') return bodyWidth(size) / bodyWidth(3);
  return 1;
}
