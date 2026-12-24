import { useCallback, useEffect, useRef } from 'react';
import type { Direction } from '../../types';

// 플레이 입력 (2026-11-30 사용자 요청 "babaisyou 정도의 좋은 조작감").
//
// · 누를 때마다 한 수 — 화면이 재생 중이어도 버리지 않는다(판정은 바로, 화면은 재생 줄이 따라간다).
// · 누르고 있으면 브라우저 자동 반복(운영체제마다 다르고 처음 지연이 길다) 대신 직접 반복한다:
//   HOLD_DELAY_MS 뒤부터, 앞 수의 연출이 끝나는 박자로 계속 걷는다(연출을 끄면 STEP 간격).
// · 방향키를 여러 개 누르고 있으면 나중 키가 이긴다. 그 키를 떼면 아직 누르고 있는 앞 키로 이어 간다.
// · 막힌 입력·영혼이 다른 몸으로 옮겨 간 턴·끝난 판에서는 그 키의 반복을 멈춘다(떼고 다시 눌러야 한다) —
//   벽에 대고 누르고 있어도 헛턴이 쌓이지 않고, 구멍에 빠진 뒤 새 몸이 저절로 걸어가지 않는다.
// · 되돌리기는 누르고 있으면 점점 빨라지며 계속 되감는다.

export type PlayCommand = Direction | 'wait' | 'soul' | 'undo' | 'reset';

export interface CommandOutcome {
  /** false 면 누르고 있어도 이 명령을 다시 내지 않는다. */
  repeat: boolean;
}

/** 첫 걸음이 거의 끝나는 때다. 이보다 늦으면 첫 칸에서 한 번 멎었다가 다시 걷는다. */
const HOLD_DELAY_MS = 165;
const MIN_REPEAT_GAP_MS = 70;
/** 앞 수의 연출이 끝났는지 이 간격으로 본다. 늦게 알수록 걸음이 칸마다 주춤한다. */
const WATCH_MS = 4;
const UNDO_HOLD_DELAY_MS = 300;
const UNDO_REPEAT_MS = [130, 110, 90, 75, 60];

interface HeldKey {
  id: string;
  cmd: PlayCommand;
  since: number;
  stopped: boolean;
}

interface HeldInputOptions {
  /** false 면 입력을 받지 않는다(저장 중 등). */
  enabled: boolean;
  /** 명령을 바로 판정한다. */
  dispatch: (cmd: PlayCommand) => CommandOutcome;
  /** 아직 화면에 다 보이지 않은 턴 수 — 누르고 있는 동안은 이것이 0 이 되면 다음 수를 낸다. */
  pending: () => number;
  /** 누르고 있을 때 수 사이 최소 간격(연출을 끈 화면은 이 간격이 걷는 박자다). */
  repeatGapMs: () => number;
  /** 키 → 명령(null 이면 무시). */
  mapKey: (event: KeyboardEvent) => PlayCommand | null;
}

export interface HeldInput {
  /** 화면 버튼을 누르기 시작했다(포인터). */
  press: (cmd: PlayCommand, id: string) => void;
  /** 화면 버튼에서 손을 뗐다. */
  release: (id: string) => void;
  /** 누르고 있는 것을 모두 잊는다. */
  releaseAll: () => void;
}

export function useHeldInput(options: HeldInputOptions): HeldInput {
  const optionsRef = useRef(options);
  useEffect(() => { optionsRef.current = options; });

  const heldRef = useRef<HeldKey[]>([]);
  const timerRef = useRef<number | null>(null);
  const lastFireRef = useRef(0);
  const undoRef = useRef<{ id: string; count: number; timer: number | null } | null>(null);
  // 타이머가 부르는 함수들 — 자기 자신을 다시 예약하므로 ref 에 둔다(마운트 때 한 번 채운다).
  const tickRef = useRef<() => void>(() => {});
  const undoTickRef = useRef<() => void>(() => {});

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const schedule = useCallback((ms: number) => {
    clearTimer();
    timerRef.current = window.setTimeout(() => tickRef.current(), Math.max(0, ms));
  }, [clearTimer]);

  const stopUndo = useCallback(() => {
    const undo = undoRef.current;
    if (undo && undo.timer !== null) window.clearTimeout(undo.timer);
    undoRef.current = null;
  }, []);

  const fire = useCallback((held: HeldKey) => {
    lastFireRef.current = performance.now();
    const outcome = optionsRef.current.dispatch(held.cmd);
    if (!outcome.repeat) held.stopped = true;
  }, []);

  useEffect(() => {
    tickRef.current = () => {
      timerRef.current = null;
      const top = heldRef.current[heldRef.current.length - 1];
      if (!top || top.stopped || !optionsRef.current.enabled) return;
      const now = performance.now();
      if (now - top.since < HOLD_DELAY_MS) {
        schedule(top.since + HOLD_DELAY_MS - now);
        return;
      }
      // 앞 수의 연출이 다 보일 때까지 기다린다 — 누르고 있는 동안은 연출과 같은 박자로 걷는다.
      if (optionsRef.current.pending() > 0) {
        schedule(WATCH_MS);
        return;
      }
      const gap = Math.max(MIN_REPEAT_GAP_MS, optionsRef.current.repeatGapMs());
      const since = now - lastFireRef.current;
      if (since < gap) {
        schedule(gap - since);
        return;
      }
      fire(top);
      schedule(WATCH_MS);
    };
    undoTickRef.current = () => {
      const undo = undoRef.current;
      if (!undo) return;
      const outcome = optionsRef.current.dispatch('undo');
      if (!outcome.repeat) {
        stopUndo();
        return;
      }
      undo.count += 1;
      undo.timer = window.setTimeout(() => undoTickRef.current(), UNDO_REPEAT_MS[Math.min(undo.count, UNDO_REPEAT_MS.length - 1)]);
    };
  }, [fire, schedule, stopUndo]);

  const press = useCallback((cmd: PlayCommand, id: string) => {
    if (!optionsRef.current.enabled) return;
    if (cmd === 'undo') {
      stopUndo();
      const outcome = optionsRef.current.dispatch('undo');
      if (outcome.repeat) undoRef.current = { id, count: 0, timer: window.setTimeout(() => undoTickRef.current(), UNDO_HOLD_DELAY_MS) };
      return;
    }
    if (cmd === 'reset' || cmd === 'soul') {
      optionsRef.current.dispatch(cmd);
      return;
    }
    heldRef.current = heldRef.current.filter((held) => held.id !== id);
    const held: HeldKey = { id, cmd, since: performance.now(), stopped: false };
    heldRef.current.push(held);
    fire(held);
    schedule(HOLD_DELAY_MS);
  }, [fire, schedule, stopUndo]);

  const release = useCallback((id: string) => {
    if (undoRef.current?.id === id) stopUndo();
    const before = heldRef.current.length;
    heldRef.current = heldRef.current.filter((held) => held.id !== id);
    if (!heldRef.current.length) clearTimer();
    // 맨 위 키를 뗐는데 아직 누르고 있는 키가 있으면 그 방향으로 이어 간다.
    else if (heldRef.current.length !== before) schedule(16);
  }, [clearTimer, schedule, stopUndo]);

  const releaseAll = useCallback(() => {
    heldRef.current = [];
    clearTimer();
    stopUndo();
  }, [clearTimer, stopUndo]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const cmd = optionsRef.current.mapKey(event);
      if (!cmd) return;
      event.preventDefault();
      // 브라우저 자동 반복은 쓰지 않는다 — 누르고 있는 동안의 반복은 위에서 직접 한다.
      if (event.repeat) return;
      press(cmd, event.code || event.key);
    };
    const onKeyUp = (event: KeyboardEvent) => release(event.code || event.key);
    const onBlur = () => releaseAll();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      releaseAll();
    };
  }, [press, release, releaseAll]);

  return { press, release, releaseAll };
}

/** 플레이 화면 공통 키 배치. 글자 키는 물리 키(code)로 본다 — 한글 입력 상태에서도 W/A/S/D·Z·R·M 이 동작한다. */
export function playKeyCommand(event: KeyboardEvent, soulEnabled: boolean): PlayCommand | null {
  // Ctrl/⌘+Z 는 에디터처럼 되돌리기. 그 밖의 Alt/Ctrl/⌘ 조합은 브라우저·앱 단축키다(Ctrl+R 새로고침, Alt+← 뒤로가기 등).
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyZ') return 'undo';
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
    const type = (target as HTMLInputElement).type;
    if (target.tagName !== 'INPUT' || (type !== 'checkbox' && type !== 'range')) return null;
  }
  switch (event.code) {
    case 'ArrowUp': case 'KeyW': return 'up';
    case 'ArrowDown': case 'KeyS': return 'down';
    case 'ArrowLeft': case 'KeyA': return 'left';
    case 'ArrowRight': case 'KeyD': return 'right';
    case 'Space': return 'wait';
    case 'KeyZ': return 'undo';
    case 'KeyR': return 'reset';
    case 'KeyM': return soulEnabled ? 'soul' : null;
  }
  return null;
}
