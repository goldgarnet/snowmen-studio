import { useEffect, type RefObject } from 'react';
import { useEscapeKey } from './useEscapeKey';

/** 열린 메뉴를 바깥을 누르거나 Esc 로 닫는다. */
export function useDismiss(root: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  useEscapeKey(close, open);
  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [root, open, close]);
}
