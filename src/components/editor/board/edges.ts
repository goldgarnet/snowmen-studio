import type { Level } from '../../../types';

// Which line between two cells the mouse means, for the arch tools. Points are measured in cells from the top left
// corner of the board, so the answer is the same however small the cells are drawn.

/** The top or the left side of a cell. */
export interface Edge {
  row: number;
  col: number;
  side: 'top' | 'left';
}

export interface Point {
  x: number;
  y: number;
}

/** How far from a line it still counts. In the middle of a cell its four lines are all about as near. */
const REACH = 0.35;
/** Around a corner it would be a guess which of the lines that meet there is meant. */
const CORNER = 0.12;
/** While dragging: how near another line must be to change over to it, and how far past a corner the next edge begins. */
const DRAG_REACH = 0.25;
const DRAG_CORNER = 0.2;
/** The steps a drag is followed in: a fast mouse jumps over whole cells. */
const STEP = 0.2;

export const sameEdge = (a: Edge | null, b: Edge | null): boolean => (
  a === b || (!!a && !!b && a.row === b.row && a.col === b.col && a.side === b.side)
);

/** The edge, if there is ground on both sides of it. */
function between(level: Level, edge: Edge): Edge | null {
  const { row, col, side } = edge;
  const near = level.tiles[row]?.[col];
  const far = side === 'top' ? level.tiles[row - 1]?.[col] : level.tiles[row]?.[col - 1];
  return near && far && !near.isVoid && !far.isVoid ? edge : null;
}

/** The edge nearest to the mouse, how far away its line is, and whether an arch is on it. */
export function edgeNear(level: Level, { x, y }: Point): { edge: Edge; off: number; arch: boolean } | null {
  const row = Math.round(y);
  const col = Math.round(x);
  // The outside of the board has no edges.
  const toRow = row > 0 && row < level.height ? Math.abs(y - row) : Infinity;
  const toCol = col > 0 && col < level.width ? Math.abs(x - col) : Infinity;
  const off = Math.min(toRow, toCol);
  if (off > REACH || Math.max(toRow, toCol) < CORNER) return null;
  const edge = between(level, toRow <= toCol
    ? { row, col: Math.floor(x), side: 'top' }
    : { row: Math.floor(y), col, side: 'left' });
  if (!edge) return null;
  const tile = level.tiles[edge.row][edge.col];
  return { edge, off, arch: !!(edge.side === 'top' ? tile.edgeArchTop : tile.edgeArchLeft) };
}

/** The edge of the same line that lies beside the mouse. */
function onLine(level: Level, { side, row, col }: Edge, { x, y }: Point): Edge | null {
  const along = side === 'top' ? x : y;
  if (Math.abs(along - Math.round(along)) < DRAG_CORNER) return null;
  return between(level, side === 'top' ? { row, col: Math.floor(x), side } : { row: Math.floor(y), col, side });
}

/**
 * The edges a drag passes, in order; `last` is the one it has reached. The drag stays on its line until the mouse is
 * half a cell away from it, so a hand that wavers puts nothing on the lines it crosses.
 */
export function edgesAlong(level: Level, from: Point, to: Point, last: Edge): Edge[] {
  const passed: Edge[] = [];
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / STEP));
  let at = last;
  for (let step = 1; step <= steps; step++) {
    const point = { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps };
    let edge: Edge | null;
    if (Math.abs(at.side === 'top' ? point.y - at.row : point.x - at.col) < 0.5) {
      edge = onLine(level, at, point);
    } else {
      const near = edgeNear(level, point);
      edge = near && near.off <= DRAG_REACH ? near.edge : null;
    }
    if (!edge || sameEdge(edge, at)) continue;
    passed.push(edge);
    at = edge;
  }
  return passed;
}
