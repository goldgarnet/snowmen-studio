import { isLevelCleared, type TurnFrame, type TurnFramePhase } from '../../../engine/turn';
import { getNextPos } from '../../../engine/helpers';
import { TRI_DEFLECT } from '../../../engine/roll';
import type { Direction, GameObject, Level, Position } from '../../../types';
import { halfWidth, meetings, pushRolls, surfaceAhead, touchAhead, turn, type Meeting, type RollingBall, type Surface } from './collisions';
import { DIRECTIONS, DIR_DELTA, cellOf, directionOf, motionIdOf } from './motion';
import { perform } from './perform';

// 턴 하나의 악보 (2026-12-24 사용자 피드백 "밀 때 충돌이 너무 끊겨보여", "진짜 충돌해서 같이 움직이거나
// 멈추거나 한다는 느낌이 없어").
//
// 예전에는 엔진의 틱마다 애니메이션을 새로 걸었다 — 칸 경계마다 멎고, 부딪힘이 앞뒤 움직임과 따로 놀았다.
// 이제 턴이 시작될 때 엔진이 준 프레임을 모두 읽어, 물체마다 턴 전체의 움직임을 한 줄로 미리 계산한다.
//
//   score.ts       프레임에서 "누가 어느 칸을 지나 누구를 만나는가"를 읽는다(룰은 엔진이 이미 끝냈다)
//   perform.ts     그 만남 사이를 물리로 잇는다: 닿는 순간 앞의 것이 빠르기를 넘겨받고, 뒤의 것은 함께 가거나 멈춘다
//   poses.ts       거기에 몸짓(걸음 · 기댐 · 기우뚱)을 얹는다
//   conductor.ts   화면에서 연주한다
//
// 앞의 셋은 화면을 모른다. 단위: 시간은 틱(한 걸음 걷는 시간), 길이는 칸.

/** 공이 한 칸 구르는 데 걸리는 틱. 게임(snowmen_adventure)처럼 걸음보다 두 배 가까이 빠르다: 느리면 부딪혀도 튕기는 맛이 없다. */
const ROLL = 0.55;

/** What ends a stretch of movement. */
type Ending =
  | 'touch'    // it rolls on until it touches what stops it, then rolls back to the middle of its cell
  | 'settle'   // it comes to rest by itself: pushed one cell, or the level was cleared
  | 'fall'     // a hole
  | 'burn'     // a laser beam
  | 'merge'    // it becomes a snowman with the ball it touches
  | 'flat';    // it is pressed flat against what is behind it

export interface Run {
  /** Places on the way of the thing, by number: 0 is the cell where it starts the turn. */
  from: number;
  to: number;
  /** When it leaves `from` by the rules, and how long it then takes from one place to the next, in ticks. */
  start: number;
  takes: number;
  end: Ending;
  /** The way it leans at the end of a 'touch'. */
  over: Direction | null;
}

export interface Actor {
  id: string;
  type: GameObject['type'];
  /** The cells it passes, and the way from each one to the next. */
  cells: Position[];
  ways: Direction[];
  /** Half its width and its mass in each cell (a snowflake makes it grow on the way). */
  half: number[];
  mass: number[];
  runs: Run[];
  /**
   * whole   it is there from the start
   * half    half of a ball that splits: it comes to be when the ball breaks
   * ghost   a half that finds no way out on either side and comes back to the other one; never on the board
   * built   the snowman that two such halves become
   */
  part: 'whole' | 'half' | 'ghost' | 'built';
}

/** Two things that meet. */
export interface Link {
  rear: Actor;
  /** Null: something that does not give way at all. */
  front: Actor | null;
  /** The places where the two stand one cell apart. */
  rearAt: number;
  frontAt: number;
  /** The earliest time they can meet. */
  since: number;
  way: Direction;
  /**
   * carry    the two go on together, touching
   * launch   it leaves when it is touched, and what touched it stops
   * stop     it holds: what comes from behind bounces off
   */
  kind: 'carry' | 'launch' | 'stop';
  /** For `front: null`: how far from the middle of its cell the rear one touches. */
  reach: number;
  /** The name of what it touches there, when that can move: it may still be on its way to its cell from the turn before. */
  behind: string | null;
  surface: Surface;
}

export interface Shot {
  level: Level;
  phase: TurnFramePhase;
  /** When the board shows it, in ticks from the start of the turn. */
  at: number;
}

/** The player does not leave its cell: it walks into something, or strikes a ball that breaks. */
interface Jab {
  id: string;
  dir: Direction;
}

export interface TurnPlan {
  actors: Map<string, Actor>;
  links: Link[];
  jab: Jab | null;
  shots: Shot[];
  /** When the next turn may start. */
  end: number;
}

interface Seen {
  pos: Position;
  obj: GameObject;
}

const look = (level: Level): Map<string, Seen> => new Map(level.objects.flatMap((line, row) => line.flatMap((obj, col) => (
  obj ? [[motionIdOf(obj, row, col), { pos: { row, col }, obj }] as const] : []
))));
const nameOf = (obj: GameObject | null, { row, col }: Position) => obj && motionIdOf(obj, row, col);
const same = (a: Position, b: Position) => a.row === b.row && a.col === b.col;
const isHole = (level: Level, { row, col }: Position) => !!level.tiles[row]?.[col]?.isHole;
const last = <T>(list: readonly T[]): T => list[list.length - 1];
/** 예전 맵의 삼각 상자가 그리로 구르던 공을 꺾어 보내는 칸. */
const pastCrate = (level: Level, at: Position, way: Direction): Position | null => {
  const crate = level.objects[at.row]?.[at.col];
  const out = crate?.type === 'block' && crate.triangleCorner ? TRI_DEFLECT[crate.triangleCorner][way] : undefined;
  return out ? getNextPos(at, out) : null;
};

// ───────────────────────── 읽기 ─────────────────────────

/**
 * Reads a turn: `before` is the board it starts from, `frames` what the engine recorded, `dir` the
 * way the player was told to go.
 */
export function planTurn(before: Level, frames: readonly TurnFrame[], dir: Direction): TurnPlan {
  const actors = new Map<string, Actor>();
  const links: Link[] = [];
  const timeline: { level: Level; phase: TurnFramePhase; tick: number; takes: number; movers: string[]; waits: 'burst' | 'merge' | null }[] = [];
  let jab: Jab | null = null;

  const cast = (id: string, { pos, obj }: Seen, part: Actor['part'] = 'whole'): Actor => {
    const known = actors.get(id);
    if (known) return known;
    const actor: Actor = { id, type: obj.type, cells: [pos], ways: [], half: [halfWidth(obj)], mass: [obj.size], runs: [], part };
    actors.set(id, actor);
    return actor;
  };
  /** One more cell on the way of a thing, reached at `arrives`. */
  const go = (actor: Actor, way: Direction, to: Position, obj: GameObject, arrives: number, end: Ending, takes = 1) => {
    const from = actor.cells.length - 1;
    const run = actor.runs.at(-1);
    if (run && run.to === from && run.end === 'touch' && run.over === null && run.takes === takes
      && Math.abs(run.start + (from - run.from) * takes - (arrives - takes)) < 1e-6) {
      run.to = from + 1;
      run.end = end;
    } else {
      actor.runs.push({ from, to: from + 1, start: arrives - takes, takes, end, over: null });
    }
    actor.cells.push(to);
    actor.ways.push(way);
    actor.half.push(halfWidth(obj));
    actor.mass.push(obj.size);
  };
  const link = (rear: Actor, front: Actor | null, kind: Link['kind'], since: number, way: Direction, rest: Partial<Link> = {}) => {
    const made: Link = {
      rear, front, kind, since, way, rearAt: rear.cells.length - 1, frontAt: front ? front.cells.length - 1 : 0, reach: 0, behind: null, surface: 'snow', ...rest,
    };
    links.push(made);
    return made;
  };

  /** A ball splits, pressed `out`: each half goes to its side. One that is blocked there bumps into it and comes back. */
  const split = (ball: Actor, { pos, obj }: Seen, out: Direction, after: Map<string, Seen>) => {
    const made = [...after].filter(([id]) => !start.has(id));
    const stays = made.find(([, seen]) => same(seen.pos, pos));
    const joined = stays?.[1].obj.type === 'snowman';
    const { dr, dc } = DIR_DELTA[out];
    for (const way of DIRECTIONS.filter((side) => DIR_DELTA[side].dr * dr + DIR_DELTA[side].dc * dc === 0)) {
      const at = getNextPos(pos, way);
      const away = made.find(([, seen]) => same(seen.pos, at));
      if (!away && !stays) continue;
      const [id, seen] = away ?? stays!;
      // 작은 공이 되어 나간다. 눈꽃이 있는 칸에 내려앉으면 거기서 자란다(poses).
      const half = cast(away || !joined ? id : `${ball.id}/${way}`, { pos, obj: away || joined ? { ...obj, size: 1 } : seen.obj }, away || !joined ? 'half' : 'ghost');
      half.half[0] = halfWidth(obj); // 떨어져 나올 때는 큰 공의 바깥쪽 절반이다
      if (!away) {
        half.runs.push({ from: 0, to: 0, start: 0, takes: 1, end: 'touch', over: way });
        const beside = touchAhead(before, pos, way, obj);
        link(half, null, 'stop', 0, way, { reach: beside.reach, surface: surfaceAhead(before, pos, way, beside.hit) });
        continue;
      }
      go(half, way, at, seen.obj, 1, 'settle');
      // 나가는 자리에 있던 것을 한 칸 민다.
      const shoved = [...start].find(([, was]) => same(was.pos, at));
      const to = shoved && after.get(shoved[0]);
      if (!shoved || !to || same(to.pos, at)) continue;
      const moved = cast(shoved[0], shoved[1]);
      link(half, moved, 'launch', 0, way, { rearAt: 0 });
      go(moved, directionOf({ dr: to.pos.row - at.row, dc: to.pos.col - at.col }), to.pos, to.obj, 1, 'settle');
    }
    if (stays && joined) cast(stays[0], stays[1], 'built');
  };

  const start = look(before);
  const player = [...start].find(([, { obj }]) => obj.type === 'player');
  const first = frames.find((frame) => frame.phase === 'movement');
  if (!player) return { actors, links, jab, shots: frames.map(({ level, phase }) => ({ level, phase, at: 0 })), end: 0 };
  const [playerId, body] = player;

  // 플레이어가 제자리다: 막혔거나(프레임 없음), 앞의 공을 눌러 깼다·쪼갰다.
  const steps = first && look(first.level).get(playerId);
  if (!steps || same(steps.pos, body.pos)) {
    jab = { id: playerId, dir };
    const me = cast(playerId, body);
    const ahead = touchAhead(before, body.pos, dir, body.obj);
    const hitAt = getNextPos(body.pos, dir);
    const hit = ahead.hit ? { pos: hitAt, obj: ahead.hit } : null;
    const hitId = hit && motionIdOf(hit.obj, hitAt.row, hitAt.col);
    const broken = !!hit && !!first && hit.obj.type === 'snowball' && !look(first.level).has(hitId!);
    if (broken) {
      const ball = cast(hitId!, hit);
      link(me, ball, 'launch', 0, dir);
      const out = turn(before, hitAt, dir);
      const behind = touchAhead(before, hitAt, out, hit.obj);
      ball.runs.push({ from: 0, to: 0, start: 0, takes: 1, end: 'flat', over: out });
      link(ball, null, 'stop', 0, out, {
        reach: behind.reach, surface: surfaceAhead(before, hitAt, out, behind.hit), behind: nameOf(behind.hit, getNextPos(hitAt, out)),
      });
      if (hit.obj.size >= 2) split(ball, hit, out, look(first.level));
      timeline.push({ level: first.level, phase: 'movement', tick: 1, takes: 1, movers: [], waits: 'burst' });
    } else {
      const reach = Math.min(dir === 'down' ? 0.13 : 0.34, ahead.reach);
      const surface = surfaceAhead(before, body.pos, dir, ahead.hit);
      const ball = hit?.obj.type === 'snowball' && reach === ahead.reach ? cast(hitId!, hit) : null;
      link(me, ball, 'stop', 0, dir, { reach, surface, behind: ball ? null : nameOf(ahead.hit, hitAt) });
      me.runs.push({ from: 0, to: 0, start: 0, takes: 1, end: 'touch', over: dir });
    }
  }

  let time = 0; // 다음 프레임이 시작하는 때
  /** 플레이어가 제 칸에 닿는 때. 찬 공은 그보다 먼저 멀리 가 있다. */
  const arrived = () => Math.max(time, jab ? 0 : 1);
  let shown = before;
  let rolling: RollingBall[] = [];

  /** Every rolling ball that is stopped now, and by what. Returns the balls that take the motion over. */
  const stops = (level: Level, balls: RollingBall[], goesOn: boolean): { taken: RollingBall[]; reach: number } => {
    const met = meetings(level, balls);
    let taken: RollingBall[] = [];
    let reach = 0;
    const places = look(level);
    for (const { id } of balls) {
      const actor = cast(id, places.get(id)!);
      const meeting = met.get(id)!;
      if (meeting.outcome === 'roll' || (meeting.outcome === 'handoff' && !goesOn)) {
        // 갈 수 있는데 룰이 여기서 끝났다(클리어): 저절로 멈춘다.
        const run = actor.runs.at(-1);
        if (!goesOn && run) run.end = 'settle';
        continue;
      }
      arrest(level, places, actor, meeting);
      if (meeting.outcome === 'handoff') {
        taken = meeting.row ?? [];
        reach = meeting.reach;
      }
    }
    return { taken, reach };
  };
  const arrest = (level: Level, places: Map<string, Seen>, actor: Actor, meeting: Meeting) => {
    const at = actor.cells.length - 1;
    const run = actor.runs.at(-1);
    if (run && run.to === at && run.end === 'touch' && run.over === null) run.over = meeting.dir;
    else actor.runs.push({ from: at, to: at, start: time, takes: ROLL, end: 'touch', over: meeting.dir });
    const { hit, dir: way } = meeting;
    const ball = hit?.type === 'snowball' ? places.get(hit.motionId ?? '') : undefined;
    const surface = surfaceAhead(level, last(actor.cells), way, hit);
    if (!ball) {
      link(actor, null, 'stop', time, way, { reach: meeting.touch, surface, behind: nameOf(hit, getNextPos(last(actor.cells), way)) });
      return;
    }
    const front = cast(hit!.motionId!, ball);
    if (meeting.outcome === 'handoff') return; // 넘겨받는 공은 떠날 때 잇는다
    link(actor, front, 'stop', time, way, { surface });
    // 맞은 공이 저보다 가볍거나 같은데도 못 가면 그 뒤에 무언가 있다 — 거기까지 밀렸다 돌아온다.
    if (!front.runs.length) {
      const out = turn(level, ball.pos, way);
      const beyond = touchAhead(level, ball.pos, out, ball.obj);
      if (beyond.reach < 0.6) link(front, null, 'stop', time, out, { reach: beyond.reach, surface: 'snow' });
    }
  };

  for (let index = 0; index < frames.length; index++) {
    const { level, phase } = frames[index];
    const next = frames[index + 1];
    const goesOn = !!next && next.phase !== 'turn-end';

    if (phase === 'movement') {
      const was = look(shown);
      const now = look(level);
      const isFirst = level === first?.level;
      const occupant = new Map([...was].map(([id, { pos }]) => [cellOf(pos), id]));
      const leaves = (id: string) => { const to = now.get(id); return !to || !same(to.pos, was.get(id)!.pos); };
      // 움직이는 것마다 가는 쪽: 앞장선 것에서 시작해, 그 앞에 있다가 함께 떠나는 것으로 이어 간다.
      const ways = new Map<string, Direction>();
      const pushes: [string, string][] = [];
      const lead: [string, Direction][] = isFirst ? (jab ? [] : [[playerId, dir]]) : rolling.map((ball) => [ball.id, turn(shown, ball.pos, ball.dir)]);
      for (const [id, way] of lead) if (leaves(id)) ways.set(id, way);
      for (const [id, way] of ways) {
        const seen = was.get(id)!;
        const to = getNextPos(seen.pos, way);
        const ahead = occupant.get(cellOf(to));
        if (ahead === undefined || !leaves(ahead) || (was.get(ahead)!.obj.type === 'block' && was.get(ahead)!.obj.triangleCorner && !isFirst)) continue;
        const grown = level.objects[to.row][to.col];
        if (ways.has(ahead) || (grown?.type === 'snowman' && !was.has(motionIdOf(grown, to.row, to.col)))) continue; // 합쳐져 눈사람이 된다
        ways.set(ahead, was.get(ahead)!.obj.type === 'snowball' ? turn(shown, to, way) : way);
        pushes.push([id, ahead]);
      }

      const pushed = isFirst && !jab ? pushes.map(([, id]) => was.get(id)!.obj) : [];
      const rolls = !isFirst || pushRolls(body.obj.size, pushed);
      const takes = rolls ? ROLL : 1;
      const arrives = time + takes;
      const movers: string[] = [];
      let merges = false;
      for (const [rearId, frontId] of pushes) {
        const rear = cast(rearId, was.get(rearId)!);
        const front = cast(frontId, was.get(frontId)!);
        // 발로 찬 공만 저 혼자 앞서 간다. 나머지는 닿은 채로 함께 간다.
        link(rear, front, isFirst && rolls && rearId === playerId ? 'launch' : 'carry', time, ways.get(rearId)!);
      }
      for (const [id, way] of ways) {
        const actor = cast(id, was.get(id)!);
        const from = was.get(id)!.pos;
        const to = now.get(id);
        const beyond = getNextPos(from, way);
        const hole = [beyond, pastCrate(shown, beyond, way)].find((pos) => pos && isHole(level, pos));
        movers.push(id);
        if (to) {
          const jump = Math.abs(to.pos.row - from.row) + Math.abs(to.pos.col - from.col) !== 1;
          if (id === playerId) go(actor, way, to.pos, to.obj, time + 1, 'settle');
          else go(actor, way, to.pos, to.obj, arrives, rolls ? 'touch' : 'settle', takes);
          if (jump) last(actor.runs).over = null; // 예전 맵의 삼각 상자: 꺾여 나간 칸으로 바로
        } else if (hole) {
          go(actor, way, hole, was.get(id)!.obj, id === playerId ? time + 1 : arrives, 'fall', id === playerId ? 1 : takes);
        } else if (isFirst) {
          // 앞의 공과 합쳐져 눈사람이 된다: 닿을 때까지 굴러간다.
          const mate = occupant.get(cellOf(beyond));
          actor.runs.push({ from: 0, to: 0, start: 0, takes: 1, end: 'merge', over: way });
          if (mate !== undefined) link(actor, cast(mate, was.get(mate)!), 'stop', 0, way);
          merges = true;
        }
      }
      // 찬 공은 먼저 가 있다: 판은 공이 칸에 드는 때에 맞춘다(플레이어는 공이 있던 칸에 들어설 뿐이다).
      const timed = rolls ? movers.filter((id) => id !== playerId) : movers;
      if (!jab || !isFirst) timeline.push({ level, phase, tick: arrives, takes, movers: timed, waits: merges ? 'merge' : null });
      time = arrives;
      rolling = !rolls || (isFirst && jab) ? [] : [...ways].flatMap(([id, way]) => {
        const to = now.get(id);
        if (!to || to.obj.type !== 'snowball' || id === playerId) return [];
        const from = was.get(id)!.pos;
        const jump = Math.abs(to.pos.row - from.row) + Math.abs(to.pos.col - from.col) !== 1;
        return [{ id, pos: to.pos, dir: jump ? directionOf({ dr: to.pos.row - getNextPos(from, way).row, dc: to.pos.col - getNextPos(from, way).col }) : way }];
      });
    } else if (phase === 'resolved') {
      // 구멍에 빠진 것과 레이저에 닿은 것.
      const now = look(level);
      const was = look(shown);
      const gone = [...was].filter(([id]) => !now.has(id));
      for (const [id, { pos }] of gone) {
        const run = actors.get(id)?.runs.at(-1);
        if (run) run.end = isHole(level, pos) ? 'fall' : 'burn';
      }
      const movers = gone.map(([id]) => id);
      if (gone.length) timeline.push({ level, phase, tick: movers.includes(playerId) ? arrived() : time, takes: 1, movers, waits: null });
      rolling = rolling.filter(({ id }) => now.has(id));
      const { taken, reach } = stops(level, rolling, goesOn);
      if (next?.phase === 'impact') {
        time += reach * ROLL;
        rolling = taken;
      }
    } else if (phase === 'impact') {
      // 넘겨받은 공들이 떠난다. 바로 막혀 있으면 제자리에서 부딪히기만 한다.
      const lead = links.length;
      const places = look(level);
      const met = meetings(level, rolling);
      const giver = [...actors.values()].find((actor) => {
        const run = actor.runs.at(-1);
        return run?.end === 'touch' && run.over && rolling[0] && same(getNextPos(last(actor.cells), run.over), rolling[0].pos);
      });
      rolling.forEach((ball, place) => {
        const front = cast(ball.id, places.get(ball.id)!);
        const rear = place === 0 ? giver : actors.get(rolling[place - 1].id);
        if (rear) link(rear, front, place === 0 ? 'launch' : 'carry', time, place === 0 ? last(rear.runs).over! : rolling[place - 1].dir);
        const meeting = met.get(ball.id)!;
        if (meeting.outcome !== 'roll') arrest(level, places, front, meeting);
      });
      if (links.length === lead) continue;
      rolling = rolling.filter((ball) => met.get(ball.id)!.outcome === 'roll');
    } else {
      timeline.push({ level, phase, tick: arrived(), takes: 1, movers: [], waits: null });
    }
    shown = level;
  }

  // 화면을 언제 바꾸는가: 물체가 칸의 경계를 넘을 때 버튼이 눌리고 문이 열린다. 녹기는 다 도착한 다음이다.
  const plan: TurnPlan = { actors, links, jab, shots: [], end: arrived() };
  const played = perform(plan);
  let at = 0;
  for (const { level, phase, tick, takes, movers, waits } of timeline) {
    let when = tick;
    if (waits) when = played.moments.find(({ kind }) => kind === waits)?.at ?? tick;
    else if (phase === 'movement') when = Math.min(tick - 0.08, Math.max(tick - 0.5 * takes, ...movers.map((id) => played.crossing(id, tick - 0.5 * takes))));
    else if (phase === 'resolved') when = tick - 0.3;
    if (phase === 'turn-end' && isLevelCleared(level)) when = Math.min(tick + 1.2, Math.max(tick, played.still - 0.2));
    at = Math.max(at, when);
    plan.shots.push({ level, phase, at });
  }
  plan.end = Math.max(plan.end, at);
  return plan;
}
