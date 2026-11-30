import { useState, useMemo, useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { gameStateFromCode } from '../../utils/game';
import { applyMapSkins } from '../../lib/mapSkins';
import { readPlayCheckpoint, writePlayCheckpoint, type PlayCheckpoint } from '../../utils/playCheckpoint';
import {
  advanceSolutionState,
  createSolutionState,
  encodeSolution,
  decodeSolution,
  SolutionMove,
  StepState,
} from '../../utils/solution';
import { soulChangedBody } from '../../utils/level';
import Grid from '../editor/Grid';
import { blockedMoveDirection, makeFxCue, type GridFxCue } from '../editor/gridFx';
import { ANIMATION_SPEED_STEP, MAX_ANIMATION_SPEED, MIN_ANIMATION_SPEED } from '../../utils/animation';
import { useTurnPlayback, type PlaybackStep } from '../editor/useTurnPlayback';
import { useHeldInput, playKeyCommand, type CommandOutcome, type PlayCommand } from '../editor/useHeldInput';
import { loadAnimationPrefs, saveAnimationPrefs } from '../editor/playPrefs';
import '../editor/Simulator.css';
import '../editor/PlayView.css';

interface SolutionRecorderProps {
  code: string;
  mapId: string | null;
  playerId?: string;
  initial?: string | null;          // existing solution to start from (수정 시)
  onSave: (moves: string, turnCount: number) => Promise<void>;
  onCancel: () => void;
  title?: string;
  backLabel?: string;
}

interface RecordingState {
  moves: SolutionMove[];
  // states[n] is the derived state after moves.slice(0, n). Keeping this timeline
  // makes both a new move and undo O(1) turns instead of replaying from move zero.
  states: StepState[];
}

interface TouchStart {
  pointerId: number;
  x: number;
  y: number;
  at: number;
}

function createRecordingState(startLevel: NonNullable<ReturnType<typeof gameStateFromCode>>['level'], moves: SolutionMove[]): RecordingState {
  const states: StepState[] = [createSolutionState(startLevel)];
  for (const move of moves) {
    states.push(advanceSolutionState(states[states.length - 1], move));
  }
  return { moves, states };
}

// Records a 풀이 by letting the owner play the map. Every action is captured into a
// move list; each derived state is retained alongside it so undo/reset stay perfectly
// in sync without replaying the entire solution on every input. Saving is only allowed
// once the played sequence actually clears the map.
export default function SolutionRecorder({
  code, mapId, playerId, initial, onSave, onCancel, title, backLabel = '상세로',
}: SolutionRecorderProps) {
  const heading = title ?? '플레이';
  const startLevel = useMemo(() => applyMapSkins(gameStateFromCode(code)?.level ?? null, code), [code]);
  const initialMoves = useMemo(() => (initial ? decodeSolution(initial) : null) ?? [], [initial]);
  const initialRecording = useMemo<RecordingState>(() => (
    startLevel ? createRecordingState(startLevel, initialMoves) : { moves: initialMoves, states: [] }
  ), [initialMoves, startLevel]);
  const [recording, setRecording] = useState<RecordingState>(() => initialRecording);
  const [displayState, setDisplayState] = useState<StepState | null>(
    () => initialRecording.states[initialRecording.states.length - 1] ?? null,
  );
  const [checkpoint, setCheckpoint] = useState<PlayCheckpoint | null>(
    () => playerId ? readPlayCheckpoint(playerId, mapId, code) : null,
  );
  const [animationEnabled, setAnimationEnabled] = useState(() => loadAnimationPrefs().enabled);
  const [animationSpeed, setAnimationSpeed] = useState(() => loadAnimationPrefs().speed);
  const [fxCue, setFxCue] = useState<GridFxCue | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const touchStartRef = useRef<TouchStart | null>(null);
  const lastTapRef = useRef<{ x: number; y: number; at: number } | null>(null);

  // 판정·기록은 입력하는 순간 이 기록(recordingRef)에서 끝난다. 화면(displayState)은 재생 줄이 뒤따라 보인다
  // (2026-11-30 사용자 요청 — Baba Is You 같은 조작감. 예전엔 재생 중 입력을 버렸다).
  const recordingRef = useRef<RecordingState>(recording);
  const setRec = useCallback((next: RecordingState) => {
    recordingRef.current = next;
    setRecording(next);
  }, []);

  const moves = recording.moves;
  const recordedState = recording.states[recording.states.length - 1] ?? null;
  const state = displayState;

  const playing = state?.status === 'playing';
  const cleared = state?.status === 'cleared';
  const soulEnabled = !!startLevel?.soulSwapEnabled;

  const show = useCallback((next: StepState, cue: GridFxCue | null) => {
    setFxCue(cue);
    setDisplayState(next);
  }, []);
  const playback = useTurnPlayback<StepState>(show, animationSpeed);
  const { cancel: cancelPlayback, flush: flushPlayback, enqueue } = playback;

  useEffect(() => {
    saveAnimationPrefs({ enabled: animationEnabled, speed: animationSpeed });
  }, [animationEnabled, animationSpeed]);

  const handleAnimationToggle = useCallback((enabled: boolean) => {
    setAnimationEnabled(enabled);
    if (!enabled) {
      flushPlayback();
      setFxCue(null);
    }
  }, [flushPlayback]);

  const savingRef = useRef(saving);
  useEffect(() => { savingRef.current = saving; }, [saving]);

  const dispatch = useCallback((cmd: PlayCommand): CommandOutcome => {
    const STOP: CommandOutcome = { repeat: false };
    if (savingRef.current) return STOP;
    const rec = recordingRef.current;
    if (cmd === 'undo' || cmd === 'reset') {
      if (rec.moves.length === 0) return STOP;
      const keep = cmd === 'undo' ? rec.states.length - 1 : 1;
      const next: RecordingState = { moves: rec.moves.slice(0, keep - 1), states: rec.states.slice(0, keep) };
      setRec(next);
      cancelPlayback();
      show(next.states[next.states.length - 1], null);
      return { repeat: cmd === 'undo' && next.moves.length > 0 };
    }
    const current = rec.states[rec.states.length - 1];
    if (!current || current.status !== 'playing') return STOP;
    if (cmd === 'soul' && !soulEnabled) return STOP;
    const m: SolutionMove = cmd;
    setError(null);
    const animatedState = advanceSolutionState(current, m, true);
    const nextState: StepState = {
      level: animatedState.level,
      status: animatedState.status,
      turnCount: animatedState.turnCount,
    };
    setRec({ moves: [...rec.moves, m], states: [...rec.states, nextState] });

    const frames = animatedState.frames ?? [];
    if (animationEnabled && frames.some(frame => frame.phase === 'movement')) {
      const bump = blockedMoveDirection(current.level, nextState.level, m);
      const last = frames.length - 1;
      enqueue(frames.map((frame, index): PlaybackStep<StepState> => ({
        display: { level: frame.level, status: index === last ? nextState.status : 'playing', turnCount: nextState.turnCount },
        cue: makeFxCue(frame.phase, index === 0 ? bump : null),
        phase: frame.phase,
      })));
    } else {
      // 대기 턴처럼 움직임이 없는 턴도 녹기·크기 변화 연출은 보인다. 막힌 입력(프레임 없음)은 그 방향으로 툭 튕긴다.
      enqueue([{
        display: nextState,
        cue: animationEnabled && m !== 'soul' ? makeFxCue('turn-end', blockedMoveDirection(current.level, nextState.level, m)) : null,
        phase: null,
      }]);
    }
    if (m === 'soul') return STOP;
    const blocked = m !== 'wait' && frames.length === 0;
    return { repeat: !blocked && nextState.status === 'playing' && !soulChangedBody(current.level, nextState.level) };
  }, [animationEnabled, cancelPlayback, enqueue, setRec, show, soulEnabled]);

  const input = useHeldInput({
    enabled: !!startLevel,
    dispatch,
    pending: playback.pending,
    repeatGapMs: () => (animationEnabled ? 0 : 140),
    mapKey: (event) => playKeyCommand(event, soulEnabled),
  });

  // 화면 버튼: 누르고 있으면 키처럼 계속 간다.
  const holdButton = (cmd: PlayCommand) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      input.press(cmd, `pointer:${cmd}`);
    },
    onPointerUp: () => input.release(`pointer:${cmd}`),
    onPointerCancel: () => input.release(`pointer:${cmd}`),
    onLostPointerCapture: () => input.release(`pointer:${cmd}`),
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => { if (event.detail === 0) dispatch(cmd); },
  });

  const saveCheckpoint = () => {
    if (recordedState?.status !== 'playing' || saving) return;
    const next = { moves, turnCount: recordedState.turnCount };
    setCheckpoint(next);
    const persisted = playerId && writePlayCheckpoint(playerId, mapId, code, next);
    setError(persisted ? null : '브라우저에 저장하지 못했습니다. 이 플레이 화면에서는 세이브포인트부터 이어할 수 있습니다.');
  };

  const resumeCheckpoint = () => {
    if (!startLevel || !checkpoint || saving) return;
    const next = createRecordingState(startLevel, checkpoint.moves);
    const nextState = next.states[next.states.length - 1];
    if (nextState.status !== 'playing') {
      setError('이 세이브포인트에서는 더 진행할 수 없습니다. 새 지점을 저장해 주세요.');
      return;
    }
    input.releaseAll();
    touchStartRef.current = null;
    lastTapRef.current = null;
    setRec(next);
    cancelPlayback();
    show(nextState, null);
    setError(null);
  };

  const save = async () => {
    if (!cleared) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(encodeSolution(moves), recordedState?.turnCount ?? 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장에 실패했습니다.');
      setSaving(false);
    }
  };

  const disabled = !playing || saving;

  const handleTouchStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch' || disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    touchStartRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp };
  }, [disabled]);

  const handleTouchEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (event.pointerType !== 'touch' || !start || start.pointerId !== event.pointerId) return;
    touchStartRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);

    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 28) {
      dispatch(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
      lastTapRef.current = null;
      return;
    }

    const previousTap = lastTapRef.current;
    const isDoubleTap = previousTap
      && event.timeStamp - previousTap.at <= 320
      && Math.hypot(event.clientX - previousTap.x, event.clientY - previousTap.y) <= 32;
    if (isDoubleTap) {
      lastTapRef.current = null;
      dispatch('wait');
    } else {
      lastTapRef.current = { x: event.clientX, y: event.clientY, at: event.timeStamp };
    }
  }, [dispatch]);

  const cancelTouch = useCallback(() => { touchStartRef.current = null; }, []);

  if (!startLevel || !state) {
    return (
      <div className="play-view">
        <div className="play-view-bar">
          <button className="btn btn-ghost" onClick={onCancel}>← {backLabel}</button>
          <span className="play-view-title">플레이</span>
        </div>
        <div className="play-view-error">맵 코드를 해석할 수 없어 플레이할 수 없습니다.</div>
      </div>
    );
  }

  return (
    <div className="play-view">
      <div className="simulator">
        <div className="sim-topbar">
          <button className="btn btn-ghost sim-back" onClick={onCancel} disabled={saving}>← {backLabel}</button>
          <span className="sim-title">{heading}</span>
          <div className="sim-controls">
            <span className="sim-info">턴 {state.turnCount} · 입력 {moves.length}</span>
            <label className={`sim-animation-toggle ${animationEnabled ? 'is-on' : ''}`}>
              <input type="checkbox" checked={animationEnabled} onChange={(event) => handleAnimationToggle(event.target.checked)} />
              <span>이동 애니메이션</span>
            </label>
            {animationEnabled && (
              <label className="sim-animation-speed">
                <span>속도</span>
                <input
                  type="range"
                  min={MIN_ANIMATION_SPEED}
                  max={MAX_ANIMATION_SPEED}
                  step={ANIMATION_SPEED_STEP}
                  value={animationSpeed}
                  onChange={(event) => setAnimationSpeed(Number(event.target.value))}
                  aria-label="이동 애니메이션 속도"
                />
                <output>{animationSpeed.toFixed(2).replace(/\.00$/, '')}배</output>
              </label>
            )}
            <button {...holdButton('undo')} disabled={moves.length === 0 || saving}>되돌리기 (Z)</button>
            <button onClick={() => dispatch('reset')} disabled={moves.length === 0 || saving}>초기화 (R)</button>
            <button onClick={saveCheckpoint} disabled={disabled}>
              {checkpoint ? '세이브포인트 덮어쓰기' : '세이브포인트 저장'}
            </button>
            {checkpoint && (
              <button onClick={resumeCheckpoint} disabled={saving}>
                턴 {checkpoint.turnCount}부터 이어하기
              </button>
            )}
            <button className="btn btn-primary" onClick={save} disabled={!cleared || saving}>
              {saving ? '등록 중…' : '풀이 등록'}
            </button>
          </div>
        </div>

        <div className="sim-notice">
          {recordedState?.infiniteLoop && '♾️ 무한 루프! 눈덩이가 끝없이 돌다가 멈췄습니다. · '}
          {cleared
            ? '✅ 맵을 클리어했습니다. “풀이 등록”을 누르면 이 플레이가 저장됩니다.'
            : state.status === 'gameover'
              ? checkpoint
                ? '💀 게임 오버 — 세이브포인트부터 이어할 수 있어요.'
                : '💀 게임 오버 — 되돌리기(Z)나 초기화(R)로 다시 시도하세요.'
              : '맵을 플레이하세요. 클리어하면 이 플레이를 풀이로 등록할 수 있어요.'}
          {soulEnabled && ' · 🌀 영혼 이동(M) 사용 가능'}
        </div>

        {error && <div className="play-view-error" role="alert" style={{ padding: '8px 22px' }}>{error}</div>}

        <div className="sim-body">
          <div
            className="sim-grid-area"
            onPointerDown={handleTouchStart}
            onPointerUp={handleTouchEnd}
            onPointerCancel={cancelTouch}>
            <Grid level={state.level} highlightPlayer animateObjects={playback.busy && animationEnabled} animationDurationMs={playback.durationMs} fxCue={fxCue} fxEnabled={animationEnabled} />
          </div>

          <div className="sim-touch-pad">
            <p className="sim-swipe-hint">스와이프하여 이동 · 두 번 탭하여 대기 · 버튼은 누르고 있으면 계속 갑니다</p>
            <div className="dpad">
              <button className="dpad-btn dpad-up" {...holdButton('up')} disabled={disabled} aria-label="위">▲</button>
              <button className="dpad-btn dpad-left" {...holdButton('left')} disabled={disabled} aria-label="왼쪽">◀</button>
              <button className="dpad-btn dpad-center" {...holdButton('wait')} disabled={disabled} aria-label="대기">⏸</button>
              <button className="dpad-btn dpad-right" {...holdButton('right')} disabled={disabled} aria-label="오른쪽">▶</button>
              <button className="dpad-btn dpad-down" {...holdButton('down')} disabled={disabled} aria-label="아래">▼</button>
            </div>
            <div className="dpad-aux">
              {soulEnabled && (
                <button onClick={() => dispatch('soul')} disabled={disabled}>🌀 영혼이동 (M)</button>
              )}
              <button {...holdButton('undo')} disabled={moves.length === 0 || saving}>↩ 되돌리기</button>
              <button onClick={() => dispatch('reset')} disabled={moves.length === 0 || saving}>⟳ 초기화</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
