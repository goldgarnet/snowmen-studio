import { useEffect, useCallback, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { GameState, Direction } from '../../types';
import { executeTurn, executeSkipTurn, cycleSoul, isLevelCleared } from '../../engine/turn';
import { ANIMATION_SPEED_STEP, MAX_ANIMATION_SPEED, MIN_ANIMATION_SPEED } from '../../utils/animation';
import { soulChangedBody } from '../../utils/level';
import Grid from './Grid';
import { blockedMoveDirection, makeFxCue, type GridFxCue } from './gridFx';
import { useTurnPlayback, type PlaybackStep } from './useTurnPlayback';
import { useHeldInput, playKeyCommand, type CommandOutcome, type PlayCommand } from './useHeldInput';
import { loadAnimationPrefs, saveAnimationPrefs } from './playPrefs';
import './Simulator.css';

interface SimulatorProps {
  gameState: GameState;
  setGameState: (gs: GameState) => void;
  onBack?: () => void;
  backLabel?: string;
  title?: string;
}

interface TouchStart {
  pointerId: number;
  x: number;
  y: number;
  at: number;
}

// 연출을 끈 화면에서 방향키를 누르고 있을 때 수 사이 간격.
const NO_ANIMATION_REPEAT_MS = 140;
const STOP: CommandOutcome = { repeat: false };

export default function Simulator({ gameState, setGameState, onBack, backLabel = '나가기', title }: SimulatorProps) {
  const [animationEnabled, setAnimationEnabled] = useState(() => loadAnimationPrefs().enabled);
  const [animationSpeed, setAnimationSpeed] = useState(() => loadAnimationPrefs().speed);
  const [fxCue, setFxCue] = useState<GridFxCue | null>(null);
  const touchStartRef = useRef<TouchStart | null>(null);
  const lastTapRef = useRef<{ x: number; y: number; at: number } | null>(null);

  // 판정은 입력하는 순간 이 판(logical)에서 끝난다. 화면(gameState)은 재생 줄이 뒤따라 보인다.
  const logicalRef = useRef<GameState>(gameState);
  // 이 화면이 내보낸 판들. 재생 중에는 판이 연달아 바뀌어 부모가 조금 늦은 판으로 다시 그릴 수 있다 —
  // 그 판을 '바깥(에디터)이 바꾼 판'으로 잘못 알면 판정이 뒤로 돌아가 입력이 사라진다(시험에서 확인).
  const ownStatesRef = useRef<WeakSet<GameState>>(new WeakSet([gameState]));

  const show = useCallback((gs: GameState, cue: GridFxCue | null) => {
    ownStatesRef.current.add(gs);
    setFxCue(cue);
    setGameState(gs);
  }, [setGameState]);

  const playback = useTurnPlayback<GameState>(show, animationSpeed);
  const { cancel: cancelPlayback, flush: flushPlayback, enqueue } = playback;

  // 바깥(에디터)이 판을 바꿨으면 그 판에서 다시 시작한다.
  useEffect(() => {
    if (!ownStatesRef.current.has(gameState)) {
      ownStatesRef.current.add(gameState);
      logicalRef.current = gameState;
      cancelPlayback();
    }
  }, [gameState, cancelPlayback]);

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

  const showNow = useCallback((next: GameState) => {
    logicalRef.current = next;
    cancelPlayback();
    show(next, null);
  }, [cancelPlayback, show]);

  const dispatch = useCallback((cmd: PlayCommand): CommandOutcome => {
    const current = logicalRef.current;

    if (cmd === 'undo') {
      if (current.history.length === 0) return STOP;
      const history = current.history.slice(0, -1);
      showNow({ level: current.history[current.history.length - 1], status: 'playing', turnCount: current.turnCount - 1, history });
      return { repeat: history.length > 0 };
    }
    if (cmd === 'reset') {
      if (current.history.length === 0) return STOP;
      showNow({ level: current.history[0], status: 'playing', turnCount: 0, history: [] });
      return STOP;
    }
    if (current.status !== 'playing') return STOP;

    // M: 다음 눈사람으로 영혼 순환. 턴이 흐르지 않는다(녹기·레이저 없음). 목표 위 몸으로 가면 바로 클리어.
    if (cmd === 'soul') {
      if (!current.level.soulSwapEnabled) return STOP;
      const level = cycleSoul(current.level);
      if (!level) return STOP;
      const next: GameState = { ...current, level, status: isLevelCleared(level) ? 'cleared' : current.status };
      logicalRef.current = next;
      enqueue([{ display: next, cue: null, phase: null }]);
      return STOP;
    }

    const result = cmd === 'wait' ? executeSkipTurn(current.level) : executeTurn(current.level, cmd);
    const next: GameState = {
      level: result.level,
      status: result.status,
      turnCount: current.turnCount + 1,
      history: [...current.history, current.level],
    };
    logicalRef.current = next;
    const bump: Direction | null = cmd === 'wait' ? null : blockedMoveDirection(current.level, result.level, cmd);
    const hasMovement = result.frames.some((frame) => frame.phase === 'movement');
    if (animationEnabled && hasMovement) {
      const last = result.frames.length - 1;
      enqueue(result.frames.map((frame, index): PlaybackStep<GameState> => ({
        display: { level: frame.level, status: index === last ? next.status : 'playing', turnCount: next.turnCount, history: next.history },
        cue: makeFxCue(frame.phase, index === 0 ? bump : null),
        phase: frame.phase,
      })));
    } else {
      // 대기 턴처럼 움직임이 없는 턴도 녹기·크기 변화 연출은 보인다. 막힌 입력(프레임 없음)은 그 방향으로 툭 튕긴다.
      enqueue([{ display: next, cue: animationEnabled ? makeFxCue('turn-end', bump) : null, phase: null }]);
    }
    const blocked = cmd !== 'wait' && result.frames.length === 0;
    return { repeat: !blocked && next.status === 'playing' && !soulChangedBody(current.level, result.level) };
  }, [animationEnabled, enqueue, showNow]);

  const soulEnabled = !!gameState.level.soulSwapEnabled;
  const input = useHeldInput({
    enabled: true,
    dispatch,
    pending: playback.pending,
    repeatGapMs: () => (animationEnabled ? 0 : NO_ANIMATION_REPEAT_MS),
    mapKey: (event) => playKeyCommand(event, soulEnabled),
  });

  const playing = gameState.status === 'playing';
  const canUndo = gameState.history.length > 0 || playback.busy;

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
    // 키보드로 버튼을 누른 경우(Enter — 포인터 없이 생기는 click 은 detail 이 0)
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => { if (event.detail === 0) dispatch(cmd); },
  });

  const handleTouchStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'touch' || !playing) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    touchStartRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp };
  }, [playing]);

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

  return (
    <div className="simulator">
      <div className="sim-topbar">
        {onBack && (
          <button className="btn btn-ghost sim-back" onClick={onBack}>← {backLabel}</button>
        )}
        {title != null && <span className="sim-title">{title}</span>}
        <div className="sim-controls">
          <span className="sim-info">턴 {gameState.turnCount}</span>
          <label className={`sim-animation-toggle ${animationEnabled ? 'is-on' : ''}`}>
            <input
              type="checkbox"
              checked={animationEnabled}
              onChange={(event) => handleAnimationToggle(event.target.checked)}
            />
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
          <button {...holdButton('wait')} disabled={!playing}>
            대기 (Space)
          </button>
          <button {...holdButton('undo')} disabled={!canUndo}>
            되돌리기 (Z)
          </button>
          <button onClick={() => dispatch('reset')} disabled={!canUndo}>
            초기화 (R)
          </button>
        </div>
      </div>

      {gameState.level.soulSwapEnabled && (
        <div className="sim-notice">🌀 영혼 이동(M) 키를 사용할 수 있는 맵입니다.</div>
      )}

      <div className="sim-body">
        <div
          className="sim-grid-area"
          onPointerDown={handleTouchStart}
          onPointerUp={handleTouchEnd}
          onPointerCancel={cancelTouch}>
          <Grid
            level={gameState.level}
            highlightPlayer
            animateObjects={playback.busy && animationEnabled}
            animationDurationMs={playback.durationMs}
            fxCue={fxCue}
            fxEnabled={animationEnabled}
          />
        </div>

        <div className="sim-touch-pad">
          <p className="sim-swipe-hint">스와이프하여 이동 · 두 번 탭하여 대기 · 버튼은 누르고 있으면 계속 갑니다</p>
          <div className="dpad">
            <button className="dpad-btn dpad-up" {...holdButton('up')} disabled={!playing} aria-label="위">▲</button>
            <button className="dpad-btn dpad-left" {...holdButton('left')} disabled={!playing} aria-label="왼쪽">◀</button>
            <button className="dpad-btn dpad-center" {...holdButton('wait')} disabled={!playing} aria-label="대기">⏸</button>
            <button className="dpad-btn dpad-right" {...holdButton('right')} disabled={!playing} aria-label="오른쪽">▶</button>
            <button className="dpad-btn dpad-down" {...holdButton('down')} disabled={!playing} aria-label="아래">▼</button>
          </div>
          <div className="dpad-aux">
            {gameState.level.soulSwapEnabled && (
              <button onClick={() => dispatch('soul')} disabled={!playing}>🌀 영혼이동 (M)</button>
            )}
            <button {...holdButton('undo')} disabled={!canUndo}>↩ 되돌리기</button>
            <button onClick={() => dispatch('reset')} disabled={!canUndo}>⟳ 초기화</button>
          </div>
        </div>
      </div>

      {gameState.status === 'cleared' && (
        <div className="overlay cleared">
          <div className="overlay-content">
            <h2>클리어!</h2>
            <p>턴 수: {gameState.turnCount}</p>
            <button onClick={() => dispatch('undo')}>되돌리기</button>
            <button onClick={() => dispatch('reset')}>다시 시작</button>
          </div>
        </div>
      )}

      {gameState.status === 'gameover' && (
        <div className="overlay gameover">
          <div className="overlay-content">
            <h2>게임 오버</h2>
            <button onClick={() => dispatch('undo')}>되돌리기</button>
            <button onClick={() => dispatch('reset')}>다시 시작</button>
          </div>
        </div>
      )}
    </div>
  );
}
