import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { Level } from '../../../types';
import { edgeNear, edgesAlong, sameEdge, type Edge, type Point } from './edges';

type EdgeHandler = (row: number, col: number, side: Edge['side']) => void;

interface EdgeLayerProps {
  level: Level;
  size: number;
  onPlace?: EdgeHandler;
  /** Every further edge the left button is dragged along. */
  onPaint?: EdgeHandler;
  onErase?: EdgeHandler;
  /** Right click away from the lines. */
  onEraseCell?: (row: number, col: number) => void;
}

type Drag =
  | { does: 'paint' | 'erase'; from: Point; edge: Edge }
  | { does: 'eraseCells'; from: Point };

/** A right click this near a line (in cells) is meant for the line, even if no arch is on it. */
const AIMED = 0.2;

/**
 * The mouse while an arch tool is selected. The whole board listens and the nearest line takes the click: strips laid
 * on the lines themselves become too small to hit on a tall map.
 */
export function EdgeLayer({ level, size, onPlace, onPaint, onErase, onEraseCell }: EdgeLayerProps) {
  const [hover, setHover] = useState<Edge | null>(null);
  const dragRef = useRef<Drag | null>(null);

  // The drag ends wherever the button is released, even outside the board.
  useEffect(() => {
    const end = () => { dragRef.current = null; };
    window.addEventListener('mouseup', end);
    return () => window.removeEventListener('mouseup', end);
  }, []);

  const pointOf = (event: ReactMouseEvent<HTMLElement>): Point => {
    // The page is zoomed (index.css), so a cell on screen is not `size` pixels wide.
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * level.width,
      y: ((event.clientY - box.top) / box.height) * level.height,
    };
  };

  const eraseCellAt = ({ x, y }: Point) => {
    const row = Math.floor(y);
    const col = Math.floor(x);
    if (level.tiles[row]?.[col]) onEraseCell?.(row, col);
  };

  const press = (event: ReactMouseEvent<HTMLElement>) => {
    const from = pointOf(event);
    const near = edgeNear(level, from);
    if (event.button === 0) {
      if (!near) return;
      const { row, col, side } = near.edge;
      dragRef.current = { does: 'paint', from, edge: near.edge };
      onPlace?.(row, col, side);
    } else if (event.button === 2) {
      event.preventDefault();
      if (near && (near.arch || near.off < AIMED)) {
        const { row, col, side } = near.edge;
        dragRef.current = { does: 'erase', from, edge: near.edge };
        onErase?.(row, col, side);
      } else {
        dragRef.current = { does: 'eraseCells', from };
        eraseCellAt(from);
      }
    }
  };

  const move = (event: ReactMouseEvent<HTMLElement>) => {
    const to = pointOf(event);
    const drag = dragRef.current;
    if (!drag) {
      const edge = edgeNear(level, to)?.edge ?? null;
      setHover((was) => (sameEdge(was, edge) ? was : edge));
      return;
    }
    if (drag.does === 'eraseCells') {
      if (Math.floor(to.x) !== Math.floor(drag.from.x) || Math.floor(to.y) !== Math.floor(drag.from.y)) eraseCellAt(to);
    } else {
      const pass = drag.does === 'paint' ? onPaint : onErase;
      for (const edge of edgesAlong(level, drag.from, to, drag.edge)) {
        drag.edge = edge;
        pass?.(edge.row, edge.col, edge.side);
      }
      setHover(drag.edge);
    }
    drag.from = to;
  };

  const thick = Math.min(22, Math.max(6, size * 0.3));
  const mark = hover && (hover.side === 'top'
    ? { left: (hover.col + 0.1) * size, top: hover.row * size - thick / 2, width: size * 0.8, height: thick }
    : { left: hover.col * size - thick / 2, top: (hover.row + 0.1) * size, width: thick, height: size * 0.8 });

  return (
    <div className="edge-layer" onMouseDown={press} onMouseMove={move}
      onMouseLeave={() => { dragRef.current = null; setHover(null); }}>
      {mark && <div className="edge-mark" style={mark} />}
    </div>
  );
}
