import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { setBoardLook, useBoardLook } from '../../lib/boardLook';
import { useEscapeKey } from '../../lib/useEscapeKey';

function Choice<T extends string>({ name, value, options, onChange }: {
  name: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={name}>
      <div className="topnav-setting-name">{name}</div>
      <div className="topnav-setting-options">
        {options.map((option) => (
          <button key={option.value} type="button" className={option.value === value ? 'active' : ''}
            aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
        ))}
      </div>
    </div>
  );
}

/** 상단의 설정 버튼과 그 메뉴 — 화면 밝기와 판을 그리는 방식. 모두 이 브라우저에만 기억한다. */
export default function SettingsMenu({ children }: { children?: ReactNode }) {
  const { theme, toggle } = useTheme();
  const look = useBoardLook();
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

  return (
    <div className="topnav-settings" ref={rootRef}>
      <button type="button" className="topnav-settings-button" aria-label="설정" title="설정"
        aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.8 1.17V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-2.9-1.08l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.09 14H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.18-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 2.9 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.91 10H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      </button>
      {open && (
        <div className="topnav-settings-panel">
          <Choice name="화면" value={theme} onChange={(next) => { if (next !== theme) toggle(); }}
            options={[{ value: 'light', label: '라이트' }, { value: 'dark', label: '다크' }]} />
          <Choice name="판 그림" value={look} onChange={setBoardLook}
            options={[{ value: 'art', label: '그림' }, { value: 'classic', label: '도형' }]} />
          {children}
        </div>
      )}
    </div>
  );
}
