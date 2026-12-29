import type { GameObject, Position } from '../../../types';

// 한 물체가 한 턴 동안 어떻게 그려지는가(표본의 줄)와, 끼어든 턴이 그것을 이어받는 셈.

/** What is drawn of a thing: its place, how it is pressed, how it leans, how high it is. */
const CHANNELS = ['x', 'y', 'sx', 'sy', 'rot', 'lift'] as const;
type Channel = (typeof CHANNELS)[number];

/** 눈꽃 칸에 들어선 몸이 자라는 때와 걸리는 시간(틱). */
export const GROWTH = { after: 0.4, takes: 1.8 } as const;
/** 끼어든 턴이 앞 턴의 그림(자리 · 눌림 · 기울기 · 높이)을 이어받는 동안(틱). */
const JOIN = 0.35;

/**
 * Sample by sample. `x`, `y`: the cell-sized box it stands in (col, row; whole numbers when it rests). In it, it is
 * scaled by (`sx`, `sy`), turned by `rot` degrees and `lift` above the ground.
 */
export interface Track extends Record<Channel, number[]> {
  id: string;
  type: GameObject['type'];
  /** The time of the first sample, and between two samples, in ticks. */
  from: number;
  step: number;
  /** How far the drawing is held back (Motion.held). */
  heldX: number[];
  heldY: number[];
  /** Half its width: a ball is pressed around its middle, everything else around its feet. */
  half: number;
}

/** What a thing is doing when a turn takes it over. */
export interface Motion {
  /** How it is drawn; `x` and `y` from its cell. */
  is: Record<Channel, number>;
  /** How fast that changes, per tick. */
  goes: Record<Channel, number>;
  /** What it is pressed against holds the drawing back: the thing itself is this much further on. */
  held: { x: number; y: number };
}

const each = (read: (channel: Channel) => number) => Object.fromEntries(CHANNELS.map((channel) => [channel, read(channel)])) as Record<Channel, number>;

/** What a track shows at a time (ticks of its turn), seen from a cell. */
export function motionAt(track: Track, t: number, cell: Position): Motion {
  const last = track.x.length - 1;
  const k = Math.min(last, Math.max(0, (t - track.from) / track.step));
  const i = Math.max(0, Math.min(Math.floor(k), last - 1));
  const value = (list: readonly number[]) => (last === 0 ? list[0] : list[i] + (list[i + 1] - list[i]) * (k - i));
  const is = each((channel) => value(track[channel]));
  return {
    is: { ...is, x: is.x - cell.col, y: is.y - cell.row },
    goes: each((channel) => (k >= last || t < track.from ? 0 : (track[channel][i + 1] - track[channel][i]) / track.step)),
    held: { x: value(track.heldX), y: value(track.heldY) },
  };
}

/** It is not just standing there. */
export const isPosed = ({ is, goes }: Motion) => Math.abs(is.rot) > 0.05 || Math.abs(is.sx - 1) + Math.abs(is.sy - 1) + is.lift > 0.002
  || CHANNELS.some((channel) => Math.abs(goes[channel]) > 0.01);

/** Makes a track longer: the thing stays as it is at the end. */
export function extend(track: Track, samples: number): void {
  for (const list of [...CHANNELS.map((channel) => track[channel]), track.heldX, track.heldY]) while (list.length < samples) list.push(list[list.length - 1]);
}

/** A ball is never pressed flatter than this. */
export const FLATTEST = 0.34;

/** A turn takes over in the middle of a movement: what was drawn until now fades into what the track shows. */
export function joinOn(track: Track, was: Motion, { row, col }: Position): void {
  const { step } = track;
  const count = Math.ceil(JOIN / step);
  const starts = { ...was.is, x: was.is.x + col, y: was.is.y + row };
  for (const channel of CHANNELS) {
    const list = track[channel];
    const gap = starts[channel] - list[0];
    // 자리의 빠르기는 물리가 이미 이어 간다. 몸짓은 바뀌던 빠르기까지 이어야 꺾여 보이지 않는다.
    const turn = channel === 'x' || channel === 'y' || list.length < 2 ? 0 : was.goes[channel] - (list[1] - list[0]) / step;
    if (Math.abs(gap) < 1e-4 && Math.abs(turn) < 1e-3) continue;
    extend(track, count + 1);
    for (let k = 0; k < count; k++) {
      const u = k / count;
      list[k] += (1 - u) ** 2 * (gap * (1 + 2 * u) + turn * JOIN * u);
      // 앞 턴에서 눌리던 기세에 이번 턴의 눌림이 겹쳐도 한계보다 납작해지지는 않는다.
      if (channel === 'sx' || channel === 'sy') list[k] = Math.max(FLATTEST, list[k]);
    }
  }
}
