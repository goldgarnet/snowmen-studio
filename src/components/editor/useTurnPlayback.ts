import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { TurnFrame } from '../../engine/turn';
import type { Direction, Level } from '../../types';
import { getBoardLook } from '../../lib/boardLook';
import { tickMsAt } from '../../utils/animation';
import { planTurn } from './board/score';
import { classicTurn } from './classic/classicTurn';
import { makeFxCue, type GridFxCue } from './gridFx';

// 턴 연출 재생 줄 (2026-11-30 사용자 요청 "babaisyou 정도의 좋은 조작감").
//
// 판정은 입력하는 그 순간 끝난다 — 화면만 뒤따라간다. 재생 중에 새 턴이 들어오면 버리지 않고
// 줄 끝에 세우고, 밀린 턴이 많을수록 빨리 재생해 따라잡는다(Baba Is You 처럼 빨리 누르면 빨리 걷는다).
//
// 움직임은 턴이 시작할 때 통째로 걸린다(board/conductor.ts). 이 줄은 그사이 판의 상태(버튼 · 문 · 녹기 …)를
// 제때 바꿔 보일 뿐이라, 화면이 늦게 그려져도 움직임은 끊기지 않는다.

/** 화면에 한 번 보일 판. */
export interface PlaybackStep<D> {
  display: D;
  cue: GridFxCue | null;
  /** 턴이 시작하고 몇 틱 뒤에 보이는가. */
  at: number;
}

export interface PlaybackTurn<D> {
  steps: PlaybackStep<D>[];
  /** 다음 턴이 시작할 수 있는 때(틱). */
  end: number;
}

/** 움직임 없이 바로 보이는 턴(연출을 껐을 때 · 영혼 순환). */
export function atOnce<D>(display: D, cue: GridFxCue | null = null): PlaybackTurn<D> {
  return { steps: [{ display, cue, at: 0 }], end: 0 };
}

/**
 * 턴 하나를 화면에 보일 차례. `shown` 은 턴이 시작할 때 화면에 있는 판, `display` 는 판을 화면의 상태로 만든다
 * (`last` 면 턴이 끝난 상태).
 */
export function playbackOf<D>(
  shown: Level, move: Direction | 'wait', { frames, level }: { frames: readonly TurnFrame[]; level: Level }, display: (level: Level, last: boolean) => D,
): PlaybackTurn<D> {
  const done = display(level, true);
  if (move === 'wait') return atOnce(done, makeFxCue('turn-end'));
  if (getBoardLook() === 'classic') return classicTurn(shown, move, frames, level, display);
  const plan = planTurn(shown, frames, move);
  // 막힌 입력(프레임 없음): 판은 그대로고, 앞의 것에 부딪혔다 돌아온다.
  if (frames.length === 0) return atOnce(done, makeFxCue('turn-end', plan));
  return {
    steps: [
      { display: display(shown, false), cue: makeFxCue(null, plan), at: 0 },
      ...plan.shots.map(({ level: board, phase, at }, index) => ({
        display: index === plan.shots.length - 1 ? done : display(board, false), cue: makeFxCue(phase), at,
      })),
    ],
    end: plan.end,
  };
}

// 밀린 턴 하나마다 재생 속도를 이만큼 더한다(1턴 밀림 → 1.9배, 2턴 → 2.8배 …).
const CATCH_UP_PER_TURN = 0.9;
// 때를 잴 때 봐주는 오차(틱).
const EARLY = 0.001;
// 앞 턴이 끝나고 이만큼(틱) 안에 시작하는 턴은 앞 턴이 끝난 그때 시작한 것으로 친다 — 키를 누르고 걸을 때,
// 다음 수를 판정하고 그리느라 늦은 만큼 칸마다 주춤하지 않는다.
const SEAM = 0.2;
// 이보다 많이 밀리면 가장 오래 기다린 턴들은 끝 판 하나로 줄인다(연출만 생략, 판은 순서대로 지나간다).
const MAX_PENDING_TURNS = 4;

interface Screen<D> {
  /** 판 하나를 보인다. */
  show: (step: PlaybackStep<D>) => void;
  /** 지금 한 틱이 몇 ms 인가. */
  pace: (tickMs: number) => void;
  busy: (busy: boolean) => void;
}

/** 줄 자체 — 화면(React)을 모른다. */
export class TurnQueue<D> {
  private readonly screen: Screen<D>;
  private readonly waiting: PlaybackTurn<D>[] = [];
  /** 재생 중인 턴: 다음에 보일 판과, `since` 까지 흐른 틱. 앞 턴에 바로 이어진 턴이면 `seam` 은 앞 턴이 끝난 때. */
  private playing: { turn: PlaybackTurn<D>; next: number; ticks: number; since: number; seam: number | null } | null = null;
  /** 움직임이 있던 마지막 턴이 끝난 때(ms). */
  private ended = -Infinity;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private speed: number;
  private tickMs: number;

  constructor(screen: Screen<D>, speed: number) {
    this.screen = screen;
    this.speed = speed;
    this.tickMs = tickMsAt(speed);
  }

  /** 아직 다 재생하지 않은 턴 수(재생 중인 턴 포함). */
  get pending(): number {
    return this.waiting.length + (this.playing ? 1 : 0);
  }

  enqueue(turn: PlaybackTurn<D>): void {
    this.waiting.push(turn);
    for (let i = 0; i < this.waiting.length - MAX_PENDING_TURNS; i++) {
      const last = this.waiting[i].steps.at(-1)!;
      this.waiting[i] = atOnce(last.display, last.cue && makeFxCue('turn-end'));
    }
    if (this.playing) this.setPace();
    else this.advance();
  }

  setSpeed(speed: number): void {
    if (speed === this.speed) return;
    this.speed = speed;
    this.setPace();
  }

  /** 남은 턴을 모두 버린다. 보이지 않은 마지막 판을 돌려준다. */
  clear(): PlaybackStep<D> | null {
    const last = (this.waiting.at(-1) ?? this.playing?.turn)?.steps.at(-1) ?? null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.waiting.length = 0;
    this.playing = null;
    this.ended = -Infinity;
    this.setPace();
    return last;
  }

  /** 밀린 턴 수나 속도가 바뀌었다: 흐른 틱은 그대로 두고 그다음부터 새 빠르기로 간다. */
  private setPace(): void {
    const tickMs = tickMsAt(this.speed * (1 + CATCH_UP_PER_TURN * this.waiting.length));
    if (tickMs === this.tickMs) return;
    this.catchUp();
    this.tickMs = tickMs;
    this.screen.pace(tickMs);
    if (this.timer !== null) this.schedule();
  }

  private catchUp(): void {
    if (!this.playing) return;
    const now = performance.now();
    this.playing.ticks += (now - this.playing.since) / this.tickMs;
    this.playing.since = now;
  }

  /** 때가 된 판을 보이고, 다음 때를 기다린다. */
  private advance(): void {
    this.timer = null;
    for (;;) {
      if (!this.playing) {
        const turn = this.waiting.shift();
        if (!turn) {
          this.screen.busy(false);
          return;
        }
        const now = performance.now();
        const seam = now - this.ended < SEAM * this.tickMs ? this.ended : null;
        this.playing = { turn, next: 0, ticks: 0, since: seam ?? now, seam };
        this.setPace();
        this.screen.busy(true);
      }
      this.catchUp();
      const { playing } = this;
      const { steps, end } = playing.turn;
      const now = playing.ticks + EARLY;
      if (playing.next < steps.length && steps[playing.next].at <= now) {
        const step = steps[playing.next];
        const { seam } = playing;
        const first = playing.next === 0;
        playing.next += 1;
        this.screen.show(first && seam !== null && step.cue ? { ...step, cue: { ...step.cue, since: seam } } : step);
        if (this.playing !== playing) return; // 그 판을 보고 누군가 줄을 비우거나 새로 시작했다
        // 움직임은 첫 판이 화면에 오를 때 시작한다 — 판을 그리느라 걸린 시간은 세지 않는다.
        if (first && seam === null) { playing.ticks = 0; playing.since = performance.now(); }
      } else if (playing.next >= steps.length && end <= now) {
        this.ended = end > 0 ? playing.since - (playing.ticks - end) * this.tickMs : -Infinity;
        this.playing = null;
      } else {
        this.schedule();
        return;
      }
    }
  }

  private schedule(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    const { turn: { steps, end }, next, ticks } = this.playing!;
    this.timer = setTimeout(() => this.advance(), Math.max(0, ((steps[next]?.at ?? end) - ticks) * this.tickMs));
  }
}

export interface TurnPlayback<D> {
  /** 턴 하나를 줄 끝에 세운다. 재생 중이 아니면 바로 시작한다. */
  enqueue: (turn: PlaybackTurn<D>) => void;
  /** 남은 연출을 모두 버린다(되돌리기·초기화처럼 판이 통째로 바뀔 때). */
  cancel: () => void;
  /** 남은 연출을 건너뛰고 마지막 턴의 끝 판을 바로 보인다. */
  flush: () => void;
  /** 재생 중이거나 줄에 턴이 남아 있다. */
  busy: boolean;
  /** 아직 화면에 다 보이지 않은 턴 수(재생 중인 턴 포함). */
  pending: () => number;
  /** 지금 한 틱(ms). 밀려서 빨라지면 짧아진다 — Grid 의 tickMs 로. */
  tickMs: number;
}

export function useTurnPlayback<D>(show: (display: D, cue: GridFxCue | null) => void, speed: number): TurnPlayback<D> {
  const [busy, setBusy] = useState(false);
  const [tickMs, setTickMs] = useState(() => tickMsAt(speed));
  const showRef = useRef(show);
  useEffect(() => { showRef.current = show; }, [show]);
  const queueRef = useRef<TurnQueue<D> | null>(null);
  const speedRef = useRef(speed);
  const queue = useCallback(() => (queueRef.current ??= new TurnQueue<D>({
    // 그 자리에서 그린다: 미뤄 그리면 때를 놓친다.
    show: ({ display, cue }) => flushSync(() => showRef.current(display, cue)),
    pace: setTickMs,
    busy: setBusy,
  }, speedRef.current)), []);

  useEffect(() => {
    speedRef.current = speed;
    queue().setSpeed(speed);
  }, [queue, speed]);
  useEffect(() => () => { queueRef.current?.clear(); }, []);

  const enqueue = useCallback((turn: PlaybackTurn<D>) => queue().enqueue(turn), [queue]);
  const cancel = useCallback(() => {
    queue().clear();
    setBusy(false);
  }, [queue]);
  const flush = useCallback(() => {
    const last = queue().clear();
    setBusy(false);
    if (last) showRef.current(last.display, null);
  }, [queue]);
  const pending = useCallback(() => queueRef.current?.pending ?? 0, []);

  return { enqueue, cancel, flush, busy, pending, tickMs };
}
