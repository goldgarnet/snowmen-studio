import { memo, type CSSProperties } from 'react';
import type { GameObject, Tile } from '../../types';
import { createLevel } from '../../utils/level';
import { paintCell, type EditorTool, type PaintOptions } from '../../utils/editorPaint';
import { ArchArt } from './board/CellArt';
import { CellContents } from './board/CellContents';
import { ObjectArt } from './board/ObjectArt';
import { B, L, R, T } from './board/terrain';

const ALL_SIDES = T | R | B | L;

/** One board cell on its own, drawn exactly as the board draws it. */
function MiniCell({ tile, obj, size }: { tile: Tile; obj: GameObject | null; size: number }) {
  // A lone warm patch or hole shows its rim on all four sides.
  const around = tile.isHole ? ALL_SIDES << 12 : tile.isWarm ? ALL_SIDES << 8 : 0;
  return (
    <span className="mini-cell" aria-hidden="true" style={{ '--cs': `${size}px` } as CSSProperties}>
      <span className="grid-cell">
        <CellContents tile={tile} obj={obj?.type === 'wall' ? obj : null} size={size} row={0} col={0} around={around} goalActive wallClosed />
      </span>
      {obj && obj.type !== 'wall' && (
        <span className={`object obj-${obj.type} size-${obj.size}`}><ObjectArt obj={obj} size={size} /></span>
      )}
    </span>
  );
}

/**
 * The picture of a tool: the cell it paints. It runs the tool itself, so the palette can never
 * show something else than what a click puts on the board.
 */
export const ToolPicture = memo(function ToolPicture({ tool, options, size }: { tool: EditorTool; options: PaintOptions; size: number }) {
  switch (tool) {
    case 'select':
      return (
        <svg className="tool-line-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M12 4h3.5M20 8V5.5A1.5 1.5 0 0 0 18.5 4M4 12v3.5M4 18.5A1.5 1.5 0 0 0 5.5 20H8" />
          <path d="m11 10.5 9.5 3.7-4 1.8-1.8 4Z" fill="currentColor" />
        </svg>
      );
    case 'eraser':
      return (
        <svg className="tool-line-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path d="M8.2 19.5 3.9 15.2a1.6 1.6 0 0 1 0-2.3l8.3-8.3a1.6 1.6 0 0 1 2.3 0l5.2 5.2a1.6 1.6 0 0 1 0 2.3l-7.4 7.4ZM20 19.5H8.2" />
          <path d="m8 8.8 7.5 7.5-3.2 3.2H8.2l-4.3-4.3a1.6 1.6 0 0 1 0-2.3Z" fill="currentColor" stroke="none" opacity="0.28" />
        </svg>
      );
    case 'edgeArch1':
    case 'edgeArch2':
      return (
        <span className="mini-cell" aria-hidden="true" style={{ '--cs': `${size}px` } as CSSProperties}>
          <span className="grid-cell" />
          <span className="mini-seam" />
          {(['beam', 'sign'] as const).map((part) => (
            <span key={part} className="arch" style={{ inset: 0 }}><ArchArt level={tool === 'edgeArch1' ? 1 : 2} vertical={false} part={part} /></span>
          ))}
        </span>
      );
    case 'removeGround':
    case 'restoreGround':
      return (
        <span className={`mini-cell mini-ground ${tool === 'removeGround' ? 'is-void' : ''}`} aria-hidden="true" style={{ '--cs': `${size}px` } as CSSProperties}>
          <span className="grid-cell" />
          <svg className="mini-sign" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d={tool === 'removeGround' ? 'M7 12h10' : 'M7 12h10M12 7v10'} />
          </svg>
        </span>
      );
    default: {
      const cell = createLevel(1, 1);
      paintCell(cell, 0, 0, tool, options);
      return <MiniCell tile={cell.tiles[0][0]} obj={cell.objects[0][0]} size={size} />;
    }
  }
});
