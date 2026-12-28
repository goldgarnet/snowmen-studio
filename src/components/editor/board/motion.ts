import type { Direction, GameObject } from '../../../types';

// 연출 파일들이 함께 쓰는 것: 방향, 물체의 이름과 층.
//
// 물체 하나는 화면에서도 요소 하나다(Grid 의 .object-layer, motionId 가 열쇠). 층을 나눠 움직인다:
//   .object    판 위의 자리
//   .obj-seat  칸 안에서 서는 자리(CSS) · 구멍에 빠지거나 타서 사라지기
//   .obj-lift  껑충 뛰는 높이
//   .obj-body  눌림 · 기울기 · 커지고 작아짐(기준점은 발밑)

export interface Shift {
  dr: number;
  dc: number;
}

export const DIR_DELTA: Record<Direction, Shift> = {
  up: { dr: -1, dc: 0 }, down: { dr: 1, dc: 0 }, left: { dr: 0, dc: -1 }, right: { dr: 0, dc: 1 },
};
export const DIRECTIONS = Object.keys(DIR_DELTA) as Direction[];
export const directionOf = ({ dr, dc }: Shift): Direction => (dc > 0 ? 'right' : dc < 0 ? 'left' : dr > 0 ? 'down' : 'up');

/** What a frame shows of one thing. */
export interface MotionInfo {
  row: number;
  col: number;
  type: GameObject['type'];
  size: number;
  /** 발밑이 칸 아래 변에서 얼마나 위인가(칸 비율). */
  foot: number;
  /** 솟은 색 벽 안에 있으면 그만큼 높이 선다(칸 비율, assets.ts raiseLine). */
  up: number;
  /** 폭의 절반(칸 비율) — 여기까지 다가오면 닿는다. */
  half: number;
}

export const cellOf = (at: { row: number; col: number }) => `${at.row},${at.col}`;

/**
 * The name of a thing for as long as it lives. Maps loaded before the first engine turn do not have one yet;
 * this gives the one that turn.ts makes on that first move.
 */
export const motionIdOf = (object: GameObject, row: number, col: number) => object.motionId ?? `${object.type}:${row}:${col}`;

export const rand = (min: number, max: number) => min + Math.random() * (max - min);

export const part = (element: Element | undefined | null, name: 'lift' | 'body' | 'shadow'): HTMLElement | null =>
  element?.querySelector<HTMLElement>(`.obj-${name}`) ?? null;

export function play(element: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  return element ? element.animate(frames, options) : null;
}
