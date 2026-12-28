import type { Level, Tile } from '../types';

// Button groups (2026-12-21 user request). A group is a rule plus a color:
//   and = the isYellowButton / isYellowWall cells: ALL its buttons open its walls (a triangle)
//   or  = the isRedButton / isRedWall cells:       ANY of its buttons opens its walls (a dot)
// The field names keep the color each rule had when it had only one group. A tile without
// a color belongs to that first group, so older maps read — and encode — exactly as before.
export type GroupKind = 'and' | 'or';

/** Index = the 3-bit color in the map code: never reorder or remove, only fill or add. */
export const GROUP_COLOR_NAMES = ['노랑', '빨강', '남색', '주황', '분홍', '청록', '보라', '하양'] as const;
export const GROUP_COLOR_COUNT = GROUP_COLOR_NAMES.length;
export const DEFAULT_COLOR: Record<GroupKind, number> = { and: 0, or: 1 };

function colorOr(value: number | undefined, kind: GroupKind): number {
  return value !== undefined && Number.isInteger(value) && value >= 0 && value < GROUP_COLOR_COUNT
    ? value : DEFAULT_COLOR[kind];
}

export const buttonColor = (tile: Tile, kind: GroupKind): number => colorOr(tile.buttonColor, kind);
export const wallColor = (tile: Tile, kind: GroupKind): number => colorOr(tile.wallColor, kind);

/** The value to store on a tile: the rule's first color is stored as "no color". */
export const storedColor = (color: number, kind: GroupKind): number | undefined =>
  (color === DEFAULT_COLOR[kind] ? undefined : color);

export const buttonKind = (tile: Tile): GroupKind | null =>
  (tile.isYellowButton ? 'and' : tile.isRedButton ? 'or' : null);
export const wallKind = (tile: Tile): GroupKind | null =>
  (tile.isYellowWall ? 'and' : tile.isRedWall ? 'or' : null);

export type GroupColors = Record<GroupKind, number[]>;

/** How many buttons and walls of this group the map has. */
export function countGroup(level: Level, kind: GroupKind, color: number): { buttons: number; walls: number } {
  let buttons = 0;
  let walls = 0;
  for (const row of level.tiles) {
    for (const tile of row) {
      if (tile.isVoid) continue;
      if (buttonKind(tile) === kind && buttonColor(tile, kind) === color) buttons += 1;
      if (wallKind(tile) === kind && wallColor(tile, kind) === color) walls += 1;
    }
  }
  return { buttons, walls };
}

/** For a wall tile: how many buttons its group has, and how many of them are pressed. */
export function groupProgress(level: Level, isPressed: (level: Level, row: number, col: number) => boolean): (tile: Tile) => { total: number; pressed: number } {
  const count: Record<GroupKind, { total: number; pressed: number }[]> = { and: [], or: [] };
  level.tiles.forEach((line, row) => line.forEach((tile, col) => {
    const kind = tile.isVoid ? null : buttonKind(tile);
    if (!kind) return;
    const group = (count[kind][buttonColor(tile, kind)] ??= { total: 0, pressed: 0 });
    group.total += 1;
    if (isPressed(level, row, col)) group.pressed += 1;
  }));
  const none = { total: 0, pressed: 0 };
  return (tile) => {
    const kind = wallKind(tile);
    return (kind && count[kind][wallColor(tile, kind)]) || none;
  };
}

/**
 * The groups the editor offers: those on the map plus `empty` ones the author has added but
 * not painted yet. Each rule always has at least one. An empty group gives way when its
 * color turns up under the other rule (e.g. after an undo).
 */
export function listGroups(level: Level, empty: GroupColors): GroupColors {
  const used: Record<GroupKind, Set<number>> = { and: new Set(), or: new Set() };
  for (const row of level.tiles) {
    for (const tile of row) {
      if (tile.isVoid) continue;
      const button = buttonKind(tile);
      const wall = wallKind(tile);
      if (button) used[button].add(buttonColor(tile, button));
      if (wall) used[wall].add(wallColor(tile, wall));
    }
  }
  const and = new Set([...used.and, ...empty.and.filter((color) => !used.or.has(color))]);
  const or = new Set([...used.or, ...empty.or.filter((color) => !and.has(color))]);
  if (and.size === 0) and.add(freeColor([...or], DEFAULT_COLOR.and) ?? DEFAULT_COLOR.and);
  if (or.size === 0) or.add(freeColor([...and], DEFAULT_COLOR.or) ?? DEFAULT_COLOR.or);
  const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);
  return { and: sorted(and), or: sorted(or) };
}

/** `preferred` if it is free, else the first unused color; null when all are taken. */
export function freeColor(taken: number[], preferred = 0): number | null {
  if (!taken.includes(preferred)) return preferred;
  for (let color = 0; color < GROUP_COLOR_COUNT; color++) if (!taken.includes(color)) return color;
  return null;
}

export const swapColor = (color: number, a: number, b: number): number =>
  (color === a ? b : color === b ? a : color);

/**
 * Give the group colored `a` the color `b`. When `b` belongs to another group, the two trade
 * colors, so no two groups ever merge. Mutates `level`; returns whether any tile changed.
 */
export function swapGroupColors(level: Level, a: number, b: number): boolean {
  let changed = false;
  for (const row of level.tiles) {
    for (const tile of row) {
      const button = buttonKind(tile);
      if (button) {
        const from = buttonColor(tile, button);
        const to = swapColor(from, a, b);
        if (to !== from) { tile.buttonColor = storedColor(to, button); changed = true; }
      }
      const wall = wallKind(tile);
      if (wall) {
        const from = wallColor(tile, wall);
        const to = swapColor(from, a, b);
        if (to !== from) { tile.wallColor = storedColor(to, wall); changed = true; }
      }
    }
  }
  return changed;
}
