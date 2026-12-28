// Board art (2026-12-23 redesign): sprites drawn once per object, shared by the play board,
// the editor palette and the hub thumbnails. Textures (floors, stone, snowball skin) are
// referenced from Grid.css.
import type { BodySkin, Direction, GameObject, Tile } from '../../../types';
import { buttonKind } from '../../../utils/buttonGroups';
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
import player from '../../../assets/board/player.webp';
import puddle from '../../../assets/board/puddle.svg';
import soul from '../../../assets/board/soul.webp';
import splat from '../../../assets/board/splat.svg';
import tree from '../../../assets/board/tree.webp';

export const ART = {
  crack, crackArmed, crackWarm, crate, drop, empty, fairy, flake, flakeMark, flakeRing, goal, goalLocked, hit,
  laser, laserDown, laserUp, player, puddle, soul, splat, tree,
} as const;

/** What a snowflake lies on. */
export type FlakePlace = 'ground' | 'button' | 'plate';
export const flakePlace = (tile: Tile): FlakePlace => (
  tile.isKeyTile || buttonKind(tile) ? 'button' : tile.isSoulSwap || tile.isGoal ? 'plate' : 'ground'
);
/**
 * On the goal or the soul plate only the arms are drawn: they reach past it and leave its middle free. On a button it is
 * the other way round: the border of a button tells its mass, so the whole flake lies in the middle (Grid.css .on-button).
 */
export const flakeSrc = (on: FlakePlace): string => (on === 'plate' ? ART.flakeRing : ART.flake);

// 그림마다 폭/높이 비율(자른 원본 그대로). 화면 크기는 칸 비율로 정한다(bodySize).
export const ASPECT = {
  player: 208 / 249,
  empty: 204 / 241,
  crate: 257 / 260,
  tree: 238 / 320,
  laser: 287 / 260,
  laserUp: 207 / 260,
  laserDown: 230 / 260,
} as const;

/**
 * How tall anything may be that can stand in the cell of a color wall, in cells. Everything stands in the middle of its cell, and
 * the opening of the wall leaves 12.9 of 40 on both sides of that, up or down, with arches on it or without (terrain.ts RIM).
 */
export const ROOMY = 0.64;

/** Width of a snowman's lower ball, in cells, by size — the same for a body with or without a soul. */
export function bodyWidth(size: number): number {
  return size <= 1 ? 0.36 : size === 2 ? 0.44 : 0.522;
}

/** How wide a character skin (SkinnedBody.tsx) is drawn for size 3, in cells: with its ears each is as tall as a snowman. */
export const SKIN_WIDE: Record<BodySkin, number> = { chiikawa: 0.72, hachiware: 0.66, usagi: 0.58 };

/** Diameter of a snowball, in cells. */
export function ballWidth(size: number): number {
  return size <= 1 ? 0.38 : 0.52;
}

export const CRATE_WIDTH = 0.57;
/** A tree never moves, so in a color wall (`framed`) it simply is a smaller tree. */
export const treeTall = (height: number, framed = false) => (height <= 1 ? 0.7 : height === 2 ? 0.79 : 0.87) * (framed ? ROOMY / 0.87 : 1);
export const laserTall = (dir: Direction) => (dir === 'left' || dir === 'right' ? 0.61 : 0.64);
export const laserWide = (dir: Direction) => laserTall(dir) * (dir === 'up' ? ASPECT.laserUp : dir === 'down' ? ASPECT.laserDown : ASPECT.laser);
/** Height of a snowman over the width of its lower ball. */
export const PLAYER_TALL = 1.022 / ASPECT.player;
export const EMPTY_TALL = 1.003 / ASPECT.empty;

/** How tall the drawing of a thing is, in cells. */
function tallness(obj: GameObject, framed: boolean): number {
  switch (obj.type) {
    case 'snowball': return ballWidth(obj.size);
    case 'player':
    case 'snowman':
      if (obj.skin) return ROOMY * bodyScale('snowman', obj.size);
      return bodyWidth(obj.size) * (obj.type === 'player' ? PLAYER_TALL : EMPTY_TALL);
    case 'block': return obj.triangleCorner ? 1 : CRATE_WIDTH / ASPECT.crate;
    case 'tree': return treeTall(obj.treeHeight ?? 1, framed);
    case 'laser': return laserTall(obj.laserDirection ?? 'right');
    default: return 1;
  }
}

/**
 * How far the feet of a thing are above the lower edge of its cell, in cells: it stands in the
 * middle of the cell, and one that is too tall for that starts just above the edge.
 */
export function footLine(obj: GameObject, framed = false): number {
  return Math.max(0.12, (1 - tallness(obj, framed)) / 2);
}

/** Width and height of the meltwater under a body, in cells. */
export function puddleSize(size: number): { width: number; height: number } {
  return size <= 1 ? { width: 0.54, height: 0.17 } : size === 2 ? { width: 0.63, height: 0.19 } : { width: 0.7, height: 0.2 };
}

/** How far that is above the lower edge of the cell, for a body whose feet are at `foot`. */
export const puddleLine = (foot: number, height: number): number => Math.max(0.195, foot - height * 0.35);

/** How big the drawing of a body is, relative to its size-3 (snowball: size-2) drawing. */
export function bodyScale(type: string, size: number): number {
  if (type === 'snowball') return ballWidth(size) / ballWidth(2);
  if (type === 'player' || type === 'snowman') return bodyWidth(size) / bodyWidth(3);
  return 1;
}
