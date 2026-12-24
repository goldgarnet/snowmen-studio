import { useEffect, useRef, useState, type RefObject } from 'react';
import type { GameObject, Tile } from '../../../types';
import { CellContents } from './CellContents';
import { ObjectArt } from './ObjectArt';

export interface PlacementPreview {
  /** What the tool would put in this cell, drawn as a ghost. */
  tile?: Tile;
  obj?: GameObject | null;
  /** Why it may not go here. */
  refused?: string | null;
  tone?: 'place' | 'cycle' | 'erase' | 'select';
}

interface HoverLayerProps {
  stackRef: RefObject<HTMLDivElement | null>;
  rows: number;
  cols: number;
  size: number;
  /** Null hides the cursor (edge tools have their own highlight). */
  preview?: (row: number, col: number) => PlacementPreview | null;
  onHover?: (cell: { row: number; col: number } | null) => void;
}

/**
 * The editor's cursor: outlines the cell under the mouse and shows what a click would put
 * there. It keeps the hovered cell to itself, so moving the mouse never redraws the board.
 */
export function HoverLayer({ stackRef, rows, cols, size, preview, onHover }: HoverLayerProps) {
  const [cell, setCell] = useState<{ row: number; col: number } | null>(null);
  const onHoverRef = useRef(onHover);
  useEffect(() => { onHoverRef.current = onHover; }, [onHover]);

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

  useEffect(() => { onHoverRef.current?.(cell); }, [cell]);

  if (!cell || !preview) return null;
  const shown = preview(cell.row, cell.col);
  if (!shown) return null;
  return (
    <div className={`hover-cell is-${shown.refused ? 'refused' : shown.tone ?? 'place'}`}
      style={{ left: cell.col * size, top: cell.row * size, width: size, height: size }}>
      {!shown.refused && (shown.tile || shown.obj) && (
        <div className="hover-ghost">
          {shown.tile && (
            <CellContents tile={shown.tile} obj={shown.obj?.type === 'wall' ? shown.obj : null} size={size} row={0} col={0}
              around={0} goalActive wallClosed />
          )}
          {shown.obj && shown.obj.type !== 'wall' && (
            <div className={`object obj-${shown.obj.type} size-${shown.obj.size}`}><ObjectArt obj={shown.obj} size={size} /></div>
          )}
        </div>
      )}
    </div>
  );
}
