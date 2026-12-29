import { useSyncExternalStore } from 'react';

// 판을 무엇으로 그리나 — 이 브라우저에 기억한다(상단 설정 메뉴).
//   art      그림 (2026-12-24부터, 기본)
//   classic  그 전처럼 도형으로 (components/editor/classic)
export type BoardLook = 'art' | 'classic';

const KEY = 'snowmen-studio-board-look';
const listeners = new Set<() => void>();

function read(): BoardLook {
  try {
    return window.localStorage.getItem(KEY) === 'classic' ? 'classic' : 'art';
  } catch {
    return 'art'; // 저장소를 못 쓰면 기본값
  }
}

let look: BoardLook | null = null;

export function getBoardLook(): BoardLook {
  return (look ??= read());
}

export function setBoardLook(next: BoardLook): void {
  look = next;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    // 저장하지 못해도 이번에는 그대로 쓴다
  }
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useBoardLook(): BoardLook {
  return useSyncExternalStore(subscribe, getBoardLook);
}
