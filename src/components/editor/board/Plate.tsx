import type { CSSProperties } from 'react';
import type { GroupKind } from '../../../utils/buttonGroups';
import { groove } from './groove';
import { LAMPS } from './lamps';

// 버튼(2026-12-28, 디자인팀 시안 B): 단순한 판에 테두리 홈이 파여 있고, 그 홈이 등이다. 요구 질량만큼 길이가 똑같은
// 조각으로 나뉘어 — 1 은 한 바퀴, 2 는 [ 와 ], 3 은 삼등분 — 올라간 질량만큼 왼쪽부터 차례로 켜진다.
// 목적지 버튼은 동그라미, AND·OR 은 같은 네모이고 가운데 무늬만 다르다(세모 · 동그라미). 좌표는 한 칸 = 40.

export type PlateKind = 'goal' | GroupKind;

/** The face of the plate, and how thick the plate is below it. */
const FACE = { left: 4.8, right: 35.2, top: 4.6, bottom: 32.8, corner: 8 };
const THICK = 2.1;
/** The middle line of the border, inside the edge of the face. */
const INSET = 2.4;
/** The opening between two pieces, along the border: wide enough to count them on a small cell. */
const GAP = { 1: 0, 2: 11, 3: 8 };

const MID = { x: 20, y: (FACE.top + FACE.bottom) / 2 };
const X0 = FACE.left + INSET;
const X1 = FACE.right - INSET;
const Y0 = FACE.top + INSET;
const Y1 = FACE.bottom - INSET;
const BEND = FACE.corner - INSET;

const at = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
/** A point on a circle, in degrees against the clock from the right. */
const round = (x: number, y: number, r: number, deg: number) => at(x + r * Math.cos((deg * Math.PI) / 180), y - r * Math.sin((deg * Math.PI) / 180));

const DISC = 14.2;
const RING = DISC - INSET;

/** The pieces of a round border in the order in which they light up: against the clock from the middle of the top, all of one length. */
function arcs(count: 1 | 2 | 3): string[] {
  const share = (2 * Math.PI * RING) / count;
  const deg = (d: number) => 90 + (d / RING) * (180 / Math.PI);
  const point = (d: number) => round(MID.x, MID.y, RING, deg(d));
  return Array.from({ length: count }, (_, i) => (count === 1
    ? `M${point(0)}A${RING} ${RING} 0 0 0 ${point(share / 2)}A${RING} ${RING} 0 0 0 ${point(0)}Z`
    : `M${point(i * share + GAP[count] / 2)}A${RING} ${RING} 0 0 0 ${point((i + 1) * share - GAP[count] / 2)}`));
}
const COUNTS = [1, 2, 3] as const;
const LAMP_PATHS = { square: COUNTS.map((n) => groove(X0, Y0, X1, Y1, BEND, n, GAP[n])), round: COUNTS.map(arcs) };

const SQUARE = (({ left, right, top, bottom, corner: r }) => (
  `M${left + r} ${top}H${right - r}A${r} ${r} 0 0 1 ${right} ${top + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`
))(FACE);

function Sign({ kind }: { kind: PlateKind }) {
  const { x, y } = MID;
  if (kind === 'goal') {
    const star = Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 3.1 : 6.6;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      return `${(x + r * Math.cos(a)).toFixed(2)},${(y + 0.5 + r * Math.sin(a)).toFixed(2)}`;
    }).join(' ');
    return <polygon points={star} strokeWidth="1.6" />;
  }
  return kind === 'and'
    ? <path d={`M${x} ${y - 5.6}L${x + 5.9} ${y + 4.5}H${x - 5.9}Z`} strokeWidth="2.4" />
    : <circle cx={x} cy={y} r="5.6" strokeWidth="1" />;
}

export function PlateArt({ kind, color = 0, need, on, size, plain = false, small = false }: {
  kind: PlateKind;
  color?: number;
  /** The mass it needs, and the mass that stands on it. */
  need: number;
  on: number;
  size: number;
  /** Without the sign: something else lies in the middle. */
  plain?: boolean;
  /** In the middle of another button. */
  small?: boolean;
}) {
  const lamp = kind === 'goal' ? LAMPS.goal : LAMPS.groups[color];
  const isRound = kind === 'goal';
  const pressed = on >= need;
  const face = isRound ? <circle cx={MID.x} cy={MID.y} r={DISC} /> : <path d={SQUARE} />;
  const paths = LAMP_PATHS[isRound ? 'round' : 'square'][need - 1];
  const tiny = size < 16;
  return (
    <div className={`art-plate is-${kind} ${pressed ? 'is-pressed' : ''} ${small ? 'is-small' : ''}`} title={`요구 질량 ${need}${on ? ` · 올라간 질량 ${on}` : ''}`}
      style={{ '--face': lamp.face, '--deep': lamp.deep, '--on': lamp.on, '--glow': lamp.glow, '--edge': lamp.ink } as CSSProperties}>
      <svg className="plate-svg" viewBox="0 0 40 40" aria-hidden="true">
        <g className="plate-side" transform={`translate(0,${THICK})`}>{face}</g>
        <g className="plate-top">
          <g className="plate-face">{face}</g>
          {!plain && <g className="plate-sign"><Sign kind={kind} /></g>}
          {!tiny && <g className="lamp-bed">{paths.map((d) => <path key={d} d={d} />)}</g>}
          {paths.map((d, i) => <path key={d} d={d} className={`lamp ${i < on ? 'is-on' : ''}`} />)}
          {!tiny && paths.map((d, i) => (i < on ? <path key={d} d={d} className="lamp-core" /> : null))}
        </g>
      </svg>
    </div>
  );
}
