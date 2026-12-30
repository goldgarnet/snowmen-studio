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
import Steady from '../common/Steady';
import Grid from '../editor/Grid';
import MoveCodeModal from '../editor/MoveCodeModal';
import PlayIcon from '../editor/PlayIcon';
import PlayOptions from '../editor/PlayOptions';
import { makeFxCue, type GridFxCue } from '../editor/gridFx';
import { useBarFit } from '../editor/useBarFit';
import { atOnce, playbackOf, useTurnPlayback } from '../editor/useTurnPlayback';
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

// 붙여넣은 움직임을 재생할 때: 화면이 앞 수를 다 보였는지 보는 간격, 연출 없이 바로 보이는 수 사이의 간격.
const REPLAY_WATCH_MS = 4;
const REPLAY_STILL_MS = 140;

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
  const [moveCodeOpen, setMoveCodeOpen] = useState(false);
  // 재생하고 있는 움직임 코드. 재생 중에 직접 움직이면 거기서 멈추고 이어서 둔다.
  const [replay, setReplay] = useState<SolutionMove[] | null>(null);
  const [replayNote, setReplayNote] = useState<string | null>(null);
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

  const apply = useCallback((cmd: PlayCommand): CommandOutcome => {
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

    if (m === 'soul') {
      enqueue(atOnce(nextState, animationEnabled ? makeFxCue('turn-end') : null));
      return STOP;
    }
    const frames = animatedState.frames ?? [];
    enqueue(animationEnabled
      ? playbackOf(current.level, m, { frames, level: nextState.level }, (level, last) => (
        last ? nextState : { level, status: 'playing', turnCount: nextState.turnCount }
      ))
      : atOnce(nextState));
    const blocked = m !== 'wait' && frames.length === 0;
    return { repeat: !blocked && nextState.status === 'playing' && !soulChangedBody(current.level, nextState.level) };
  }, [animationEnabled, cancelPlayback, enqueue, setRec, show, soulEnabled]);

  /** 사람이 낸 명령. */
  const dispatch = useCallback((cmd: PlayCommand): CommandOutcome => {
    setReplay(null);
    setReplayNote(null);
    return apply(cmd);
  }, [apply]);

  const applyRef = useRef(apply);
  useEffect(() => { applyRef.current = apply; }, [apply]);
  const { pending } = playback;
  useEffect(() => {
    if (!replay) return;
    let next = 0;
    let timer = 0;
    const tick = () => {
      if (pending() > 0) {
        timer = window.setTimeout(tick, REPLAY_WATCH_MS);
        return;
      }
      const over = recordingRef.current.states.at(-1)?.status !== 'playing';
      if (over || next >= replay.length) {
        if (next < replay.length) setReplayNote(`코드의 남은 ${replay.length - next}개는 쓰지 않았어요.`);
        setReplay(null);
        return;
      }
      applyRef.current(replay[next]);
      next += 1;
      timer = window.setTimeout(tick, pending() > 0 ? REPLAY_WATCH_MS : REPLAY_STILL_MS);
    };
    timer = window.setTimeout(tick, REPLAY_STILL_MS);
    return () => window.clearTimeout(timer);
  }, [pending, replay]);

  const input = useHeldInput({
    enabled: !!startLevel && !moveCodeOpen,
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

  const openMoveCode = () => {
    input.releaseAll();
    setReplay(null);
    setMoveCodeOpen(true);
  };

  const playMoveCode = (code: SolutionMove[]) => {
    if (!startLevel) return;
    const next = createRecordingState(startLevel, []);
    setMoveCodeOpen(false);
    setError(null);
    setReplayNote(null);
    setRec(next);
    cancelPlayback();
    show(next.states[0], null);
    setReplay(code);
  };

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
    setReplay(null);
    setReplayNote(null);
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

  const barRef = useBarFit([heading, backLabel, checkpoint?.turnCount, `${state?.turnCount}`.length, `${moves.length}`.length].join('/'));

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
        <div className="sim-topbar" data-fit ref={barRef}>
          <button className="btn btn-ghost sim-back" onClick={onCancel} disabled={saving} aria-label={backLabel} title={backLabel}><span>←<span className="sim-far"> {backLabel}</span></span></button>
          <span className="sim-title" title={heading}>{heading}</span>
          <span className="sim-info">
            <Steady fits={[<>턴 999<span className="sim-wide-only sim-word"> · 입력 999</span></>]} align="right">
              턴 {state.turnCount}<span className="sim-wide-only sim-word"> · 입력 {moves.length}</span>
            </Steady>
          </span>
          <PlayOptions animationEnabled={animationEnabled} onAnimationToggle={handleAnimationToggle}
            animationSpeed={animationSpeed} onAnimationSpeed={setAnimationSpeed}>
            <button className="sim-wide-only sim-spare" {...holdButton('undo')} disabled={moves.length === 0 || saving}>되돌리기<span className="sim-word"> (Z)</span></button>
            <button className="sim-wide-only sim-spare" onClick={() => dispatch('reset')} disabled={moves.length === 0 || saving}>초기화<span className="sim-word"> (R)</span></button>
            <button onClick={saveCheckpoint} disabled={disabled} title={`세이브포인트 ${checkpoint ? '덮어쓰기' : '저장'}`}>
              <span className="sim-spare">세이브포인트 </span>{checkpoint ? '덮어쓰기' : '저장'}
            </button>
            {checkpoint && (
              <button onClick={resumeCheckpoint} disabled={saving}>
                턴 {checkpoint.turnCount}부터 이어하기
              </button>
            )}
            <button onClick={openMoveCode} disabled={saving}>움직임 코드</button>
            <button className={`btn btn-primary sim-wide-only ${cleared ? 'is-calling' : ''}`} onClick={save} disabled={!cleared || saving}>
              <Steady fits={['풀이 등록']} align="center">{saving ? '등록 중…' : '풀이 등록'}</Steady>
            </button>
          </PlayOptions>
        </div>

        <div key={state.status} className={`sim-notice ${cleared ? 'is-cleared' : state.status === 'gameover' ? 'is-over' : ''} ${animationEnabled && !playing ? 'is-fresh' : ''}`}>
          <span>
            {recordedState?.infiniteLoop && '♾️ 무한 루프! 눈덩이가 끝없이 돌다가 멈췄습니다. · '}
            {cleared
              ? <>🎉 클리어! {state.turnCount}턴<span className="sim-wide-only"> · “풀이 등록”을 누르면 이 플레이가 저장됩니다.</span></>
              : state.status === 'gameover'
                ? checkpoint
                  ? '💀 게임 오버 — 세이브포인트부터 이어할 수 있어요.'
                  : <>💀 게임 오버 — 되돌리기<span className="sim-wide-only">(Z)</span>나 초기화<span className="sim-wide-only">(R)</span>로 다시 시도하세요.</>
                : replay
                  ? <>움직임 코드 재생 중 · <Steady fits={[`${replay.length}`]} align="right">{moves.length}</Steady>/{replay.length} <button className="sim-stop" onClick={() => setReplay(null)}>멈추기</button></>
                  : <>
                    <span className="sim-wide-only">맵을 플레이하세요. 클리어하면 이 플레이를 풀이로 등록할 수 있어요.</span>
                    <span className="sim-narrow-only">밀어서 이동 · 두 번 탭하면 대기</span>
                  </>}
            {replayNote && !playing && ` · ${replayNote}`}
            {soulEnabled && <span className="sim-wide-only"> · 🌀 영혼 이동(M) 사용 가능</span>}
          </span>
        </div>

        {error && <div className="play-view-error" role="alert" style={{ padding: '8px 22px' }}>{error}</div>}

        <div className="sim-body">
          <div
            className="sim-grid-area"
            onPointerDown={handleTouchStart}
            onPointerUp={handleTouchEnd}
            onPointerCancel={cancelTouch}>
            <Grid level={state.level} tickMs={playback.tickMs} fxCue={fxCue} fxEnabled={animationEnabled} />
          </div>

          <div className="sim-touch-pad">
            <div className="dpad">
              <button className="dpad-btn dpad-up" {...holdButton('up')} disabled={disabled} aria-label="위"><PlayIcon name="up" size={26} /></button>
              <button className="dpad-btn dpad-left" {...holdButton('left')} disabled={disabled} aria-label="왼쪽"><PlayIcon name="left" size={26} /></button>
              <button className="dpad-btn dpad-center" {...holdButton('wait')} disabled={disabled} aria-label="대기"><PlayIcon name="pause" size={20} /><span>대기</span></button>
              <button className="dpad-btn dpad-right" {...holdButton('right')} disabled={disabled} aria-label="오른쪽"><PlayIcon name="right" size={26} /></button>
              <button className="dpad-btn dpad-down" {...holdButton('down')} disabled={disabled} aria-label="아래"><PlayIcon name="down" size={26} /></button>
            </div>
            <div className="dpad-aux">
              {soulEnabled && (
                <button onClick={() => dispatch('soul')} disabled={disabled}><PlayIcon name="soul" size={16} /> 영혼 이동<span className="sim-wide-only"> (M)</span></button>
              )}
              <button {...holdButton('undo')} disabled={moves.length === 0 || saving}><PlayIcon name="undo" size={16} /> 되돌리기</button>
              <button onClick={() => dispatch('reset')} disabled={moves.length === 0 || saving}><PlayIcon name="reset" size={16} /> 초기화</button>
              {cleared && (
                <button className="sim-narrow-only btn-primary" onClick={save} disabled={saving}>{saving ? '등록 중…' : '풀이 등록'}</button>
              )}
            </div>
          </div>
        </div>
      </div>
      {moveCodeOpen && (
        <MoveCodeModal moves={moves} soulEnabled={soulEnabled} onPlay={playMoveCode} onClose={() => setMoveCodeOpen(false)} />
      )}
    </div>
  );
}
