import type { Direction, Level, Tile } from '../../../types';
import { isTriangleLegEdge } from '../../../engine/helpers';

const LASER_BLOCKERS = new Set(['wall', 'block', 'tree', 'laser']);
const DELTA: Record<Direction, [number, number]> = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] };

export interface Beam {
  row: number;
  col: number;
  dir: Direction;
  dx: number;
  dy: number;
  endRow: number;
  endCol: number;
  /** Something stops the beam there (it does not just run off the board). */
  stopped: boolean;
  cells: { row: number; col: number }[];
}

/** The beams of a board as the engine fires them. `closed` = a colored wall that is shut now. */
export function laserBeams(level: Level, closed: (tile: Tile) => boolean): Beam[] {
  const beams: Beam[] = [];
  const { width, height } = level;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const obj = level.objects[row]?.[col];
      if (!obj || obj.type !== 'laser') continue;
      // A laser trapped inside a closed partition cannot fire out of it (engine rule).
      if (closed(level.tiles[row][col])) continue;

      const dir = obj.laserDirection ?? 'right';
      const [dx, dy] = DELTA[dir] ?? DELTA.right;
      let cx = col + dx;
      let cy = row + dy;
      let endCol = col;
      let endRow = row;
      let stopped = false;
      const cells: Beam['cells'] = [];

      while (cx >= 0 && cy >= 0 && cx < width && cy < height) {
        // A solid triangle leg stops the beam like a wall (engine rule): before the cell when
        // it is met on a leg, at the far edge when the beam came in through an open edge.
        if (isTriangleLegEdge(level, { row: cy - dy, col: cx - dx }, dir)) { stopped = true; break; }
        // The beam flies over removed ground (engine rule). Don't move the end onto a void
        // cell, so a gap is bridged but a beam running out over trailing void stops at the
        // last real cell instead of being drawn across empty space.
        if (level.tiles[cy][cx].isVoid) { cx += dx; cy += dy; continue; }
        const hit = level.objects[cy][cx];
        if (hit && LASER_BLOCKERS.has(hit.type)) { stopped = true; break; }
        // A closed colored wall stops the beam BEFORE its cell, like a real wall.
        if (closed(level.tiles[cy][cx])) { stopped = true; break; }
        endCol = cx;
        endRow = cy;
        cells.push({ row: cy, col: cx });
        cx += dx;
        cy += dy;
      }

      if (cells.length > 0) beams.push({ row, col, dir, dx, dy, endRow, endCol, stopped, cells });
    }
  }
  return beams;
}
