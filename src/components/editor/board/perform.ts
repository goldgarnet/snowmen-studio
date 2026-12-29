import type { Direction, GameObject } from '../../../types';
import { ballWidth } from './assets';
import type { Surface } from './collisions';
import { DIR_DELTA, type Shift } from './motion';
import { LEAP, pose } from './poses';
import type { Actor, Link, Run, TurnPlan } from './score';
import { FLATTEST, GROWTH, isPosed, joinOn, type Motion, type Track } from './track';

// 악보의 만남 사이를 물리로 잇는다(score.ts 의 머리말). 룰은 다시 판정하지 않는다: 무엇이 떠나고 무엇이 버티는지는
// 악보에 적혀 있고, 여기서는 언제 닿아 얼마나 빨리 가고 얼마나 눌리는지만 정한다. 모든 것은 정확히 제 칸에서 멎는다.

/** The time between two samples, in ticks. */
const STEP = 1 / 48;

/** 플레이어는 룰보다 이만큼(틱) 뒤에서 걷는다: 다음 턴이 조금 늦게 이어져도 아직 걷는 중이라 칸마다 멎지 않는다. */
const BEHIND = 0.26;

/** 공이 룰보다 늦게 떠난 만큼을 따라잡는 정도. 클수록 세게 떠나 금세 구르는 빠르기로 잦아든다. */
const KICKED = 0.7; // 플레이어가 찼다
const STRUCK = 0.3; // 구르던 공에 맞았다
/** 마찰: 클수록 빨리 선다. */
const FRICTION = {
  loose: 2.4,   // 구르던 공이 저절로 선다
  slid: 1.6,    // 한 칸 밀린 것
  freed: 0.5,   // 밀던 것이 멈춰, 공이 남은 길을 저 혼자 굴러간다
  scrape: 1,    // 상자·눈사람이 그렇게 간다
  foot: 3.3,    // 걸음을 멈춘다
  back: 1.7,    // 부딪힌 플레이어가 물러선다
  half: 1.9,    // 쪼개진 반쪽: 세게 떨어져 나와 금세 선다
} as const;
/** 튕긴 공이 제자리까지 물러나는 시간. 튕기는 순간이 가장 빠르고, 서서히 선다. */
const REBOUND = 1.05;
/**
 * 닿아 있는 시간: 이 동안 빠르기가 넘어간다. 화면의 한 장(16 ms, 약 0.1틱) 남짓이라 '탁' 하고 바뀐다 — 길면 젤리처럼
 * 눌렸다 놓여서 부딪힌 것 같지 않다. 눈과 눈은 세게 부딪힐수록 짧다.
 */
const SOFT = 0.22; // 눈과 눈
const FIRM = 0.2;  // 밀려 가는 상자·눈사람
const HARD = 0.11; // 벽, 플레이어의 몸
const FOOT = 0.12; // 플레이어가 공을 찰 때
/** 공이 눌리기 시작해서 깨질 때까지: 작은 공은 바스러지고, 큰 공은 그동안 금이 간다. */
const YIELD = { small: 0.28, big: 0.44 } as const;
/** 제 칸에서 이보다 멀면 판이 턴을 건너뛴 것이다. 쉬지 않고 밀리는 줄은 바짝 붙어 맨 앞이 1.7칸까지 뒤처진다. */
const FAR = 2.2;

export interface Moment {
  at: number;
  /**
   * step    the player sets off
   * kick    the player sets a ball rolling, or strikes one
   * lean    the player starts to push something heavy
   * bump    the player walks into something that holds
   * hit     a rolling ball hits a ball that leaves or gives way
   * crash   a rolling ball hits something that holds
   * splat   a ball is thrown against what is behind it
   * crack   a crack starts to run through a big ball
   * burst   a ball breaks
   * merge   two balls become a snowman
   * join    the two halves of a ball that find no way out become a snowman
   * turn    a rolling ball turns at a corner wall
   * fall    a thing is over a hole
   * land    half of a split ball comes down in its cell
   */
  kind: 'step' | 'kick' | 'lean' | 'bump' | 'hit' | 'crash' | 'splat' | 'crack' | 'burst' | 'merge' | 'join' | 'turn' | 'fall' | 'land';
  id: string;
  /** What it touches, when that is a thing that can move. */
  other: string | null;
  /** The point where they touch, in cells from the top left corner of the board. */
  x: number;
  y: number;
  way: Shift;
  /** How fast the two came together, and the mass that came. */
  speed: number;
  mass: number;
  surface: Surface;
  /** The two go on together from here. When a ball breaks: some of it stays in this cell. */
  together: boolean;
}

export interface Performance {
  tracks: Map<string, Track>;
  moments: Moment[];
  /** Everything stands still from here on. */
  still: number;
  /** When a thing crosses the border into a cell it reaches at about `tick + 0.5`. */
  crossing: (id: string, tick: number) => number;
}

type Mode =
  | 'rest'
  | 'fly'      // it is still on its way to what stopped it in the turn before
  | 'lunge'    // the player runs up to something
  | 'run'      // it keeps to the ticks of the rules
  | 'carried'  // it is pushed along, touching what is behind it
  | 'glide'    // friction brings it to its goal
  | 'shove'    // hit again while it was stopping
  | 'spring';  // too heavy to leave: it gives a little

interface Body {
  actor: Actor;
  q: number;
  v: number;
  mode: Mode;
  run: Run | null;
  hurry: number;
  slow: number;
  /** The place where it ends up. */
  goal: number;
  /** Where a 'glide' comes to rest: the goal, or further on when it is pressed flat. */
  aim: number;
  /** What pushes it along ('carried'). */
  by: Link | null;
  pull: number;
  /** The player walks or pushes: a little behind the rules, so that the next turn finds it still going. */
  eases: boolean;
  /** Beyond its goal it moves this way. */
  over: Direction | null;
  /** The line it is on when the turn does not say (yet) where it goes. */
  line: Direction;
  /**
   * The speed changes from `v` to the one of the mode within `time`. It is lower by `dip` halfway, or, with `rest`,
   * the thing stands still at that part of the time.
   */
  ramp: { v: number; at: number; time: number; dip: number; rest: number } | null;
  /** How far it is pressed in, on the side it goes to and on the side it comes from. */
  front: number;
  back: number;
  /** How much more than that it gives, when only that side is pressed: its other side runs on into it. */
  frontPile: number;
  backPile: number;
  /** The player gives way to what it pushes; when that is gone it comes back out of it bit by bit. */
  press: number;
  drift: { x: number; y: number; time: number };
  alive: boolean;
  bornAt: number;
  /** A ball that is pressed flat holds until then. */
  yieldsAt: number;
  /** It came to a snowflake: when, and half its width before that. */
  ate: { at: number; half: number } | null;
  /** What it was doing when this turn took it over. */
  was: Motion | null;
  samples: { x: number; y: number; sx: number; sy: number; heldX: number; heldY: number }[];
}

const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Plays a turn from where everything is now. When the turn is `late` it began that many ticks ago by the clock: things
 * go on from where they are, and catch up. `now` tells what a thing is doing now, or `later` ticks from now if this turn
 * leaves it alone.
 */
export function perform(plan: TurnPlan, now: (id: string, later?: number) => Motion | null = () => null, late = 0): Performance {
  const bodies = new Map<string, Body>();
  const moments: Moment[] = [];
  const crossings = new Map<string, { q: number; at: number }[]>();

  for (const actor of plan.actors.values()) {
    const line = actor.ways[0] ?? actor.runs[0]?.over ?? plan.links.find(({ front }) => front === actor)?.way ?? plan.jab?.dir ?? 'right';
    const body: Body = {
      actor, line, q: 0, v: 0, mode: 'rest', run: null, hurry: STRUCK, slow: 1, goal: 0, aim: 0, by: null, pull: 0, over: null, ramp: null,
      eases: false, front: 0, back: 0, frontPile: 1, backPile: 1, press: 0, drift: { x: 0, y: 0, time: 1 }, alive: actor.part === 'whole', bornAt: late,
      yieldsAt: 0, ate: null, was: null, samples: [],
    };
    bodies.set(actor.id, body);
    const was = body.alive ? now(actor.id) : null;
    if (!was || Math.abs(was.is.x) + Math.abs(was.is.y) > FAR) continue;
    body.was = was;
    // 앞 턴의 움직임이 아직 남아 있다: 가는 쪽으로는 이어서 움직이고, 옆으로 벗어난 만큼은 스며들듯 없앤다.
    const at = { x: was.is.x + was.held.x, y: was.is.y + was.held.y };
    const { dr, dc } = DIR_DELTA[line];
    // 이번 턴에 앞을 막는 것 너머로는 못 간다: 그만큼 더 나가 있었으면 그것도 스며들듯 물러난다.
    const wall = plan.links.find((link) => link.rear === actor && !link.front && link.rearAt === 0);
    body.q = Math.min(at.x * dc + at.y * dr, wall?.reach ?? Infinity);
    body.v = was.goes.x * dc + was.goes.y * dr;
    const side = { x: at.x - body.q * dc, y: at.y - body.q * dr };
    const away = Math.hypot(side.x, side.y);
    const speed = Math.hypot(was.goes.x - body.v * dc, was.goes.y - body.v * dr);
    body.drift = { ...side, time: away > 0 ? clamp((2 * away) / Math.max(0.3, speed), 0.3, 1.4) : 1 };
    // 앞 턴에 밀렸어야 하는데 아직 닿지 않았다: 이번에 밀어 줄 것이 와서 닿을 때까지 기다린다.
    const waits = body.q < 0 && Math.abs(body.v) < 0.05 && plan.links.some(({ front, frontAt, kind }) => front === actor && frontAt === 0 && kind !== 'stop');
    // 앞 턴에 구르던 공이 아직 부딪히지 않았다: 가던 대로 가서 부딪힌다. 이번 턴에 할 일은 그다음이다.
    const ahead = actor.type === 'snowball' && plan.links.some(({ rear, rearAt, kind }) => rear === actor && rearAt === 0 && kind === 'stop');
    if (ahead && body.v > (body.q > 0 ? 0.3 : 1.2)) {
      body.mode = 'fly';
    } else if (Math.abs(body.q) > 0.004 && !waits) {
      glide(body, 0, 0.4, true);
      ramp(body, late, 0.3);
    }
  }

  const bodyOf = (actor: Actor) => bodies.get(actor.id)!;
  const isMe = (body: Body) => body.actor.type === 'player';
  const heading = (body: Body): Direction => {
    const at = Math.floor(body.q + 1e-6);
    return (body.over && body.q >= body.goal - 1e-6 ? body.over : body.actor.ways[clamp(at, 0, body.actor.ways.length - 1)])
      ?? body.over ?? body.line;
  };
  /** Now, in ticks of the turn. */
  let clock = late;
  /** 눈꽃을 먹으면 그림이 자라는 만큼만 넓어진다(gridFx eat 과 같은 때) — 그래야 그려진 몸이 닿는 데서 닿는다. */
  const halfAt = (body: Body) => {
    const half = body.actor.half[clamp(Math.round(body.q), 0, body.actor.half.length - 1)];
    return body.ate ? body.ate.half + (half - body.ate.half) * smooth((clock - body.ate.at - GROWTH.after) / GROWTH.takes) : half;
  };
  const massAt = (body: Body) => body.actor.mass[clamp(Math.round(body.q), 0, body.actor.mass.length - 1)];
  /** What is left of the way by which it was beside its line when the turn began. */
  const fade = (body: Body) => (clock - body.bornAt >= body.drift.time ? 0 : (1 - (clock - body.bornAt) / body.drift.time) ** 2);
  const along = ({ x, y }: { x: number; y: number }, way: Direction) => x * DIR_DELTA[way].dc + y * DIR_DELTA[way].dr;
  /** How deep the two of a link are pressed into each other. */
  const overlapOf = (link: Link, rear: Body, front: Body | null) => {
    if (front && !(link.reach > 0)) {
      return halfAt(rear) + halfAt(front) - (1 + front.q + along(front.drift, link.way) * fade(front) - link.frontAt - (rear.q - link.rearAt));
    }
    // 앞에 선 것이 앞 턴에 밀려 아직 제 칸으로 오는 중이면, 지금 있는 자리에서 닿는다.
    const there = link.behind && !bodies.has(link.behind) ? now(link.behind, clock - late) : null;
    const short = there ? clamp(along(there.is, link.way), -link.reach, 0) : 0;
    return rear.q - link.rearAt - link.reach - short - rear.actor.half[link.rearAt] + halfAt(rear);
  };

  // ── 빠르기 ──
  function ramp(body: Body, at: number, time: number, dip = 0, rest = 0): void {
    body.ramp = { v: body.v, at, time, dip, rest };
  }
  /** Friction alone brings it to `aim`. */
  function glide(body: Body, aim: number, slow: number, keep = false): void {
    const rest = aim - body.q;
    body.mode = 'glide';
    body.by = null;
    body.aim = aim;
    // 이미 그쪽으로 가고 있으면 지금 빠르기에서 바로 줄어들기 시작한다.
    body.slow = keep && body.v * rest > 0 && Math.abs(body.v) > 0.15 ? clamp((body.v * body.v) / (2 * Math.abs(rest)), 0.2, 8) : slow;
  }
  function wanted(body: Body, t: number): number {
    switch (body.mode) {
      case 'rest': return 0;
      case 'lunge': return clamp(body.v + body.pull * STEP, 0.6, Math.max(LUNGE, body.v));
      case 'shove': return body.pull;
      case 'glide': {
        const rest = body.aim - body.q;
        return Math.sign(rest) * Math.sqrt(2 * body.slow * Math.abs(rest));
      }
      case 'carried': {
        const rear = bodyOf(body.by!.rear);
        return rear.v + (isMe(rear) ? 3 : 7) * (overlapOf(body.by!, rear, body) - 0.03);
      }
      case 'run': {
        const run = body.run!;
        const usual = 1 / run.takes;
        const lag = run.from + (t - run.start) * usual - body.q - (isMe(body) ? BEHIND : 0);
        const pace = lag > 0 ? usual + Math.sqrt(2 * body.hurry * lag)
          : isMe(body) ? (body.eases ? Math.max(0.62, 1 + 1.3 * lag) : 1) : usual * Math.max(0.55, 1 + 1.5 * lag);
        return stopsAlone(run) ? Math.min(pace, Math.sqrt(2 * body.slow * Math.max(0, run.to - body.q))) : pace;
      }
      default: return body.v;
    }
  }
  function begin(body: Body, run: Run, hurry: number, rolled: boolean): void {
    body.mode = 'run';
    body.by = null;
    body.run = run;
    body.goal = run.to;
    body.over = run.over;
    body.hurry = hurry;
    body.slow = isMe(body) ? FRICTION.foot : run.end === 'settle' && rolled ? FRICTION.loose : run.end === 'burn' ? 0.9 : FRICTION.slid;
  }
  /** What carried it slows down or is stopped: it goes on alone. */
  function release(body: Body, t: number): void {
    if (body.run!.end !== 'settle') {
      body.mode = 'run';
      body.by = null;
      return;
    }
    const slow = (body.v * body.v) / (2 * Math.max(0.01, body.goal - body.q));
    const least = body.actor.type === 'snowball' ? FRICTION.freed : FRICTION.scrape;
    glide(body, body.goal, Math.max(least, slow));
    if (slow < least) ramp(body, t, 0.25);
  }

  const say = (at: number, kind: Moment['kind'], body: Body, link: Link | null, speed = 1, mass = isMe(body) ? 1 : massAt(body)) => {
    let way: Shift = DIR_DELTA[link?.way ?? heading(body)];
    const { x, y } = place(body);
    let half = halfAt(body);
    if (kind === 'crack' || kind === 'burst' || kind === 'fall' || kind === 'step') half = 0;
    if (kind === 'turn') {
      // 거울 면은 온 쪽으로 더 가는 방향과 나가는 쪽의 반대 방향 사이에 있다.
      const corner = Math.round(body.q);
      const from = DIR_DELTA[body.actor.ways[corner - 1]];
      const to = DIR_DELTA[body.actor.ways[corner] ?? body.over!];
      way = { dr: from.dr - to.dr, dc: from.dc - to.dc };
      half *= 0.7;
    }
    moments.push({
      at, kind, id: body.actor.id, other: link?.front?.id ?? null, x: x + 0.5 + way.dc * half, y: y + 0.5 + way.dr * half, way, speed, mass,
      surface: link?.surface ?? 'snow', together: link?.kind === 'carry',
    });
  };

  // ── 자리 ──
  function place(body: Body): { x: number; y: number } {
    const { actor: { cells, ways, runs }, q, over, goal, line } = body;
    const on = (at: number, way: Direction | null, by: number) => {
      const { dr, dc } = way ? DIR_DELTA[way] : { dr: 0, dc: 0 };
      return { x: cells[at].col + dc * by, y: cells[at].row + dr * by };
    };
    if (over && q >= goal) return on(goal, over, q - goal);
    const at = clamp(Math.floor(q), 0, cells.length - 1);
    const jumps = (from: number) => Math.abs(cells[from + 1].row - cells[from].row) + Math.abs(cells[from + 1].col - cells[from].col) !== 1;
    // 거울을 지나며 꺾을 때는 모서리를 둥글게 돈다: 벽면을 스치며 굴러 나간다.
    const corner = Math.round(q);
    if (corner > 0 && corner < ways.length && ways[corner - 1] !== ways[corner] && passes(runs, corner) && Math.abs(q - corner) < 0.5
      && !jumps(corner - 1) && !jumps(corner)) {
      const k = q - corner + 0.5;
      const a = on(corner, ways[corner - 1], -0.5);
      const b = on(corner, ways[corner], 0.5);
      const c = on(corner, null, 0);
      return { x: (1 - k) ** 2 * a.x + 2 * k * (1 - k) * c.x + k * k * b.x, y: (1 - k) ** 2 * a.y + 2 * k * (1 - k) * c.y + k * k * b.y };
    }
    if (at >= ways.length) return on(cells.length - 1, over ?? ways[ways.length - 1] ?? line, q - (cells.length - 1));
    if (!jumps(at)) return on(at, ways[at], q - at);
    const next = cells[at + 1];
    // 예전 맵의 삼각 상자: 상자 칸을 거쳐 꺾여 나간다.
    const k = clamp(q - at, 0, 1);
    const c = on(at, ways[at], 1);
    return {
      x: (1 - k) ** 2 * cells[at].col + 2 * k * (1 - k) * c.x + k * k * next.col,
      y: (1 - k) ** 2 * cells[at].row + 2 * k * (1 - k) * c.y + k * k * next.row,
    };
  }

  // ── 시작 ──
  const me = [...bodies.values()].find(isMe) ?? null;
  if (me && (plan.jab || me.actor.runs.length)) {
    const link = plan.links.find(({ rear }) => rear === me.actor);
    const front = link?.front && bodyOf(link.front);
    if (!plan.jab) {
      begin(me, me.actor.runs[0], 1, false);
      me.eases = true;
      say(late, 'step', me, null);
    } else {
      me.over = plan.jab.dir;
    }
    if (link && (plan.jab || link.kind === 'launch' || me.v < 0.5)) {
      // 달려든다: 가까울수록 빨리 닿는다.
      // 앞 턴에 튕겨 나가 있는 공은 제자리로 돌아온다: 거기까지만 달려간다.
      const gap = Math.max(0, -overlapOf(link, me, front ?? null) - Math.max(0, front ? front.q - link.frontAt : 0));
      const leans = link.kind === 'carry';
      const run = Math.max(STEP, leans ? gap / LEAN : Math.min(strikeTime(gap), gap / 1.2 + 0.02));
      const speed = Math.max(me.v, leans ? LEAN : 0.9);
      me.mode = 'lunge';
      me.pull = leans ? 0 : (2 * (gap / run - speed)) / run;
      me.v = speed;
      me.ramp = null; // 앞 턴에서 하던 것이 남아 있어도 바로 달려든다
    } else if (!plan.jab) {
      ramp(me, late, 0.15);
    }
  }

  // ── 닿음 ──
  const fired = new Set<Link>();
  /** The one behind it that pushed it along, if the two still touch. */
  const pusher = (body: Body): Body | null => (body.mode === 'carried' ? bodyOf(body.by!.rear) : null);
  /** The mass that arrives: everything that pushes from behind counts. */
  const mover = (body: Body): number => { const rear = pusher(body); return (isMe(body) ? 0 : massAt(body)) + (rear ? mover(rear) : 0); };

  function meet(link: Link, rear: Body, front: Body | null, t: number): void {
    const { kind } = link;
    const closing = Math.max(0.2, rear.v - (front?.v ?? 0));
    const behind = pusher(rear);
    const weight = mover(rear);

    if (rear.mode === 'fly') {
      say(t, front ? 'hit' : 'crash', rear, link, closing, weight);
      bounce(rear, 0);
      ramp(rear, t, front ? SOFT / Math.max(1, closing) : HARD);
      if (front?.mode === 'rest') nudge(link, front, 0.9 * closing * Math.min(1, weight / massAt(front)));
      return;
    }
    if (kind !== 'stop' && front) {
      fired.add(link);
      const next = front.actor.runs.find((run) => run.from === link.frontAt && run !== front.run) ?? front.actor.runs[0];
      const alone = isMe(rear) || rear.actor.part !== 'whole';
      const rolled = front.actor.type === 'snowball' && rear.actor.part === 'whole' && (next.start > 0 || next.end !== 'settle' || !isMe(rear));
      begin(front, next, alone ? KICKED : STRUCK, rolled);
      // 뒤의 것이 저 혼자 미끄러지던 참이면 넘겨주고 선다.
      if (kind === 'carry' && rear.mode !== 'glide') {
        front.mode = 'carried';
        front.by = link;
        if (isMe(rear)) { rear.mode = 'run'; rear.eases = true; }
        // 앞 턴부터 붙어서 가던 참이면 새로 부딪힌 것이 아니다: 그대로 간다.
        if (front.v > 0.4 && rear.v - front.v < 0.25) {
          ramp(front, t, 0.15);
          return;
        }
        ramp(front, t, isMe(rear) ? 0.2 : (front.actor.type === 'snowball' ? SOFT : FIRM) / Math.max(1, closing));
        // 함께 가게 된 만큼 무거워진다: 잠깐 느려졌다가 다시 나아간다.
        if (isMe(rear)) ramp(rear, t, 0.35, 0.12 * massAt(front));
        else ramp(rear, t, 0.5, (0.7 * closing * massAt(front)) / (weight + massAt(front)));
        if (closing > 0.5) say(t, isMe(rear) ? 'lean' : 'hit', rear, link, closing, weight || 1);
        return;
      }
      if (!rolled && !isMe(rear)) front.hurry = KICKED;
      ramp(front, t, isMe(rear) ? Math.min(FOOT, 0.32 / closing) : SOFT / Math.max(1, closing));
      say(t, isMe(rear) ? 'kick' : 'hit', rear, link, closing, weight || 1);
    } else {
      const kind = isMe(rear) ? 'bump' : rear.run?.end === 'flat' ? 'splat' : rear.run?.end === 'merge' ? 'merge' : front ? 'hit' : 'crash';
      say(t, kind, rear, link, closing, rear.actor.part === 'whole' ? weight || 1 : 0.2);
    }
    halt(link, rear, front, t, isMe(rear) || !front ? HARD : SOFT);

    // 앞에서 맞았는데 떠나지는 않는 공
    if (kind === 'stop' && front && rear.run?.end !== 'merge') {
      const share = weight / massAt(front);
      const wall = plan.links.find((other) => other.rear === front.actor && other.kind === 'stop' && other.rearAt === link.frontAt);
      if (wall && (share >= 1 || front.mode === 'glide')) {
        front.mode = 'shove';
        front.goal = link.frontAt;
        front.over = wall.way;
        front.pull = clamp(0.5 * closing * Math.min(1.3, share), 0.3, 1.4);
        ramp(front, t, SOFT * 0.7);
      } else if (front.mode === 'rest' || front.mode === 'spring') {
        nudge(link, front, (isMe(rear) ? 0.25 : 0.9 * closing) * Math.min(1, share));
      }
    }

    // 함께 오던 것들도 뒤에서 밀며 차례로 선다.
    let head = rear;
    let time = SOFT;
    for (let next = behind; next; time += 0.1) {
      const tail = next;
      next = pusher(tail);
      const stop = plan.links.find((other) => other.kind === 'stop' && other.rear === tail.actor && other.front === head.actor && other.rearAt === tail.run?.to);
      if (!stop) break;
      halt(stop, tail, head, t, time + 0.1);
      head = tail;
    }
  }

  /** It is hit and stays: it gives a little. */
  function nudge(link: Link, front: Body, speed: number): void {
    front.mode = 'spring';
    front.goal = link.frontAt;
    front.over = link.way;
    front.v += speed;
  }

  /** 멀리 나가 있었을수록 세게 튕겨, 제자리까지 걸리는 시간은 비슷하다. */
  const bounce = (body: Body, to: number) => glide(body, to, (2 * Math.max(0.1, body.q - to)) / REBOUND ** 2);

  /** How far the player can still go until the ball it crushes is pressed thin against what is behind it. */
  function roomAhead(link: Link, body: Body, ball: Body | null): number {
    const wall = isMe(body) && ball?.run?.end === 'flat' && plan.links.find(({ rear, front, way }) => rear === ball.actor && !front && way === link.way);
    if (!wall) return Infinity;
    const [half] = ball.actor.half;
    return Math.max(0, link.rearAt + 1 + wall.reach + half - 2 * half * (1 - flatness(ball)) - halfAt(body) - body.q);
  }
  /** The part of itself by which a ball is pressed in before it breaks. */
  const flatness = (ball: Body) => (massAt(ball) >= 2 ? 0.42 : 0.8);

  /** The one that came from behind is stopped. */
  function halt(link: Link, body: Body, front: Body | null, t: number, time: number): void {
    const { run } = body;
    if (run?.end === 'flat' && link.kind === 'stop') {
      const big = massAt(body) >= 2;
      const flat = halfAt(body) * flatness(body);
      // 이미 벽 쪽에 가 있던 공은 거의 서 있다: 치는 힘이 그대로 누른다.
      glide(body, body.q + flat, Math.max(1, body.v) ** 2 / (2 * flat));
      body.ramp = null;
      body.yieldsAt = t + (big ? YIELD.big : YIELD.small);
      if (big) say(t, 'crack', body, null);
      return;
    }
    if (run?.end === 'merge' && link.kind === 'stop') {
      body.alive = false;
      return;
    }
    const over = plan.jab && isMe(body) ? 0
      : body.mode === 'shove' ? body.goal
        : run?.end === 'touch' && link.rearAt === run.to ? run.to : null;
    if (over !== null) {
      body.goal = over;
      if (body.actor.part === 'ghost') glide(body, over - 0.3, 2.6); // 되돌아와 다른 반쪽과 부딪힌다
      else if (isMe(body) || body.actor.part === 'half') glide(body, over, isMe(body) ? FRICTION.back : FRICTION.half);
      else bounce(body, over);
      const room = roomAhead(link, body, front);
      // 공을 눌러 깨는 플레이어는 닿은 자리에 막혀 섰다가 물러선다.
      if (room < Infinity) ramp(body, t, 0.95, 0, clamp((2.1 * room) / Math.max(0.1, body.v), 0.05, 0.26));
      else ramp(body, t, link.kind === 'launch' ? SOFT / Math.max(1, body.v) : time);
      return;
    }
    const rest = Math.max(0.05, body.goal - body.q);
    const speed = isMe(body) ? Math.min(1.7, (2 * rest) / Math.max(0.3, 1.15 - t)) : Math.max(0.6, body.v * 0.75);
    if (isMe(body) || (run && stopsAlone(run) && rest > 0.05)) {
      glide(body, body.goal, (speed * speed) / (2 * rest));
      // 멀리 있던 것을 쫓아가 쳤으면 벌써 제 칸이다: 지나치지 않게 그만큼 짧게 선다.
      ramp(body, t, isMe(body) ? Math.min(HARD, (2 * (rest + 0.1)) / Math.max(0.5, body.v)) : time);
    } else {
      // 룰은 더 가라고 하는데 앞이 막혀 있다(있어서는 안 될 일): 늦춰서 이어 간다.
      ramp(body, t, front ? time : HARD);
    }
  }

  // ── 시간이 흐른다 ──
  const lastTick = Math.max(plan.end, ...[...plan.actors.values()].flatMap(({ runs }) => runs.map(endOf)));
  let still = 0;
  for (let n = 0; ; n++) {
    const t = late + n * STEP;
    clock = t;
    let busy = false;

    // 미는 것부터 차례로 (밀려 가는 것은 미는 것의 빠르기를 따른다)
    const speedUp = (body: Body) => {
      const want = wanted(body, t);
      if (body.ramp && t >= body.ramp.at + body.ramp.time) body.ramp = null;
      if (!body.ramp) {
        body.v = want;
        return;
      }
      const { v, at, time, dip, rest } = body.ramp;
      const k = (t - at) / time;
      if (rest > 0) body.v = k < rest ? v * (1 - smooth(k / rest)) : want * smooth((k - rest) / (1 - rest));
      else body.v = v + (want - v) * smooth(k) - dip * Math.sin(Math.PI * k);
    };
    for (const body of bodies.values()) {
      if (!body.alive || body.mode === 'carried') continue;
      if (body.mode === 'spring') {
        body.v += (-16 * (body.q - body.goal) - 6 * body.v) * STEP;
        if (Math.abs(body.q - body.goal) < 0.003 && Math.abs(body.v) < 0.03) { body.q = body.goal; body.v = 0; body.mode = 'rest'; }
      } else {
        speedUp(body);
      }
    }
    for (const link of plan.links) {
      const front = link.front && bodyOf(link.front);
      if (!front || front.mode !== 'carried' || front.by !== link) continue;
      const rear = bodyOf(link.rear);
      const pushed = rear.alive && (rear.mode === 'run' || rear.mode === 'carried');
      const stopping = pushed && rear.run && stopsAlone(rear.run) && rear.goal - rear.q < (isMe(rear) ? 0.15 : 0.5);
      if (!pushed || (stopping && (isMe(rear) || rear.v < front.v))) release(front, t);
      speedUp(front);
    }

    for (const body of bodies.values()) { body.front = 0; body.back = 0; }
    for (const link of plan.links) {
      const rear = bodyOf(link.rear);
      const front = link.front && bodyOf(link.front);
      if (!rear.alive || (front && !front.alive) || (t < link.since - 1 && rear.mode !== 'fly')) continue;
      const overlap = overlapOf(link, rear, front);
      const waiting = link.kind !== 'stop' && !fired.has(link);
      const pushing = rear.mode === 'run' || rear.mode === 'lunge' || rear.mode === 'shove' || rear.mode === 'carried' || rear.mode === 'fly';
      const holds = !front || (front.mode !== 'run' && front.mode !== 'carried');
      const ready = link.kind === 'stop' ? pushing && holds && rear.v > (front?.v ?? 0) && rear.q > link.rearAt - 0.3
        : waiting && !!front && front.actor.runs.length > 0;
      // 닿지 못한 채 룰의 때를 한참 넘기면(있어서는 안 될 일) 그냥 떠난다. 줄지어 밀리는 공은 셋째가 1.7틱쯤에 닿는다.
      if (ready && (overlap > 0 || (waiting && t > link.since + 3))) meet(link, rear, front, t);
      if (overlap > 0 && overlap < 0.8 && (link.kind === 'stop' ? rear.mode !== 'rest' && holds && rear.q > link.rearAt - 0.3 : fired.has(link))) {
        const mine = softness(rear.actor.type);
        const theirs = front ? softness(front.actor.type) : 0;
        const all = mine + theirs || 1;
        rear.front = Math.max(rear.front, (overlap * mine) / all);
        rear.frontPile = front ? 2 : 1.25;
        if (front) {
          front.back = Math.max(front.back, (overlap * theirs) / all);
          front.backPile = isMe(rear) ? 1.2 : 2;
        }
      }
    }

    for (const body of bodies.values()) {
      if (!body.alive) continue;
      sample(body);
      const before = body.q;
      body.q += body.v * STEP;
      // 경계를 넘은 때
      const border = Math.floor(before + 0.5) + 0.5;
      if (body.q >= border && before < border) {
        const list = crossings.get(body.actor.id) ?? [];
        crossings.set(body.actor.id, list);
        list.push({ q: border, at: t });
        const { half } = body.actor;
        if (half[border + 0.5] > half[border - 0.5]) body.ate = { at: t, half: half[border - 0.5] };
      }
      const corner = Math.round(body.q);
      if (before < corner && body.q >= corner && turns(body, corner)) say(t, 'turn', body, null, body.v);
      const goes = body.mode === 'run' || body.mode === 'carried';
      if (goes && body.run!.end === 'fall' && before < body.run!.to - 0.35 && body.q >= body.run!.to - 0.35) {
        say(t, 'fall', body, null, body.v);
        if (body.mode === 'carried') release(body, t);
      }
      if (goes && stopsAlone(body.run!) && body.q > body.run!.to + 0.02) {
        // 앞 턴에 몸을 내밀어 벌써 제 칸을 지나 있다: 그만큼 물러선다.
        glide(body, body.goal, 2);
        ramp(body, t, 0.2);
        busy = true;
        continue;
      }
      const arrived = (body.mode === 'glide' && (Math.abs(body.aim - body.q) < 0.004 || (body.aim < body.goal && body.v < 0 && body.q <= body.goal)))
        || (goes && stopsAlone(body.run!) && body.run!.to - body.q < 0.004);
      if (arrived) {
        if (body.run?.end === 'flat' && body.aim !== body.goal) {
          if (t < body.yieldsAt) {
            busy = true;
            continue;
          }
          say(t, 'burst', body, null);
          moments[moments.length - 1].together = [...bodies.values()].some(({ actor: { part, runs } }) => part !== 'whole' && runs[0]?.from === runs[0]?.to);
          body.alive = false;
          burst(body, t);
          busy = true;
          continue;
        }
        body.q = body.goal;
        body.v = 0;
        body.mode = 'rest';
        body.by = null;
        body.ramp = null;
        busy = true; // 멈춘 자리까지 그린다
      }
      const drifts = t - body.bornAt < body.drift.time && (body.drift.x !== 0 || body.drift.y !== 0);
      if (body.mode !== 'rest' || drifts) busy = true;
    }
    if (rejoin(t)) busy = true;
    if (busy) still = t + STEP;
    const waiting = plan.links.some((link) => link.kind !== 'stop' && !fired.has(link));
    if ((!busy && !waiting && t > lastTick) || t > lastTick + 8) break;
  }

  /** The ball breaks: its halves leave from where it was pressed. */
  function burst(ball: Body, t: number): void {
    const from = ball.samples[ball.samples.length - 1];
    for (const body of bodies.values()) {
      const { part, cells, runs, ways, mass } = body.actor;
      if (part !== 'half' && part !== 'ghost') continue;
      const [run] = runs;
      body.alive = true;
      body.bornAt = t + STEP;
      body.drift = { x: from.x - cells[0].col, y: from.y - cells[0].row, time: LEAP };
      begin(body, run, 0, false);
      if (run.to === run.from) continue; // 막힌 쪽: 부딪히고 돌아온다
      glide(body, run.to, FRICTION.half);
      moments.push({
        at: t + LEAP, kind: 'land', id: body.actor.id, other: null, x: cells[run.to].col + 0.5, y: cells[run.to].row + 0.5,
        way: DIR_DELTA[ways[0]], speed: 1, mass: mass[run.to], surface: 'snow', together: false,
      });
    }
  }

  /** Both halves bumped into something and are back: together they are a snowman. */
  function rejoin(t: number): boolean {
    const halves = [...bodies.values()].filter(({ actor, alive }) => alive && actor.part === 'ghost');
    const built = [...bodies.values()].find(({ actor }) => actor.part === 'built');
    if (!built || !halves.length || halves.some(({ mode }) => mode !== 'rest')) return false;
    for (const half of halves) half.alive = false;
    built.alive = true;
    built.bornAt = t + STEP;
    const { row, col } = built.actor.cells[0];
    moments.push({
      at: t + STEP, kind: 'join', id: built.actor.id, other: null, x: col + 0.5, y: row + 0.5,
      way: { dr: 0, dc: 0 }, speed: 1, mass: built.actor.mass[0], surface: 'snow', together: true,
    });
    return true;
  }

  function turns(body: Body, corner: number): boolean {
    const { ways } = body.actor;
    if (corner <= 0 || corner > ways.length) return false;
    const out = corner < ways.length ? ways[corner] : body.over;
    return !!out && out !== ways[corner - 1] && body.actor.type === 'snowball' && !!body.run && corner >= body.run.from && corner > body.run.from;
  }

  function sample(body: Body): void {
    const { x, y } = place(body);
    const drift = fade(body);
    const way = DIR_DELTA[heading(body)];
    const half = halfAt(body);
    let along = 1;
    let across = 1;
    /** What it is pressed against holds it back this much: the faces that touch stay together. */
    let back: number;
    if (body.actor.type === 'snowball') {
      // 한쪽만 눌리면 반대쪽도 따라 들어온다. 양쪽에서 눌리면 눌린 그대로다.
      const both = body.front + body.back;
      const more = (body.front > body.back ? body.frontPile : body.backPile) - 1;
      const pile = 1 + more * (both > 0 ? Math.abs(body.front - body.back) / both : 0);
      const pressed = clamp((both * pile) / (2 * half), 0, 1 - FLATTEST);
      // 세게 차인 공만 가는 쪽으로 조금 늘어난다(그냥 구르는 공은 둥글다). 눌리는 만큼 사라진다.
      const drawn = clamp((Math.abs(body.v) - ROLLING) * 0.12 - pressed, 0, 0.1);
      along = 1 - pressed + drawn;
      across = 1 + pressed * 0.55 - drawn * 0.5;
      back = (body.front - body.back) * (1 - pile / 2);
      // 모서리 벽을 스쳐 지나는 동안 살짝 눌린다.
      const corner = Math.round(body.q);
      if (turns(body, corner) && Math.abs(body.q - corner) < 0.3) {
        const k = 1 - 0.14 * Math.min(1, Math.abs(body.v)) * Math.cos(((body.q - corner) / 0.6) * Math.PI) ** 2;
        along *= k;
        across *= k;
      }
    } else if (isMe(body)) {
      // 플레이어는 조금만 눌리고, 나머지는 닿은 자리에 막혀 선다.
      body.press = Math.max(body.front, body.press - 1.4 * STEP);
      const pressed = Math.min(0.16, body.press / (2 * half));
      along = 1 - pressed;
      back = body.press - pressed * half;
    } else {
      back = body.front;
    }
    const [sx, sy] = way.dc !== 0 ? [along, across] : [across, along];
    const heldX = way.dc * back;
    const heldY = way.dr * back;
    body.samples.push({ x: x + body.drift.x * drift - heldX, y: y + body.drift.y * drift - heldY, sx, sy, heldX, heldY });
  }

  const tracks = new Map<string, Track>();
  for (const { actor, samples, bornAt, was } of bodies.values()) {
    if (!samples.length) continue;
    const first = samples[0];
    const acts = moments.some(({ id }) => id === actor.id);
    const rests = (s: typeof first) => Math.abs(s.x - first.x) + Math.abs(s.y - first.y) < 1e-4 && s.sx === 1 && s.sy === 1;
    if (!acts && actor.part === 'whole' && !(was && isPosed(was)) && samples.every(rests)) continue;
    // 마지막에 가만히 있는 부분은 필요 없다.
    let length = samples.length;
    const end = samples[length - 1];
    const same = (s: typeof end) => Math.abs(s.x - end.x) + Math.abs(s.y - end.y) + Math.abs(s.sx - end.sx) + Math.abs(s.sy - end.sy) < 1e-4;
    while (length > 2 && same(samples[length - 2])) length--;
    samples.splice(length - 1, samples.length, end);
    const list = (key: keyof typeof end) => samples.map((s) => s[key]);
    const { half, mass, part } = actor;
    const track: Track = {
      id: actor.id, type: actor.type, from: bornAt, step: STEP, half: part === 'half' || part === 'ghost' ? ballWidth(mass[mass.length - 1]) / 2 : half[half.length - 1],
      x: list('x'), y: list('y'), sx: list('sx'), sy: list('sy'), rot: samples.map(() => 0), lift: samples.map(() => 0),
      heldX: list('heldX'), heldY: list('heldY'),
    };
    pose(track, actor, moments, was, plan.links.some(({ rear, kind }) => rear === actor && kind === 'carry'));
    if (was) joinOn(track, was, actor.cells[0]);
    still = Math.max(still, track.from + (track.x.length - 1) * STEP);
    tracks.set(actor.id, track);
  }
  moments.sort((a, b) => a.at - b.at);
  return {
    tracks, moments, still,
    crossing: (id, tick) => {
      const list = crossings.get(id) ?? [];
      const near = list.reduce<number | null>((best, { at }) => (best === null || Math.abs(at - tick) < Math.abs(best - tick) ? at : best), null);
      return near ?? tick;
    },
  };
}

/** A ball that just rolls goes no faster than this. */
const ROLLING = 1.9;
/** The player strikes no faster than this. */
const LUNGE = 2.4;
/** How long the player takes to reach what it strikes. */
const strikeTime = (gap: number) => 0.12 + gap * 0.4;
/** How fast it walks into something it is going to push. */
const LEAN = 1.15;
const softness = (type: GameObject['type']) => (type === 'snowball' ? 1 : type === 'player' ? 0.35 : 0);
/** When it is at the end of it by the rules. */
const endOf = ({ start, from, to, takes }: Run) => start + (to - from) * takes;
/** It comes to rest at the end of it without touching anything. */
const stopsAlone = ({ end }: Run) => end === 'settle' || end === 'fall' || end === 'burn';
/** It rolls through that place without stopping there. */
const passes = (runs: readonly Run[], place: number) => runs.some((run) => run.from < place && place < run.to);
