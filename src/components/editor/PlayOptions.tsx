import { useCallback, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useDismiss } from '../../lib/useDismiss';
import { ANIMATION_SPEED_STEP, MAX_ANIMATION_SPEED, MIN_ANIMATION_SPEED } from '../../utils/animation';

interface PlayOptionsProps {
  animationEnabled: boolean;
  onAnimationToggle: (enabled: boolean) => void;
  animationSpeed: number;
  onAnimationSpeed: (speed: number) => void;
  speedLabel?: string;
  children: ReactNode;
}

/**
 * 플레이 · 풀이 보기 위쪽의 조작 줄. 휴대폰에서는 줄 전체가, 그보다 넓어도 한 줄에 다 들어가지 않으면(useBarFit.ts) 애니메이션
 * 설정만 ⋯ 버튼으로 여는 메뉴가 된다(Simulator.css).
 */
export default function PlayOptions({
  animationEnabled, onAnimationToggle, animationSpeed, onAnimationSpeed, speedLabel = '속도', children,
}: PlayOptionsProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(rootRef, open, close);

  // 메뉴에서 버튼을 고르면 닫는다. 애니메이션 · 속도는 판을 보며 맞추게 열어 둔다.
  const closeAfterPick = (event: ReactMouseEvent) => {
    if ((event.target as HTMLElement).closest('button')) setOpen(false);
  };

  return (
    <div className="sim-options" ref={rootRef}>
      <button type="button" className="sim-more" aria-label="플레이 설정" title="플레이 설정" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      <div className={`sim-controls ${open ? 'is-open' : ''}`} onClick={closeAfterPick}>
        <div className="sim-settings">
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
        </div>
        {children}
      </div>
    </div>
  );
}
