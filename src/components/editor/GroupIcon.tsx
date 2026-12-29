import { useBoardLook } from '../../lib/boardLook';
import type { GroupKind } from '../../utils/buttonGroups';
import { LAMPS } from './board/lamps';
import { ClassicButtonIcon, ClassicWallIcon } from './classic/ClassicIcons';
import { GROUP_PALETTES } from './groupPalette';

// 편집기 왼쪽 목록의 작은 그림: 버튼(board/Plate.tsx)과 색 벽(board/ColorWall.tsx)을 한눈에 알아볼 만큼만 줄인 것.
// 색은 판에 칠해지는 그대로다(board/lamps.ts). 판을 도형으로 보면(lib/boardLook.ts) 그림도 도형 판의 것이다.

const STAR = '12,6.4 13.7,10 17.6,10.5 14.7,13.2 15.4,17.1 12,15.2 8.6,17.1 9.3,13.2 6.4,10.5 10.3,10';

/** Round: the goal's button. Square: AND with a triangle, OR with a dot. */
export function ButtonIcon({ kind, color = 0, size = 18 }: { kind: 'goal' | GroupKind; color?: number; size?: number }) {
  const classic = useBoardLook() === 'classic';
  if (classic) return <ClassicButtonIcon kind={kind} color={color} size={size} />;
  const lamp = kind === 'goal' ? LAMPS.goal : LAMPS.groups[color];
  const sign = { fill: lamp.deep, stroke: lamp.deep, strokeLinejoin: 'round' as const };
  return (
    <svg className="group-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {kind === 'goal' ? (
        <><circle cx="12" cy="12" r="11.4" fill={lamp.ink} /><circle cx="12" cy="12" r="9.2" fill={lamp.face} stroke={lamp.deep} strokeWidth="2.4" /></>
      ) : (
        <><rect x="0.6" y="0.6" width="22.8" height="22.8" rx="6.6" fill={lamp.ink} /><rect x="2.8" y="2.8" width="18.4" height="18.4" rx="4.6" fill={lamp.face} stroke={lamp.deep} strokeWidth="2.4" /></>
      )}
      {kind === 'goal' && <polygon points={STAR} {...sign} strokeWidth="0.8" />}
      {kind === 'and' && <path d="M12 7.8L16.4 15.4H7.6Z" {...sign} strokeWidth="1.8" />}
      {kind === 'or' && <circle cx="12" cy="12" r="4.2" {...sign} strokeWidth="0" />}
    </svg>
  );
}

/** A block of stone with a square opening, and a line in the color of its group around it. */
export function WallIcon({ color, size = 18 }: { color: number; size?: number }) {
  const classic = useBoardLook() === 'classic';
  if (classic) return <ClassicWallIcon color={color} size={size} />;
  const lamp = LAMPS.groups[color];
  return (
    <svg className="group-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="0.6" y="0.6" width="22.8" height="22.8" rx="4.2" fill="#22385c" />
      <rect x="2" y="2" width="20" height="20" rx="3" fill="#7487a3" />
      <rect x="4.2" y="4.2" width="15.6" height="15.6" rx="2.4" fill="#c9d9ea" stroke="#1a2644" strokeWidth="4.2" />
      <path d="M6.4 6.4H17.6V11H6.4Z" fill="#3d4c70" />
      <rect x="4.2" y="4.2" width="15.6" height="15.6" rx="2.4" fill="none" stroke={lamp.face} strokeWidth="2.6" />
    </svg>
  );
}

/** Only the color of a group. */
export function GroupSwatch({ color }: { color: number }) {
  const classic = useBoardLook() === 'classic';
  return <span className="group-icon swatch" style={{ background: classic ? GROUP_PALETTES[color].wall.fill : LAMPS.groups[color].face }} aria-hidden="true" />;
}
