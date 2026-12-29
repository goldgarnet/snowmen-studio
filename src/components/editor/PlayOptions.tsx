import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useEscapeKey } from '../../lib/useEscapeKey';
import { ANIMATION_SPEED_STEP, MAX_ANIMATION_SPEED, MIN_ANIMATION_SPEED } from '../../utils/animation';

interface PlayOptionsProps {
  animationEnabled: boolean;
  onAnimationToggle: (enabled: boolean) => void;
  animationSpeed: number;
  onAnimationSpeed: (speed: number) => void;
  speedLabel?: string;
  children: ReactNode;
}

/** 플레이 · 풀이 보기 위쪽의 조작 줄. 좁은 화면에서는 ⋯ 버튼으로 여는 메뉴가 된다(Simulator.css). */
export default function PlayOptions({
  animationEnabled, onAnimationToggle, animationSpeed, onAnimationSpeed, speedLabel = '속도', children,
}: PlayOptionsProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEscapeKey(() => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [open]);

  // 메뉴에서 버튼을 고르면 닫는다. 애니메이션 · 속도는 판을 보며 맞추게 열어 둔다.
  const closeAfterPick = (event: ReactMouseEvent) => {
    if ((event.target as HTMLElement).closest('button')) setOpen(false);
  };

  return (
    <div className="sim-options" ref={rootRef}>
      <button type="button" className="sim-more" aria-label="플레이 설정" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      <div className={`sim-controls ${open ? 'is-open' : ''}`} onClick={closeAfterPick}>
        <label className={`sim-animation-toggle ${animationEnabled ? 'is-on' : ''}`}>
          <input type="checkbox" checked={animationEnabled} onChange={(event) => onAnimationToggle(event.target.checked)} />
          <span>이동 애니메이션</span>
        </label>
        {animationEnabled && (
          <label className="sim-animation-speed">
            <span>{speedLabel}</span>
            <input
              type="range"
              min={MIN_ANIMATION_SPEED}
              max={MAX_ANIMATION_SPEED}
              step={ANIMATION_SPEED_STEP}
              value={animationSpeed}
              onChange={(event) => onAnimationSpeed(Number(event.target.value))}
              aria-label="이동 애니메이션 속도"
            />
            <output>{animationSpeed.toFixed(2).replace(/\.00$/, '')}배</output>
          </label>
        )}
        {children}
      </div>
    </div>
  );
}
