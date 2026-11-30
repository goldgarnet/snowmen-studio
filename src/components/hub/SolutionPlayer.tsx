import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { gameStateFromCode } from '../../utils/game';
import { applyMapSkins } from '../../lib/mapSkins';
import {
  advanceSolutionState,
  createSolutionState,
  decodeSolution,
  MOVE_LABEL,
  SolutionMove,
} from '../../utils/solution';
import Grid from '../editor/Grid';
import { blockedMoveDirection, makeFxCue, type GridFxCue } from '../editor/gridFx';
import type { Direction } from '../../types';
import type { Level } from '../../types';
import type { TurnFrame } from '../../engine/turn';
import {
  ANIMATION_SPEED_STEP,
  DEFAULT_ANIMATION_SPEED,
  MAX_ANIMATION_SPEED,
  MIN_ANIMATION_SPEED,
  animationFrameDelayMs,
  animationMovementDurationMs,
} from '../../utils/animation';
import '../editor/Simulator.css';
import '../editor/PlayView.css';

interface SolutionPlayerProps {
  code: string;
  solution: string;
  title?: string;
  onClose: () => void;
}

// Auto-play speed, in steps(칸) per second — adjustable by slider/wheel.
const MIN_SPEED = 1;
const MAX_SPEED = 20;
const DEFAULT_SPEED = 6;

// Replays a stored 풀이 step by step. Derived steps are cached, so normal forward
// playback executes only the next move instead of replaying every preceding move.
export default function SolutionPlayer({ code, solution, title, onClose }: SolutionPlayerProps) {
  const startLevel = useMemo(() => applyMapSkins(gameStateFromCode(code)?.level ?? null, code), [code]);
  const moves = useMemo<SolutionMove[] | null>(() => decodeSolution(solution), [solution]);
  const total = moves?.length ?? 0;

  const [step, setStep] = useState(0); // number of moves applied so far
  const [auto, setAuto] = useState(false);
  const [speed, setSpeed] = useState(DEFAULT_SPEED); // 칸/초

  const timeline = useMemo(() => {
    if (!startLevel || !moves) return null;
    const states = [createSolutionState(startLevel)];
    for (const move of moves) {
      states.push(advanceSolutionState(states[states.length - 1], move));
    }
    return states;
  }, [startLevel, moves]);
  const state = timeline?.[step] ?? null;

  const atEnd = step >= total;
  const lastMove = step > 0 && moves ? moves[step - 1] : null;

  // 이동 애니메이션 — 플레이 화면(Simulator·SolutionRecorder)과 같은 턴 프레임 재생.
  // 한 스텝 앞으로 갈 때만 그 턴의 프레임을 보여 준다. 뒤로·처음·끝은 바로 넘어간다.
  const [animationEnabled, setAnimationEnabled] = useState(false);
  const [animationSpeed, setAnimationSpeed] = useState(DEFAULT_ANIMATION_SPEED);
  const [frameLevel, setFrameLevel] = useState<Level | null>(null); // 재생 중인 프레임 판
  const [fxCue, setFxCue] = useState<GridFxCue | null>(null); // 사건 연출 신호(gridFx.ts)
  const animationSpeedRef = useRef(animationSpeed);
  const playbackTimerRef = useRef<number | null>(null);
  const playbackIdRef = useRef(0);
  const isAnimating = frameLevel !== null;

  useEffect(() => {
    animationSpeedRef.current = animationSpeed;
  }, [animationSpeed]);

  const stopPlayback = useCallback(() => {
    playbackIdRef.current += 1;
    if (playbackTimerRef.current !== null) {
      window.clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    setFrameLevel(null);
    setFxCue(null);
  }, []);

  useEffect(() => () => {
    playbackIdRef.current += 1;
    if (playbackTimerRef.current !== null) window.clearTimeout(playbackTimerRef.current);
  }, []);

  const playFrames = useCallback((frames: TurnFrame[], bump: Direction | null) => {
    if (playbackTimerRef.current !== null) window.clearTimeout(playbackTimerRef.current);
    const playbackId = playbackIdRef.current + 1;
    playbackIdRef.current = playbackId;

    let frameIndex = 0;
    const showNextFrame = () => {
      if (playbackId !== playbackIdRef.current) return;
      const frame = frames[frameIndex];
      setFxCue(makeFxCue(frame.phase, frameIndex === 0 ? bump : null));
      if (frameIndex === frames.length - 1) {
        // 마지막 프레임은 다음 스텝의 판과 같다 — 덮어쓰기를 걷어 그 판을 그대로 보인다.
        playbackTimerRef.current = null;
        setFrameLevel(null);
        return;
      }
      setFrameLevel(frame.level);
      const delay = animationFrameDelayMs(frame.phase, animationSpeedRef.current);
      frameIndex += 1;
      playbackTimerRef.current = window.setTimeout(showNextFrame, delay);
    };
    showNextFrame();
  }, []);

  // 한 스텝 앞으로. 애니메이션이 켜져 있고 그 턴에 움직임이 있으면 프레임을 재생한다
  // (재생 중에 또 누르면 남은 프레임을 건너뛰고 다음 턴을 재생한다).
  const stepForward = useCallback(() => {
    if (!timeline || !moves || step >= total) return;
    const next = step + 1;
    if (animationEnabled) {
      const frames = advanceSolutionState(timeline[step], moves[step], true).frames ?? [];
      if (frames.some((frame) => frame.phase === 'movement')) {
        playFrames(frames, blockedMoveDirection(timeline[step].level, timeline[next].level, moves[step]));
      } else {
        // 대기 턴처럼 움직임이 없는 턴도 녹기·크기 변화 연출은 보인다.
        stopPlayback();
        // 막힌 입력(프레임 없음)은 그 방향으로 툭 튕긴다.
        if (moves[step] !== 'soul') setFxCue(makeFxCue('turn-end', blockedMoveDirection(timeline[step].level, timeline[next].level, moves[step])));
      }
    }
    setStep(next);
    if (next >= total) setAuto(false);
  }, [animationEnabled, moves, playFrames, step, stopPlayback, timeline, total]);

  const goNext = useCallback(() => { setAuto(false); stepForward(); }, [stepForward]);
  const goPrev = useCallback(() => { setAuto(false); stopPlayback(); setStep((s) => Math.max(0, s - 1)); }, [stopPlayback]);
  const goFirst = useCallback(() => { setAuto(false); stopPlayback(); setStep(0); }, [stopPlayback]);
  const goLast = useCallback(() => { setAuto(false); stopPlayback(); setStep(total); }, [stopPlayback, total]);

  const handleAnimationToggle = useCallback((enabled: boolean) => {
    setAnimationEnabled(enabled);
    if (!enabled) stopPlayback();
  }, [stopPlayback]);

  // Auto-play advances one step per tick until the end. Uses a self-rescheduling
  // timeout (the effect re-runs on each step change). With the movement animation on,
  // it waits for the turn's frames to finish before the next tick.
  useEffect(() => {
    if (!auto || step >= total || isAnimating) return;
    const id = setTimeout(stepForward, 1000 / speed);
    return () => clearTimeout(id);
  }, [auto, step, total, speed, isAnimating, stepForward]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Alt/Ctrl/⌘ 조합은 브라우저 단축키(Alt+← = 뒤로가기 등) — 스텝을 넘기지 않는다.
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // D/A 는 물리 키(e.code)로 본다 — 한글 입력 상태에서도 동작하도록.
      if (e.key === 'ArrowRight' || e.code === 'KeyD') goNext();
      else if (e.key === 'ArrowLeft' || e.code === 'KeyA') goPrev();
      else if (e.key === ' ') { e.preventDefault(); setAuto((a) => !a); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev]);

  if (!startLevel || !moves || !state) {
    return (
      <div className="play-view">
        <div className="play-view-bar">
          <button className="btn btn-ghost" onClick={onClose}>← 상세로</button>
          <span className="play-view-title">풀이 보기</span>
        </div>
        <div className="play-view-error">풀이를 재생할 수 없습니다. 맵 코드나 풀이 데이터가 손상되었을 수 있습니다.</div>
      </div>
    );
  }

  return (
    <div className="play-view">
      <div className="simulator">
        <div className="sim-topbar">
          <button className="btn btn-ghost sim-back" onClick={onClose}>← 상세로</button>
          <span className="sim-title">풀이 보기 · {title || '플레이'}</span>
          <div className="sim-controls">
            <span className="sim-info">
              {step}/{total} 스텝{lastMove ? ` · ${MOVE_LABEL[lastMove]}` : ''}
              {state.status === 'cleared' && !isAnimating && ' · ✅ 클리어'}
            </span>
            <label className={`sim-animation-toggle ${animationEnabled ? 'is-on' : ''}`}>
              <input type="checkbox" checked={animationEnabled} onChange={(event) => handleAnimationToggle(event.target.checked)} />
              <span>이동 애니메이션</span>
            </label>
            {animationEnabled && (
              <label className="sim-animation-speed">
                <span>애니메이션 속도</span>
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
            <button onClick={goFirst} disabled={step === 0}>⏮ 처음</button>
            <button onClick={goPrev} disabled={step === 0}>◀ 이전</button>
            <button className="btn btn-primary" onClick={() => setAuto((a) => !a)} disabled={atEnd}>
              {auto ? '⏸ 정지' : '▶ 자동재생'}
            </button>
            <label
              className="sol-speed"
              title="자동재생 속도 — 드래그하거나 마우스 휠로 조절"
              onWheel={(e) => setSpeed((v) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, v + (e.deltaY < 0 ? 1 : -1))))}
            >
              속도
              <input
                type="range"
                min={MIN_SPEED}
                max={MAX_SPEED}
                step={1}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              />
              <span className="sol-speed-val">{speed}칸/초</span>
            </label>
            <button onClick={goNext} disabled={atEnd}>다음 ▶</button>
            <button onClick={goLast} disabled={atEnd}>끝 ⏭</button>
          </div>
        </div>

        <div className="sim-notice">
          {atEnd
            ? (state.status === 'cleared' ? '✅ 풀이 끝 — 맵을 클리어했습니다.' : '풀이 끝 지점입니다.')
            : '등록된 풀이입니다. 스텝을 넘기며 확인하세요. (←/→, Space=재생)'}
        </div>

        <div className="sim-body">
          <div className="sim-grid-area">
            <Grid
              level={frameLevel ?? state.level}
              highlightPlayer
              animateObjects={isAnimating}
              animationDurationMs={animationMovementDurationMs(animationSpeed)}
              fxCue={fxCue}
              fxEnabled={animationEnabled}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
