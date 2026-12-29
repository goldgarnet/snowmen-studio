import type { Level } from '../../../types';

// 이웃 칸을 보고 땅·벽·구멍의 가장자리를 고른다(오토타일). 한 칸의 이웃 정보를 정수 하나로 묶어
// GridCell 의 memo 비교가 싸게 끝나게 한다.

/** Side bits, clockwise from the top. */
export const T = 1;
export const R = 2;
export const B = 4;
export const L = 8;

const SIDES = [
  { bit: T, dr: -1, dc: 0 },
  { bit: R, dr: 0, dc: 1 },
  { bit: B, dr: 1, dc: 0 },
  { bit: L, dr: 0, dc: -1 },
] as const;

/**
 * How far every wall stands up, in 40ths of a cell. Its foot is on the lower border of its cell, and its top is the whole square
 * of the cell, that much further up. So its top exactly hides the front of a wall behind it: there is no step, whatever is stacked.
 * It is this little because the top also hides the end of the cell behind it, and every cell must look the same size; that a
 * wall is high is told by its shade (WallShade.tsx).
 */
export const HIGH = 2;
/**
 * How wide the stone around the opening of a color wall is, in 40ths of a cell (hollow_mask.webp). The wall goes up by HIGH and
 * what is in its cell stays where it is, so whatever may be there has to fit into RIM … 40 - RIM - HIGH (assets.ts ROOMY).
 */
export const RIM = 4.6;
/** How far a stone wall stays away from an arch on its side, in % of a cell. */
export const ROOM = 6.5;
/** The same for a color wall, in 40ths of a cell: just enough to leave the colored line free, up or down. */
export const MAKE_ROOM = { [T]: 2.35, [R]: 0.5, [B]: 0.5, [L]: 0.5 };

export interface Surroundings {
  /** The neighbor is outside the board or removed ground. */
  out: number;
  /** The neighbor is not warm ground (walls and the outside never count as an edge). */
  warmEdge: number;
  /** The neighbor is not a hole. */
  holeEdge: number;
  /** The ground under a wall takes the look of the ground around it. */
  underWarm: boolean;
  /** An arch stands on that side: a wall in the cell makes room for it. */
  arch: number;
}

/** The sides of a cell on which an arch stands. It is kept in the cell below it or to the right of it. */
export function archSides(level: Level, row: number, col: number): number {
  const { tiles } = level;
  const land = (r: number, c: number) => !!tiles[r]?.[c] && !tiles[r][c].isVoid;
  if (!land(row, col)) return 0;
  return (land(row - 1, col) && tiles[row][col].edgeArchTop ? T : 0) | (land(row, col + 1) && tiles[row][col + 1].edgeArchLeft ? R : 0)
    | (land(row + 1, col) && tiles[row + 1][col].edgeArchTop ? B : 0) | (land(row, col - 1) && tiles[row][col].edgeArchLeft ? L : 0);
}

export function packSurroundings(level: Level): number[][] {
  const { width, height } = level;
  const land = (r: number, c: number) => r >= 0 && c >= 0 && r < height && c < width && !level.tiles[r][c].isVoid;
  const wallAt = (r: number, c: number) => land(r, c) && level.objects[r][c]?.type === 'wall';
  const packed: number[][] = [];
  for (let row = 0; row < height; row++) {
    const line: number[] = [];
    for (let col = 0; col < width; col++) {
      let bits = 0;
      for (const { bit, dr, dc } of SIDES) {
        const r = row + dr;
        const c = col + dc;
        const isLand = land(r, c);
        const isWall = isLand && wallAt(r, c);
        if (!isLand) bits |= bit;
        if (isLand && !isWall && !level.tiles[r][c].isWarm) bits |= bit << 4;
        if (!isLand || !level.tiles[r][c].isHole) bits |= bit << 8;
      }
      bits |= archSides(level, row, col) << 13;
      if (wallAt(row, col)) {
        let warm = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!land(row + dr, col + dc) || wallAt(row + dr, col + dc)) continue;
            warm += level.tiles[row + dr][col + dc].isWarm ? 1 : -1;
          }
        }
        if (warm > 0) bits |= 1 << 12;
      }
      line.push(bits);
    }
    packed.push(line);
  }
  return packed;
}

export interface SlabRun {
  row: number;
  from: number;
  to: number;
  /** The run ends at an outer corner on this side. */
  left: boolean;
  right: boolean;
}

/** Runs of cells with nothing below them: the board shows its front face there. */
export function slabRuns(packed: number[][], level: Level): SlabRun[] {
  const runs: SlabRun[] = [];
  packed.forEach((line, row) => {
    let run: SlabRun | null = null;
    line.forEach((bits, col) => {
      if (level.tiles[row][col].isVoid || !(bits & B)) { run = null; return; }
      if (!run) {
        run = { row, from: col, to: col, left: (bits & L) !== 0, right: false };
        runs.push(run);
      }
      run.to = col;
      run.right = (bits & R) !== 0;
    });
  });
  return runs;
}

export function unpackSurroundings(bits: number): Surroundings {
  return {
    out: bits & 15,
    warmEdge: (bits >> 4) & 15,
    holeEdge: (bits >> 8) & 15,
    underWarm: ((bits >> 12) & 1) === 1,
    arch: (bits >> 13) & 15,
  };
}

/** Class names for a set of sides: Grid.css draws an edge there. */
export function sideNames(mask: number, prefix = ''): string {
  return ['t', 'r', 'b', 'l'].filter((_, side) => mask & (1 << side)).map((name) => prefix + name).join(' ');
}

/** `border-radius` that rounds the corners whose two sides are both in `mask`. */
export function cornerRadius(mask: number, radius: number, otherMask = 0, otherRadius = 0): string | undefined {
  const at = (a: number, b: number) => (
    (mask & a) && (mask & b) ? radius : (otherMask & a) && (otherMask & b) ? otherRadius : 0
  );
  const tl = at(T, L);
  const tr = at(T, R);
  const br = at(B, R);
  const bl = at(B, L);
  return tl || tr || br || bl ? `${tl}px ${tr}px ${br}px ${bl}px` : undefined;
}

/**
 * Drawing order. Things stand on the ground, so a lower row is in front of a higher one:
 * every row gets ten levels and each thing of the row takes one of them.
 */
export function rowZ(row: number, level: number): number {
  return (row + 1) * 10 + level;
}
