import type { Direction, GameObject, Level, Position } from '../../../types';
import { canMoveTo, getEdgeArchLevel, getNextPos, isClosedWallTile } from '../../../engine/helpers';
import { wallKind } from '../../../utils/buttonGroups';
import { TRI_DEFLECT } from '../../../engine/roll';
import { isInBounds } from '../../../utils/level';
import { ASPECT, CRATE_WIDTH, ballWidth, bodyWidth, laserWide, treeTall } from './assets';

// 구르던 눈덩이가 다음 틱에 무엇을 만나는지 미리 읽는다. 엔진(engine/roll.ts)은 그대로 두고 같은 규칙으로 판만 본다 —
// 공이 멈추기 전에 알아야 실제로 닿는 데까지 굴러가서 부딪힐 수 있다. test/editor 가 엔진과 견준다.

/** A snowball in the middle of a roll, where the last tick left it. */
export interface RollingBall {
  id: string;
  pos: Position;
  /** The way it came in. */
  dir: Direction;
}

export interface Meeting {
  /**
   * roll     nothing in the way, or lighter balls it takes along
   * stop     it runs into something that holds
   * handoff  resting balls of the same mass take its motion over
   */
  outcome: 'roll' | 'stop' | 'handoff';
  /** The way it goes on, turned by a mirror in its cell. */
  dir: Direction;
  /** How far it still rolls until it touches, in cells. When the ball in front of it stops too, that one may have moved on by then. */
  reach: number;
  /** The same if nothing moved. */
  touch: number;
  /** What it touches: an object, or null for the side of a cell (a closed wall, an arch, a corner wall, the edge of the board). */
  hit: GameObject | null;
  /** The balls that take the motion over (handoff), first the one that is hit. */
  row?: RollingBall[];
}

/** What stands behind the side of a cell that a ball runs into. */
export type Surface =
  | 'solid'   // stone, wood: snow sticks to it
  | 'snow'    // a snowball or a snowman
  | 'edge';   // the end of the board

/** What a thing touches when it can go no further that way. */
export function surfaceAhead(level: Level, at: Position, dir: Direction, hit: GameObject | null): Surface {
  if (hit) return hit.type === 'snowball' || hit.type === 'snowman' || hit.type === 'player' ? 'snow' : 'solid';
  const own = level.tiles[at.row][at.col];
  if (own.triangle || own.isColumnArch || own.isRowArch) return 'solid';
  const beyond = getNextPos(at, dir);
  return isInBounds(level, beyond) && !level.tiles[beyond.row][beyond.col].isVoid ? 'solid' : 'edge';
}

const cellKey = (pos: Position) => `${pos.row},${pos.col}`;

/** Half the width of a thing at the height of a snowball, in cells. `framed`: it stands in the cell of a color wall. */
export function halfWidth(obj: GameObject, framed = false): number {
  switch (obj.type) {
    case 'snowball': return ballWidth(obj.size) / 2;
    case 'snowman':
    case 'player': return bodyWidth(obj.size) / 2;
    case 'block': return CRATE_WIDTH / 2;
    case 'tree': return (treeTall(obj.treeHeight ?? 1, framed) * ASPECT.tree) / 2;
    case 'laser': return laserWide(obj.laserDirection ?? 'right') / 2;
    default: return 0.5;
  }
}

/** Whether the balls a player pushes roll on. They do when the player outweighs them all; everything else goes one cell. */
export function pushRolls(playerSize: number, pushed: { type: string; size: number }[]): boolean {
  return pushed.length > 0 && pushed.every(({ type }) => type === 'snowball')
    && pushed.reduce((sum, { size }) => sum + size, 0) < playerSize;
}

/** How far a body in a closed color wall can go in any direction, in cells. */
const SHUT_IN = 0.012;

/** How far a thing can go from the middle of its cell until it touches what is there, and what that is. */
export function touchAhead(level: Level, pos: Position, dir: Direction, self: GameObject): Pick<Meeting, 'reach' | 'hit'> {
  const border = 0.5 - halfWidth(self);
  if (!canMoveTo(level, pos, dir, self)) {
    // Shut in by a color wall it fills the opening nearly: it only gives a start, and never lies over the wall.
    if (isClosedWallTile(level, level.tiles[pos.row][pos.col])) return { reach: SHUT_IN, hit: null };
    return { reach: Math.max(0.02, border - (getEdgeArchLevel(level, pos, dir) > 0 ? 0.05 : 0)), hit: null };
  }
  const to = getNextPos(pos, dir);
  const hit = level.objects[to.row]?.[to.col] ?? null;
  return { reach: Math.max(0.02, hit ? border + 0.5 - halfWidth(hit, !!wallKind(level.tiles[to.row][to.col])) : border), hit };
}

/** The resting things in a row from `start` on; a corner wall turns the row like a mirror. */
function restingRow(level: Level, start: Position, dir: Direction): { pos: Position; dir: Direction; obj: GameObject }[] {
  const row: { pos: Position; dir: Direction; obj: GameObject }[] = [];
  const seen = new Set<string>();
  let pos = start;
  let heading = dir;
  while (isInBounds(level, pos) && !seen.has(cellKey(pos))) {
    const obj = level.objects[pos.row][pos.col];
    if (!obj) break;
    seen.add(cellKey(pos));
    heading = turn(level, pos, heading);
    row.push({ pos, dir: heading, obj });
    if (!canMoveTo(level, pos, heading, obj)) break;
    pos = getNextPos(pos, heading);
  }
  return row;
}

/** The way a ball leaves its cell: a corner wall in it turns the ball. */
export function turn(level: Level, pos: Position, dir: Direction): Direction {
  const triangle = level.tiles[pos.row][pos.col].triangle;
  return (triangle ? TRI_DEFLECT[triangle][dir] : undefined) ?? dir;
}

/** What every rolling ball meets on the next tick, by its id. */
export function meetings(level: Level, rolling: RollingBall[]): Map<string, Meeting> {
  const at = new Map(rolling.map((ball) => [cellKey(ball.pos), ball]));
  const heading = new Map(rolling.map((ball) => [ball.id, turn(level, ball.pos, ball.dir)]));
  const ahead = (ball: RollingBall) => getNextPos(ball.pos, heading.get(ball.id)!);
  const objectAt = (pos: Position) => level.objects[pos.row]?.[pos.col] ?? null;
  const follower = new Map<string, RollingBall>();
  for (const ball of rolling) {
    const front = at.get(cellKey(ahead(ball)));
    if (front && front !== ball) follower.set(front.id, ball);
  }
  const trainMass = (lead: RollingBall) => {
    const seen = new Set<string>();
    let mass = 0;
    for (let ball: RollingBall | undefined = lead; ball && !seen.has(ball.id); ball = follower.get(ball.id)) {
      seen.add(ball.id);
      mass += objectAt(ball.pos)?.size ?? 0;
    }
    return mass;
  };

  const found = new Map<string, Meeting>();
  const meet = (ball: RollingBall): Meeting => {
    const known = found.get(ball.id);
    if (known) return known;
    const dir = heading.get(ball.id)!;
    const self = objectAt(ball.pos);
    const { reach: touch, hit } = self ? touchAhead(level, ball.pos, dir, self) : { reach: 0, hit: null };
    const settle = (outcome: Meeting['outcome'], reach = 0, hit: GameObject | null = null, row?: RollingBall[]): Meeting => {
      const meeting = { outcome, dir, reach, touch, hit, row };
      found.set(ball.id, meeting);
      return meeting;
    };
    if (!self) return settle('roll');
    settle('stop', touch); // balls chasing each other in a ring all stop
    if (!canMoveTo(level, ball.pos, dir, self)) return settle('stop', touch);
    if (!hit) return settle('roll');
    const to = ahead(ball);
    const front = at.get(cellKey(to));
    if (front) {
      const next = meet(front);
      return next.outcome === 'roll' ? settle('roll') : settle('stop', touch + next.reach, hit);
    }
    if (hit.type === 'block' && hit.triangleCorner && !follower.has(ball.id)) {
      const out = TRI_DEFLECT[hit.triangleCorner][dir];
      const passes = out && canMoveTo(level, to, out, self) && !objectAt(getNextPos(to, out));
      return passes ? settle('roll') : settle('stop', touch, hit);
    }
    const row = restingRow(level, to, dir);
    if (!row.every(({ obj, pos }) => obj.type === 'snowball' && !at.has(cellKey(pos)))) return settle('stop', touch, hit);
    const mine = trainMass(ball);
    const theirs = row.reduce((sum, { obj }) => sum + obj.size, 0);
    if (theirs === mine) {
      return settle('handoff', touch, hit, row.map(({ pos, dir: way, obj }) => ({ id: obj.motionId ?? '', pos, dir: way })));
    }
    if (theirs > mine) return settle('stop', touch, hit);
    const last = row[row.length - 1];
    const beyond = getNextPos(last.pos, last.dir);
    const gives = row.every(({ pos, dir: way, obj }) => canMoveTo(level, pos, way, obj)) && isInBounds(level, beyond) && !objectAt(beyond);
    return gives ? settle('roll') : settle('stop', touch, hit);
  };
  for (const ball of rolling) meet(ball);
  return found;
}
