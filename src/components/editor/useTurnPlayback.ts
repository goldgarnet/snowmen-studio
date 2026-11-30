import { useCallback, useEffect, useRef, useState } from 'react';
import type { TurnFramePhase } from '../../engine/turn';
import { animationFrameDelayMs, animationMovementDurationMs } from '../../utils/animation';
import type { GridFxCue } from './gridFx';

// 턴 연출 재생 줄 (2026-11-30 사용자 요청 "babaisyou 정도의 좋은 조작감").
//
// 판정은 입력하는 그 순간 끝난다 — 화면만 뒤따라간다. 재생 중에 새 턴이 들어오면 버리지 않고
// 줄 끝에 세우고, 밀린 턴이 많을수록 빨리 재생해 따라잡는다(Baba Is You 처럼 빨리 누르면 빨리 걷는다).
// 예전에는 재생 중 입력을 버려서 빨리 누르면 수가 사라졌다.

/** 화면에 한 번 보일 판. phase 가 있으면 그 단계의 시간만큼 머문 뒤 다음으로 간다. */
export interface PlaybackStep<D> {
  display: D;
  cue: GridFxCue | null;
  phase: TurnFramePhase | null;
}

// 밀린 턴 하나마다 재생 속도를 이만큼 더한다(1턴 밀림 → 1.9배, 2턴 → 2.8배 …).
const CATCH_UP_PER_TURN = 0.9;
// 이보다 많이 밀리면 가장 오래 기다린 턴들은 끝 판 하나로 줄인다(연출만 생략, 판은 순서대로 지나간다).
const MAX_PENDING_TURNS = 4;

export interface TurnPlayback<D> {
  /** 턴 하나의 판들을 줄 끝에 세운다. 재생 중이 아니면 바로 시작한다. */
  enqueue: (steps: PlaybackStep<D>[]) => void;
  /** 남은 연출을 모두 버린다(되돌리기·초기화처럼 판이 통째로 바뀔 때). */
  cancel: () => void;
  /** 남은 연출을 건너뛰고 마지막 턴의 끝 판을 바로 보인다. */
  flush: () => void;
  /** 재생 중이거나 줄에 턴이 남아 있다. */
  busy: boolean;
  /** 아직 화면에 다 보이지 않은 턴 수(재생 중인 턴 포함). */
  pending: () => number;
  /** 지금 보이는 판의 이동 연출 시간(밀려서 빨라지면 짧아진다) — Grid 의 animationDurationMs 로. */
  durationMs: number;
}

export function useTurnPlayback<D>(show: (display: D, cue: GridFxCue | null) => void, speed: number): TurnPlayback<D> {
  const showRef = useRef(show);
  const speedRef = useRef(speed);
  const queueRef = useRef<PlaybackStep<D>[][]>([]);
  const stepsRef = useRef<PlaybackStep<D>[] | null>(null); // 지금 재생 중인 턴
  const indexRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const advanceRef = useRef<() => void>(() => {});
  const [busy, setBusy] = useState(false);
  const [durationMs, setDurationMs] = useState(() => animationMovementDurationMs(speed));

  useEffect(() => { showRef.current = show; }, [show]);
  useEffect(() => {
    speedRef.current = speed;
    if (!stepsRef.current) setDurationMs(animationMovementDurationMs(speed));
  }, [speed]);

  useEffect(() => {
    advanceRef.current = () => {
      timerRef.current = null;
      if (!stepsRef.current) {
        const next = queueRef.current.shift();
        if (!next) {
          setBusy(false);
          return;
        }
        stepsRef.current = next;
        indexRef.current = 0;
      }
      const steps = stepsRef.current;
      const s = steps[indexRef.current];
      const effectiveSpeed = speedRef.current * (1 + CATCH_UP_PER_TURN * queueRef.current.length);
      setDurationMs(animationMovementDurationMs(effectiveSpeed));
      showRef.current(s.display, s.cue);
      indexRef.current += 1;
      if (indexRef.current >= steps.length) stepsRef.current = null;
      if (!stepsRef.current && queueRef.current.length === 0) {
        setBusy(false);
        return;
      }
      const delay = s.phase ? animationFrameDelayMs(s.phase, effectiveSpeed) : 0;
      timerRef.current = window.setTimeout(() => advanceRef.current(), delay);
    };
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const enqueue = useCallback((steps: PlaybackStep<D>[]) => {
    if (steps.length === 0) return;
    const queue = queueRef.current;
    queue.push(steps);
    const excess = queue.length - MAX_PENDING_TURNS;
    for (let i = 0; i < excess; i++) {
      const turn = queue[i];
      queue[i] = [{ ...turn[turn.length - 1], phase: null }];
    }
    if (timerRef.current === null && !stepsRef.current) {
      setBusy(true);
      advanceRef.current();
    }
  }, []);

  const cancel = useCallback(() => {
    stopTimer();
    queueRef.current = [];
    stepsRef.current = null;
    setBusy(false);
    setDurationMs(animationMovementDurationMs(speedRef.current));
  }, [stopTimer]);

  const flush = useCallback(() => {
    const lastTurn = queueRef.current[queueRef.current.length - 1] ?? stepsRef.current;
    const last = lastTurn?.[lastTurn.length - 1];
    stopTimer();
    queueRef.current = [];
    stepsRef.current = null;
    setBusy(false);
    if (last) showRef.current(last.display, null);
  }, [stopTimer]);

  const pending = useCallback(() => queueRef.current.length + (stepsRef.current ? 1 : 0), []);

  useEffect(() => stopTimer, [stopTimer]);

  return { enqueue, cancel, flush, busy, pending, durationMs };
}
