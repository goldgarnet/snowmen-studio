import type { CSSProperties } from 'react';
import type { Level, Tile } from '../../../types';
import { laserBeams } from './beams';
import { HIGH, rowZ } from './terrain';

/** Laser beams: a hot core in a soft glow, flowing away from the device, with a flare where it hits. */
export function BeamLayer({ level, size, closed }: { level: Level; size: number; closed: (tile: Tile) => boolean }) {
  return (
    <>
      {laserBeams(level, closed).map(({ row, col, dir, dx, dy, endRow, endCol, stopped }) => {
        // 장치의 렌즈 밑에서 시작해, 막는 것이 있으면 그 안으로 조금 들어가 끝난다. 아래쪽 벽은 솟은 만큼 윗면이 일찍 시작한다.
        const from = 0.3;
        const below = dy > 0 ? level.tiles[endRow + 1]?.[endCol] : undefined;
        const raised = below && (level.objects[endRow + 1][endCol]?.type === 'wall' || closed(below)) ? HIGH / 40 : 0;
        const reach = 0.5 + (stopped ? 0.08 - raised : 0);
        const x1 = (col + 0.5 + dx * from) * size;
        const y1 = (row + 0.5 + dy * from) * size;
        const x2 = (endCol + 0.5 + dx * reach) * size;
        const y2 = (endRow + 0.5 + dy * reach) * size;
        const thick = size * 0.44;
        const horizontal = dx !== 0;
        const style: CSSProperties = horizontal
          ? { left: Math.min(x1, x2), top: y1 - thick / 2, width: Math.abs(x2 - x1), height: thick, zIndex: rowZ(row, 1) }
          : { left: x1 - thick / 2, top: Math.min(y1, y2), width: thick, height: Math.abs(y2 - y1), zIndex: rowZ(Math.min(row + (dy > 0 ? 1 : 0), endRow), 1) };
        const flare = size * 0.56;
        return (
          <div key={`${row}-${col}`} className={`beam beam-${dir}`} data-at={`${row},${col}`}>
            <div className={`beam-ray ${horizontal ? 'is-h' : 'is-v'} ${stopped ? '' : 'is-open'}`} style={style}><i /></div>
            {stopped && (
              <div className="beam-flare" style={{
                left: x2 - flare / 2, top: y2 - flare / 2, width: flare, height: flare,
                zIndex: rowZ(endRow + (dy > 0 ? 1 : 0), 5),
              }} />
            )}
          </div>
        );
      })}
    </>
  );
}
