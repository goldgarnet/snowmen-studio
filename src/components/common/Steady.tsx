import type { ReactNode } from 'react';
import './Steady.css';

/**
 * Text that changes while a map is played (steps, turns, the last move), in a place as wide as the widest of `fits`. Without it
 * the bar above the board is wider or narrower at every step: what stands beside it moves, and in a window that is just wide
 * enough the bar wraps back and forth, so that the whole board jumps (2026-12-31 user report).
 */
export default function Steady({ fits, align = 'left', children }: {
  /** The longest texts that will stand here. */
  fits: ReactNode[];
  align?: 'left' | 'center' | 'right';
  children: ReactNode;
}) {
  return (
    <span className="steady" style={{ textAlign: align }}>
      {fits.map((text, i) => <span key={i} className="steady-room" aria-hidden="true">{text}</span>)}
      <span>{children}</span>
    </span>
  );
}
