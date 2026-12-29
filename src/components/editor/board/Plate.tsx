import type { CSSProperties } from 'react';
import type { GroupKind } from '../../../utils/buttonGroups';
import { LAMPS } from './lamps';
import { isCramped, lampPaths, measures, outline, tagLamps, type Face } from './plateShape';
import { rowZ } from './terrain';

// 버튼(2026-12-28, 디자인팀 시안 B): 단순한 판에 테두리 홈이 파여 있고, 그 홈이 등이다. 요구 질량만큼 길이가 똑같은
// 조각으로 나뉘어 — 1 은 한 바퀴, 2 는 [ 와 ], 3 은 삼등분 — 올라간 질량만큼 왼쪽부터 차례로 켜진다.
// 목적지 버튼은 동그라미, AND·OR 은 같은 네모이고 가운데 무늬만 다르다(세모 · 동그라미). 좌표는 한 칸 = 40.
// 무엇이 올라가면 가운데 무늬가 가려지므로, 같은 무늬의 작은 꼬리표가 버튼의 왼쪽 위 모서리에 나온다(2026-12-29 팀 요청).

export type PlateKind = 'goal' | GroupKind;

function Sign({ kind, x, y, k }: { kind: PlateKind; x: number; y: number; k: number }) {
  if (kind === 'goal') {
    const star = Array.from({ length: 10 }, (_, i) => {
      const r = (i % 2 ? 3.1 : 6.6) * k;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      return `${(x + r * Math.cos(a)).toFixed(2)},${(y + 0.5 * k + r * Math.sin(a)).toFixed(2)}`;
    }).join(' ');
    return <polygon points={star} strokeWidth={1.6 * k} />;
  }
  return kind === 'and'
    ? <path d={`M${x} ${y - 5.6 * k}L${x + 5.9 * k} ${y + 4.5 * k}H${x - 5.9 * k}Z`} strokeWidth={2.4 * k} />
    : <circle cx={x} cy={y} r={5.6 * k} strokeWidth={k} />;
}

export function PlateArt({ kind, color = 0, face, need, on, size, plain = false }: {
  kind: PlateKind;
  color?: number;
  /** Where it lies in the cell (plateShape.ts plateFace). */
  face: Face;
  /** The mass it needs, and the mass that stands on it. */
  need: number;
  on: number;
  size: number;
  /** Without the sign: something else lies in the middle. */
  plain?: boolean;
}) {
  const lamp = kind === 'goal' ? LAMPS.goal : LAMPS.groups[color];
  const isRound = kind === 'goal';
  const pressed = on >= need;
  const edge = outline(face, isRound);
  const paths = lampPaths(face, isRound, need);
  const thick = measures(face);
  const tiny = size < 16;
  const k = thick.k * 1.46;
  return (
    <div className={`art-plate is-${kind} ${pressed ? 'is-pressed' : ''}`} title={`요구 질량 ${need}${on ? ` · 올라간 질량 ${on}` : ''}`}
      style={{
        '--face': lamp.face, '--deep': lamp.deep, '--on': lamp.on, '--glow': lamp.glow, '--edge': lamp.ink,
        '--lamp': thick.lamp, '--bed': thick.bed, '--core': thick.core, '--line': thick.line, '--k': thick.k,
      } as CSSProperties}>
      <svg className="plate-svg" viewBox="0 0 40 40" aria-hidden="true">
        <path className="plate-side" transform={`translate(0,${thick.thick})`} d={edge} />
        <g className="plate-top">
          <path className="plate-face" d={edge} />
          {!plain && <g className="plate-sign"><Sign kind={kind} x={(face.left + face.right) / 2} y={(face.top + face.bottom) / 2} k={k} /></g>}
          {!tiny && <g className="lamp-bed">{paths.map((d) => <path key={d} d={d} />)}</g>}
          {paths.map((d, i) => <path key={d} d={d} className={`lamp ${i < on ? 'is-on' : ''}`} />)}
          {!tiny && paths.map((d, i) => (i < on ? <path key={d} d={d} className="lamp-core" /> : null))}
        </g>
      </svg>
    </div>
  );
}

/**
 * The sign of a button that something stands on, at the upper left corner of its plate, over that thing. Where the plate is so
 * narrow that the thing hides its border as well, the border goes around the tag: the same pieces, lit in the same order.
 */
export function PlateTag({ kind, color = 0, face, row, framed, need, on }: {
  kind: PlateKind; color?: number; face: Face; row: number;
  /** In a colored wall: it stays within the opening. */
  framed: boolean;
  need: number; on: number;
}) {
  const lamp = kind === 'goal' ? LAMPS.goal : LAMPS.groups[color];
  const out = framed ? 0.5 : 1.6;
  const whole = isCramped(face);
  return (
    <svg className={`plate-tag ${framed ? 'is-framed' : ''} ${whole ? 'is-whole' : ''}`} viewBox="0 0 24 24" aria-hidden="true" style={{
      left: `${(face.left - out) * 2.5}%`, top: `${(face.top - out) * 2.5}%`, zIndex: rowZ(row, 16),
    }}>
      <circle cx="12" cy="12" r={whole ? 11.4 : 10.8} fill="#fff" stroke={lamp.ink} strokeWidth={whole ? 0.9 : 2} />
      {whole && (
        <g fill="none" strokeLinecap="round" strokeWidth="3.2">
          {tagLamps(need).map((d, i) => <path key={d} d={d} stroke={i < on ? lamp.deep : '#c3cede'} />)}
        </g>
      )}
      <g fill={lamp.deep} stroke={lamp.deep} strokeLinejoin="round"><Sign kind={kind} x={12} y={kind === 'and' ? 12.2 : 12} k={whole ? 0.62 : 0.86} /></g>
    </svg>
  );
}
