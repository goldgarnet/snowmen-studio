import { useEffect, useState, type RefObject } from 'react';

interface HoverLayerProps {
  stackRef: RefObject<HTMLDivElement | null>;
  rows: number;
  cols: number;
  size: number;
}

/** Outlines the cell under the mouse. It keeps that cell to itself, so moving the mouse never redraws the board. */
export function HoverLayer({ stackRef, rows, cols, size }: HoverLayerProps) {
  const [cell, setCell] = useState<{ row: number; col: number } | null>(null);

  useEffect(() => {
    const stack = stackRef.current;
    if (!stack) return;
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      // The page is zoomed (index.css), so a cell on screen is not `size` pixels wide.
      const box = stack.getBoundingClientRect();
      const row = Math.floor(((event.clientY - box.top) / box.height) * rows);
      const col = Math.floor(((event.clientX - box.left) / box.width) * cols);
      const inside = row >= 0 && col >= 0 && row < rows && col < cols;
      setCell((was) => (inside ? (was?.row === row && was.col === col ? was : { row, col }) : null));
    };
    const leave = () => setCell(null);
    stack.addEventListener('pointermove', move);
    stack.addEventListener('pointerleave', leave);
    return () => {
      stack.removeEventListener('pointermove', move);
      stack.removeEventListener('pointerleave', leave);
    };
  }, [cols, rows, stackRef]);

  if (!cell) return null;
  return <div className="hover-cell" style={{ left: cell.col * size, top: cell.row * size, width: size, height: size }} />;
}
