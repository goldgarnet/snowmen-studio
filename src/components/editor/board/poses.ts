import { ballWidth } from './assets';
import { DIR_DELTA } from './motion';
import type { Moment } from './perform';
import type { Actor } from './score';
import { extend, type Motion, type Track } from './track';

// 움직임 위에 얹는 몸짓. 닿는 순간은 물리(perform.ts)가 정한 그대로 쓴다: 달려들며 기울고, 닿으면 눌렸다가 바로 선다.
// 쉬지 않고 이어 가는 턴은 몸짓을 새로 시작하지 않는다: 걸음은 낮고 고르게, 밀던 몸은 기댄 채로.

/** Where a pose is at some times: [tick, value]. In between it eases from one to the next. */
type Curve = readonly (readonly [number, number])[];

const ease = (k: number) => k * k * (3 - 2 * k);

function valueAt(curve: Curve, t: number): number {
  if (t <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [from, a] = curve[i - 1];
    const [to, b] = curve[i];
    if (t < to) return a + (b - a) * ease((t - from) / (to - from));
  }
  return curve[curve.length - 1][1];
}

interface Pose {
  rot?: Curve;
  sx?: Curve;
  sy?: Curve;
  lift?: Curve;
  /** Its size, of what it is in the end. */
  grow?: Curve;
  /** A leap: when it starts and ends, and how high it goes. */
  leap?: { from: number; to: number; high: number };
}

/** How long the halves of a split ball are in the air, in ticks. */
export const LEAP = 0.85;
/** 이어 걷는 걸음은 첫걸음의 이만큼만 뛴다. */
const STRIDE = 0.28;
/** 무거운 것에 기댄 각도. */
const LEANING = 7.2;

function poseOf(track: Track, actor: Actor, moments: readonly Moment[], was: Motion | null, pushes: boolean): Pose | null {
  const { dr, dc } = DIR_DELTA[actor.ways[0] ?? actor.runs[0]?.over ?? 'down'];
  /** The last turn already had it going this way. */
  const goesOn = !!was && was.goes.x * dc + was.goes.y * dr > 0.4;

  if (actor.part === 'built') {
    // 두 반쪽이 부딪쳐 한 덩이로 뭉쳤다가, 그 덩이가 눈사람으로 일어선다.
    return {
      sx: [[0, 1.24], [0.45, 0.93], [0.95, 1.07], [1.4, 1]], sy: [[0, 0.58], [0.45, 1.1], [0.95, 0.94], [1.4, 1]],
    };
  }
  if (actor.part !== 'whole') {
    // 쪼개진 반쪽은 낮게 날아가 제 칸에 내려앉는다. 날아가는 동안의 모양은 조각 그림이 맡는다(shards.ts).
    const small = ballWidth(1) / ballWidth(actor.mass[actor.mass.length - 1]);
    if (actor.runs[0].to === actor.runs[0].from) return small < 1 ? { grow: [[0.8, small], [2.5, 1]] } : null; // 제자리에 있던 눈꽃을 먹는다
    const [flat, tall]: [Curve, Curve] = [[[LEAP - 0.05, 1], [LEAP + 0.17, 1.15], [LEAP + 0.5, 0.97], [LEAP + 0.85, 1]], [[LEAP - 0.05, 1], [LEAP + 0.17, 0.83], [LEAP + 0.5, 1.04], [LEAP + 0.85, 1]]];
    return { sx: flat, sy: tall, leap: { from: 0, to: LEAP, high: 0.12 }, ...(small < 1 ? { grow: [[LEAP - 0.25, small], [LEAP + 1.4, 1]] } : {}) };
  }

  if (actor.type === 'player') {
    const touch = moments.find(({ id, kind }) => id === actor.id && (kind === 'kick' || kind === 'lean' || kind === 'bump'));
    if (!touch) {
      if (!actor.runs.length) return null;
      if (pushes) return { rot: [[0, dc * LEANING], [0.95, dc * LEANING], [1.5, 0]] };
      // 한 걸음: 껑충 뛰어 내려앉는다.
      const k = goesOn ? STRIDE : 1;
      return {
        leap: { from: 0, to: 1.1, high: 0.16 * k },
        rot: [[0, 0], [0.45, dc * 4 * k], [1.1, 0]],
        sx: [[0, 1 + 0.05 * k], [0.45, 1 - 0.05 * k], [1.14, 1 + 0.09 * k], [1.6, 1]],
        sy: [[0, 1 - 0.07 * k], [0.45, 1 + 0.08 * k], [1.14, 1 - 0.11 * k], [1.6, 1]],
      };
    }
    const { at, kind } = touch;
    const lean = kind === 'bump' ? 7 : kind === 'lean' ? 9 : 11;
    const tall: Curve = dr === 0 ? [[0, 1]] : [[0, 1], [at, 0.93], [at + 0.45, 1.03], [at + 0.9, 1]];
    if (kind === 'lean') return { rot: [[0, 0], [at, dc * lean], [at + 0.5, dc * LEANING], [0.95, dc * LEANING], [1.5, 0]], sy: tall };
    // 차거나 부딪힌 몸은 바로 튕겨 일어선다: 뒤로 살짝 젖혀졌다가 선다.
    return { rot: [[0, 0], [at, dc * lean], [at + 0.2, dc * lean * 0.4], [at + 0.55, dc * -3.5], [at + 1, 0]], sy: tall };
  }

  if (actor.type === 'snowball' || !actor.runs.length) return null;
  // 밀려 가는 상자·눈사람: 밀리기 시작할 때 살짝 기울고, 설 때 앞으로 조금 쏠렸다가 선다.
  if (goesOn) return { rot: [[0.95, 0], [1.3, dc * -1.2], [1.8, 0]] };
  const start = track.from + track.x.findIndex((x, k) => Math.abs(x - track.x[0]) + Math.abs(track.y[k] - track.y[0]) > 0.01) * track.step;
  return {
    rot: [[start, 0], [start + 0.3, dc * 3], [start + 0.8, 0], [start + 1.2, dc * -1.2], [start + 1.6, 0]],
    sy: [[start, 1], [start + 0.35, 0.98], [start + 1.2, 1]],
  };
}

/**
 * Adds gestures to the movement of a thing. The track gets longer when they outlast it. `was`: what it was doing when
 * the turn took it over; `pushes`: it goes on pushing something heavy.
 */
export function pose(track: Track, actor: Actor, moments: readonly Moment[], was: Motion | null, pushes: boolean): void {
  const found = poseOf(track, actor, moments, was, pushes);
  if (!found) return;
  const { rot, sx, sy, lift, grow, leap } = found;
  // 처음부터 있던 것은 턴의 시계로, 턴 도중에 생긴 것은 생긴 때부터 잰다.
  const start = actor.part === 'whole' ? track.from : 0;
  const until = Math.max(...[rot, sx, sy, lift, grow].flatMap((curve) => (curve ? [curve[curve.length - 1][0]] : [])), leap?.to ?? 0);
  extend(track, Math.ceil((until - start) / track.step) + 1);
  for (let k = 0; k < track.x.length; k++) {
    const t = start + k * track.step;
    if (rot) track.rot[k] += valueAt(rot, t);
    if (sx) track.sx[k] *= valueAt(sx, t);
    if (sy) track.sy[k] *= valueAt(sy, t);
    if (lift) track.lift[k] = valueAt(lift, t);
    if (grow) {
      track.sx[k] *= valueAt(grow, t);
      track.sy[k] *= valueAt(grow, t);
    }
    if (leap && t > leap.from && t < leap.to) {
      const u = (t - leap.from) / (leap.to - leap.from);
      track.lift[k] = 4 * u * (1 - u) * leap.high;
    }
  }
}
