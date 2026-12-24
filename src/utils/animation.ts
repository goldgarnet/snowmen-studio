export const DEFAULT_ANIMATION_SPEED = 1;
export const MIN_ANIMATION_SPEED = 0.1;
export const MAX_ANIMATION_SPEED = 5;
export const ANIMATION_SPEED_STEP = 0.1;

/** 한 틱 — 한 걸음 걷는 시간(1배속, ms). 턴 연출의 모든 시간은 이것을 단위로 잰다. 구르는 공은 더 빠르다(score.ts ROLL). */
export const TICK_MS = 150;

/** 그 속도에서 한 틱(ms). */
export const tickMsAt = (speed: number) => TICK_MS / Math.max(speed, 0.01);
