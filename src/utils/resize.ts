import type { Level } from '../types';
import { createDefaultTile } from './level';

/** A copy of `level` with a new size: cells inside both sizes are kept, new cells are empty ground. */
export function resizeLevel(level: Level, width: number, height: number): Level {
  const resized: Level = {
    width,
    height,
    sunDirection: level.sunDirection,
    hasShadow: level.hasShadow,
    soulSwapEnabled: level.soulSwapEnabled,
    tiles: [],
    objects: [],
  };
  for (let r = 0; r < height; r++) {
    resized.tiles.push([]);
    resized.objects.push([]);
    for (let c = 0; c < width; c++) {
      const inside = r < level.height && c < level.width;
      const object = inside ? level.objects[r][c] : null;
      resized.tiles[r].push(inside ? { ...level.tiles[r][c] } : createDefaultTile());
      resized.objects[r].push(object ? { ...object } : null);
    }
  }
  return resized;
}

/** One visit to a size field: the board as it was before typing, and the last resize of it. */
export interface ResizeSession {
  base: Level;
  result: Level;
}

/**
 * The next resize while a size field is being edited. Every value is applied to the board
 * from before the typing began, so passing through "1" on the way to "12" loses nothing.
 * If the board was changed in between (an edit, an undo), it starts over from that board.
 */
export function continueResize(
  session: ResizeSession | null, level: Level, width: number, height: number,
): ResizeSession {
  const base = session?.result === level ? session.base : level;
  return { base, result: resizeLevel(base, width, height) };
}
