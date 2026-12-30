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
import Steady from '../common/Steady';
import Grid from '../editor/Grid';
import PlayIcon from '../editor/PlayIcon';
import PlayOptions from '../editor/PlayOptions';
import { makeFxCue, type GridFxCue } from '../editor/gridFx';
import { useBarFit } from '../editor/useBarFit';
import { atOnce, playbackOf, useTurnPlayback } from '../editor/useTurnPlayback';
import type { Level } from '../../types';
import { TICK_MS } from '../../utils/animation';
import { loadAnimationPrefs, saveAnimationPrefs } from '../editor/playPrefs';
import '../editor/Simulator.css';
import '../editor/PlayView.css';

interface SolutionPlayerProps {
  code: string;
  solution: string;
  title?: string;
  onClose: () => void;
}

// What is on the screen: the number of moves applied so far, and the board to show.
interface View {
  step: number;
  level: Level | null; // 재생 중인 프레임 판. null 이면 그 스텝의 끝 판
}

// Auto-play speed, in steps(칸) per second — adjustable by slider/wheel.
const MIN_SPEED = 1;
const MAX_SPEED = 20;
const DEFAULT_SPEED = 6;

const CLEARED = '✅ 클리어';

// Replays a stored 풀이 step by step. Derived steps are cached, so normal forward
// playback executes only the next move instead of replaying every preceding move.
export default function SolutionPlayer({ code, solution, title, onClose }: SolutionPlayerProps) {
  const startLevel = useMemo(() => applyMapSkins(gameStateFromCode(code)?.level ?? null, code), [code]);
  const moves = useMemo<SolutionMove[] | null>(() => decodeSolution(solution), [solution]);
  const total = moves?.length ?? 0;

  const [{ step, level: frameLevel }, setView] = useState<View>({ step: 0, level: null });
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
  /** Every move this solution makes, for the place of the last one (Steady). */
  const moveNames = useMemo(() => [...new Set(moves)].map((move) => MOVE_LABEL[move]), [moves]);

  // 이동 애니메이션 — 플레이 화면(Simulator·SolutionRecorder)과 같은 턴 프레임 재생.
  // 한 스텝 앞으로 갈 때만 그 턴의 프레임을 보여 준다. 뒤로·처음·끝은 바로 넘어간다.
  const [animationEnabled, setAnimationEnabled] = useState(() => loadAnimationPrefs().enabled);
  const [animationSpeed, setAnimationSpeed] = useState(() => loadAnimationPrefs().speed);
  const [fxCue, setFxCue] = useState<GridFxCue | null>(null); // 연출 신호(gridFx.ts)
  const show = useCallback((view: View, cue: GridFxCue | null) => {
    setFxCue(cue);
    setView(view);
  }, []);
  // 자동재생이 이동 애니메이션보다 빠르면 움직임도 그만큼 빨라진다 — '칸/초'를 지킨다.
  const playback = useTurnPlayback<View>(show, auto ? Math.max(animationSpeed, (TICK_MS * speed) / 1000) : animationSpeed);
  const { cancel: cancelPlayback, enqueue, flush: flushPlayback, busy: isAnimating } = playback;
  const stepStartedAtRef = useRef(-Infinity);

  useEffect(() => {
    saveAnimationPrefs({ enabled: animationEnabled, speed: animationSpeed });
  }, [animationEnabled, animationSpeed]);

  const jumpTo = useCallback((next: number) => {
    setAuto(false);
    cancelPlayback();
    show({ step: next, level: null }, null);
  }, [cancelPlayback, show]);

  // 한 스텝 앞으로. 재생 중에 또 누르면 남은 프레임을 건너뛰고, 물체가 지금 있는 자리에서 다음 턴을 이어 간다.
  const stepForward = useCallback(() => {
    if (!timeline || !moves || step >= total) return;
    const next = step + 1;
    const move = moves[step];
    const done: View = { step: next, level: null };
    stepStartedAtRef.current = performance.now();
    cancelPlayback();
    if (!animationEnabled) enqueue(atOnce(done));
    else if (move === 'soul') enqueue(atOnce(done, makeFxCue('turn-end')));
    else {
      const frames = advanceSolutionState(timeline[step], move, true).frames ?? [];
      enqueue(playbackOf(timeline[step].level, move, { frames, level: timeline[next].level }, (level, last) => (last ? done : { step: next, level })));
    }
    if (next >= total) setAuto(false);
  }, [animationEnabled, cancelPlayback, enqueue, moves, step, timeline, total]);

  const goNext = useCallback(() => { setAuto(false); stepForward(); }, [stepForward]);
  const goPrev = useCallback(() => jumpTo(Math.max(0, step - 1)), [jumpTo, step]);
  const goFirst = useCallback(() => jumpTo(0), [jumpTo]);
  const goLast = useCallback(() => jumpTo(total), [jumpTo, total]);

  const handleAnimationToggle = useCallback((enabled: boolean) => {
    setAnimationEnabled(enabled);
    if (!enabled) flushPlayback();
  }, [flushPlayback]);

  // Auto-play advances one step per tick until the end. Uses a self-rescheduling
  // timeout (the effect re-runs on each step change). With the movement animation on,
  // it waits for the turn's frames to finish; that time counts towards the step.
  useEffect(() => {
    if (!auto || step >= total || isAnimating) return;
    const id = setTimeout(stepForward, Math.max(0, 1000 / speed - (performance.now() - stepStartedAtRef.current)));
    return () => clearTimeout(id);
  }, [auto, step, total, speed, isAnimating, stepForward]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Alt/Ctrl/⌘ 조합은 브라우저 단축키(Alt+← = 뒤로가기 등) — 스텝을 넘기지 않는다.
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // D/A 는 물리 키(e.code)로 본다 — 한글 입력 상태에서도 동작하도록.
      if (e.key === 'ArrowRight' || e.code === 'KeyD') goNext();
      else if (e.key === 'ArrowLeft' || e.code === 'KeyA') goPrev();
      else if (e.key === ' ') setAuto((a) => !a);
      else return;
      e.preventDefault(); // 방금 끈 속도 슬라이더에 포커스가 남아 있어도 스텝만 넘긴다
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev]);

  const heading = `풀이 보기 · ${title || '플레이'}`;
  const barRef = useBarFit(`${heading}/${total}/${moveNames}`);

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
        <div className="sim-topbar" data-fit ref={barRef}>
          <button className="btn btn-ghost sim-back" onClick={onClose} aria-label="상세로" title="상세로"><span>←<span className="sim-far"> 상세로</span></span></button>
          <span className="sim-title" title={heading}>{heading}</span>
          <span className="sim-info">
            <Steady fits={[`${total}/${total}`]} align="right">{step}/{total}</Steady> 스텝
            <span className="sim-wide-only sim-far">
              <Steady fits={[...moveNames, CLEARED].map((name) => ` · ${name}`)}>
                {state.status === 'cleared' && !frameLevel ? ` · ${CLEARED}` : lastMove && ` · ${MOVE_LABEL[lastMove]}`}
              </Steady>
            </span>
          </span>
          <PlayOptions animationEnabled={animationEnabled} onAnimationToggle={handleAnimationToggle}
            animationSpeed={animationSpeed} onAnimationSpeed={setAnimationSpeed} speedLabel="애니메이션 속도">
            <button className="sim-wide-only" onClick={goFirst} disabled={step === 0} aria-label="처음" title="처음"><PlayIcon name="first" size={15} /><span className="sim-word"> 처음</span></button>
            <button className="sim-wide-only" onClick={goPrev} disabled={step === 0} aria-label="이전" title="이전"><PlayIcon name="prev" size={15} /><span className="sim-word"> 이전</span></button>
            <button className="btn btn-primary sim-wide-only" onClick={() => setAuto((a) => !a)} disabled={atEnd}
              aria-label={auto ? '정지' : '자동재생'} title={auto ? '정지' : '자동재생'}>
              <PlayIcon name={auto ? 'pause' : 'play'} size={15} /><span className="sim-far"> <Steady fits={['자동재생']} align="center">{auto ? '정지' : '자동재생'}</Steady></span>
            </button>
            <label
              className="sol-speed"
              title="자동재생 속도 — 드래그하거나 마우스 휠로 조절"
              onWheel={(e) => setSpeed((v) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, v + (e.deltaY < 0 ? 1 : -1))))}
            >
              <span><span className="sim-word">자동재생 </span>속도</span>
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
            <button className="sim-wide-only" onClick={goNext} disabled={atEnd} aria-label="다음" title="다음"><span className="sim-word">다음 </span><PlayIcon name="next" size={15} /></button>
            <button className="sim-wide-only" onClick={goLast} disabled={atEnd} aria-label="끝" title="끝"><span className="sim-word">끝 </span><PlayIcon name="last" size={15} /></button>
          </PlayOptions>
        </div>

        <div className={`sim-notice ${atEnd && state.status === 'cleared' && !frameLevel ? 'is-cleared' : ''}`}>
          <span>{atEnd
            ? (state.status === 'cleared' ? '✅ 풀이 끝 — 맵을 클리어했습니다.' : '풀이 끝 지점입니다.')
            : <>
              <span className="sim-wide-only">등록된 풀이입니다. 스텝을 넘기며 확인하세요. (←/→, Space=재생)</span>
              <span className="sim-narrow-only">{lastMove ? <Steady fits={moveNames}>{MOVE_LABEL[lastMove]}</Steady> : '등록된 풀이입니다.'}</span>
            </>}</span>
        </div>

        <div className="sim-body">
          <div className="sim-grid-area">
            <Grid
              level={frameLevel ?? state.level}
              tickMs={playback.tickMs}
              fxCue={fxCue}
              fxEnabled={animationEnabled}
            />
          </div>
          <div className="sim-touch-pad sim-narrow-only">
            <div className="dpad-aux">
              <button onClick={goFirst} disabled={step === 0} aria-label="처음"><PlayIcon name="first" size={20} /></button>
              <button onClick={goPrev} disabled={step === 0} aria-label="이전"><PlayIcon name="prev" size={20} /></button>
              <button className="btn-primary" onClick={() => setAuto((a) => !a)} disabled={atEnd} aria-label={auto ? '정지' : '자동재생'}>
                <PlayIcon name={auto ? 'pause' : 'play'} size={20} />
              </button>
              <button onClick={goNext} disabled={atEnd} aria-label="다음"><PlayIcon name="next" size={20} /></button>
              <button onClick={goLast} disabled={atEnd} aria-label="끝"><PlayIcon name="last" size={20} /></button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
