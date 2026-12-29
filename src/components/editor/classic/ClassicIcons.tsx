import type { GroupKind } from '../../../utils/buttonGroups';
import { GROUP_PALETTES } from '../groupPalette';

// 도형 판(ClassicGrid)에 칠해지는 버튼과 벽의 작은 그림 — 편집기 도구 목록용(GroupIcon.tsx 가 고른다).

/** Square with a star: the goal's button. Round: AND. Hexagon: OR. */
export function ClassicButtonIcon({ kind, color, size }: { kind: 'goal' | GroupKind; color: number; size: number }) {
  if (kind === 'goal') {
    return (
      <svg className="group-icon" width={size} height={size} viewBox="7 7 26 26" aria-hidden="true">
        <rect x="8.5" y="8.5" width="23" height="23" rx="3.5" fill="#3fbf6a" stroke="#268a48" strokeWidth="1.8" opacity="0.95" />
        <polygon points="20.0,10.1 23.9,15.3 30.1,17.4 26.4,22.8 26.2,29.3 20.0,27.4 13.8,29.3 13.6,22.8 9.9,17.4 16.1,15.3"
          fill="#eafff0" stroke="#eafff0" strokeWidth="1" strokeLinejoin="round" />
      </svg>
    );
  }
  const { body, edge } = GROUP_PALETTES[color].button;
  const paint = { fill: body, stroke: edge, strokeWidth: 2, strokeLinejoin: 'round' as const };
  return (
    <svg className="group-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {kind === 'and' ? <circle cx="12" cy="12" r="10" {...paint} /> : <polygon points="22.5,12 17.25,21.1 6.75,21.1 1.5,12 6.75,2.9 17.25,2.9" {...paint} />}
    </svg>
  );
}

/** A square frame in the color of its group. */
export function ClassicWallIcon({ color, size }: { color: number; size: number }) {
  const { fill, edge } = GROUP_PALETTES[color].wall;
  return (
    <svg className="group-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fillRule="evenodd" d="M2 2H22V22H2ZM7.5 7.5V16.5H16.5V7.5Z" fill={fill} stroke={edge} strokeWidth="1.5" />
    </svg>
  );
}
