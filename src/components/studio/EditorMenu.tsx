import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useDismiss } from '../../lib/useDismiss';

/** 좁은 화면의 에디터 ⋯ 메뉴. 안의 버튼을 고르면 닫힌다. 넓은 화면에서는 숨는다(MapStudio.css). */
export default function EditorMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(rootRef, open, close);

  return (
    <div className="studio-more studio-narrow-only" ref={rootRef}>
      <button type="button" className="btn studio-toolbar-icon-btn" aria-label="더 보기" aria-expanded={open}
        onClick={() => setOpen((was) => !was)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open && <div className="studio-more-menu" onClick={(e) => { if ((e.target as HTMLElement).closest('button')) close(); }}>{children}</div>}
    </div>
  );
}
