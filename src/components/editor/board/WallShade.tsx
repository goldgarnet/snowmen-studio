import type { Level, Tile } from '../../../types';
import { wallKind } from '../../../utils/buttonGroups';
import { B, L, MAKE_ROOM, R, RIM, ROOM, T, unpackSurroundings } from './terrain';

// 벽이 땅에 지우는 그늘(2026-12-29). 벽이 얼마나 높은지는 이 그늘이 말한다: 벽을 높이 그리면 옆 칸을 덮어 칸 크기가 달라 보이므로,
// 벽은 조금만 솟고(terrain.ts HIGH) 앞면이 끝나는 곳부터 같은 빛깔의 그늘이 아랫칸 바닥으로 이어진다. 그늘은 비쳐 보이니 칸도, 칸에
// 놓인 것도 그대로 보인다. 벽 전부를 한 장에 모아 그림자를 한 번만 지게 해서, 벽과 벽 사이에 끊기는 곳이 없다. 색 벽은 구멍 난
// 모양 그대로라 구멍 안쪽 바닥에도 그늘이 지고, 솟는 만큼 짙어진다.

/** The stone around the opening of a color wall, in cells. The near side is taken a little thicker: its shade begins at its foot (Grid.css). */
const IN = RIM / 40;
const NEAR = 0.135;

/** The legs of a corner wall, in cells (CellArt.tsx WEDGE). */
const LEG = 0.69;

const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;

export function WallShade({ level, packed, closed, size }: {
  level: Level; packed: number[][]; closed: (tile: Tile) => boolean; size: number;
}) {
  const stones: string[] = [];
  const frames: { key: string; path: string; up: boolean }[] = [];
  const land: string[] = [];
  let holed = false;
  level.tiles.forEach((line, row) => line.forEach((tile, col) => {
    if (tile.isVoid) { holed = true; return; }
    land.push(box(col * size, row * size, size, size));
    const stone = level.objects[row][col]?.type === 'wall';
    if (!stone && !wallKind(tile) && !tile.triangle) return;
    const { arch } = unpackSurroundings(packed[row][col]);
    const gap = (side: keyof typeof MAKE_ROOM) => (arch & side ? (stone || tile.triangle ? ROOM / 100 : MAKE_ROOM[side] / 40) : 0);
    if (tile.triangle) {
      const top = tile.triangle[0] === 't';
      const left = tile.triangle[1] === 'l';
      stones.push(`M${left ? col + gap(L) : col + 1 - gap(R)} ${top ? row + gap(T) : row + 1 - gap(B)}h${left ? LEG : -LEG}l${left ? -LEG : LEG} ${top ? LEG : -LEG}z`);
    }
    if (!stone && !wallKind(tile)) return;
    const [x, y] = [col + gap(L), row + gap(T)];
    const [w, h] = [1 - gap(L) - gap(R), 1 - gap(T) - gap(B)];
    if (stone) stones.push(box(x, y, w, h));
    else frames.push({ key: `${row}-${col}`, path: box(x, y, w, h) + box(x + IN, y + IN, w - IN * 2, h - IN - NEAR), up: closed(tile) });
  }));
  if (!stones.length && !frames.length) return null;
  // Only on the ground: nothing falls beside the board, or into the void.
  return (
    <div className="wall-shade" aria-hidden="true" style={holed ? { clipPath: `path("${land.join('')}")` } : undefined}>
      <svg viewBox={`0 0 ${level.width} ${level.height}`} preserveAspectRatio="none">
        <path d={stones.join('')} />
        {frames.map(({ key, path, up }) => <path key={key} className={`rises ${up ? 'is-closed' : ''}`} d={path} fillRule="evenodd" />)}
      </svg>
    </div>
  );
}
