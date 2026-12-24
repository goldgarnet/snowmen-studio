import type { CSSProperties, ReactNode } from 'react';
import type { TriangleCorner } from '../../../types';
import type { GroupKind } from '../../../utils/buttonGroups';
import type { GroupPalette } from '../groupPalette';
import { ART, PLATES } from './assets';
import { B, L, R, T, cornerRadius, rowZ } from './terrain';

// 칸에 깔리는 그림들: 눈꽃 · 목적지 · 버튼 · 영혼 발판 · 구멍 · 균열 · 터널 · 색 벽(틀) · 삼각 벽 · 돌벽.
// 크기는 모두 --cs(칸 한 변, px)에서 나온다. 색·그림자·움직임은 Grid.css.

const NUMBER_FONT = "Pretendard, -apple-system, 'Malgun Gothic', sans-serif";

export function GoalArt({ locked }: { locked: boolean }) {
  return (
    <div className={`art-goal ${locked ? 'is-locked' : 'is-active'}`}>
      <span className="goal-glow" />
      <img className="goal-off" src={ART.goalLocked} alt="" draggable={false} />
      <img className="goal-on" src={ART.goal} alt="" draggable={false} />
    </div>
  );
}

/** On a button, the goal or the soul plate only the arms are drawn: they reach past it and leave its middle free. */
export function FlakeArt({ onPlate = false }: { onPlate?: boolean }) {
  return (
    <div className={`art-flake ${onPlate ? 'on-plate' : ''}`}>
      <img src={onPlate ? ART.flakeRing : ART.flake} alt="" draggable={false} />
      {!onPlate && <><i className="twinkle a" /><i className="twinkle b" /></>}
    </div>
  );
}

export function SoulPlateArt({ armed }: { armed: boolean }) {
  return (
    <div className={`art-soul ${armed ? 'is-armed' : ''}`}>
      <span className="soul-glow" />
      <img src={ART.soul} alt="" draggable={false} />
    </div>
  );
}

/** A footplate with its required mass (the mass moves to the corner badge while something covers it). */
export function PlateArt({ kind, color = 0, palette, mass, pressed, size }: {
  kind: 'goal' | GroupKind; color?: number; palette?: GroupPalette | null; mass: number | null; pressed: boolean; size: number;
}) {
  const src = kind === 'goal' ? ART.plateGoal : PLATES[kind][color];
  const text = kind === 'goal' ? '#17683a' : palette?.button.text ?? '#334';
  const glow = kind === 'goal' ? '#3fd07c' : palette?.wall.fill ?? '#fff';
  return (
    <div className={`art-plate is-${kind} ${pressed ? 'is-pressed' : ''}`} style={{ '--glow': glow } as CSSProperties}>
      <div className="plate-body">
        <img src={src} alt="" draggable={false} />
        {mass != null && size >= 16 && <b style={{ color: text }}>{mass}</b>}
      </div>
    </div>
  );
}

export function HoleArt({ edges, size }: { edges: number; size: number }) {
  return (
    <div className="art-hole" style={{ borderRadius: cornerRadius(edges, size * 0.22) }}>
      {(edges & T) !== 0 && <span className="hole-wall" />}
      {(edges & L) !== 0 && <span className="hole-side left" />}
      {(edges & R) !== 0 && <span className="hole-side right" />}
      {(edges & B) !== 0 && <span className="hole-lip" />}
    </div>
  );
}

export function CrackArt({ warm, armed, turn }: { warm: boolean; armed: boolean; turn: number }) {
  return (
    <div className={`art-crack ${armed ? 'is-armed' : ''}`}>
      <img src={armed ? ART.crackArmed : warm ? ART.crackWarm : ART.crack} alt="" draggable={false}
        style={{ transform: `rotate(${turn * 90}deg)` }} />
    </div>
  );
}

const INK = '#22385c';
/** How far a wall stays away from an arch on its side, in % of a cell. */
const ROOM = 6.5;

/**
 * A covered passage: stone on its two closed sides, open along the way through. The roof is
 * only an arch at the entrances, so nothing crosses what stands inside.
 */
export function TunnelArt({ vertical, row, arch = 0 }: { vertical: boolean; row: number; arch?: number }) {
  const near = vertical ? 'M5.6 7.6C11 1.6 29 1.6 34.4 7.6' : 'M4.2 8.6C1 15 1 26 4.2 33.4';
  const gap = (side: number) => (arch & side ? `${ROOM}%` : undefined);
  /** An arch at an entrance stands before it: the passage starts behind that. */
  const ends: CSSProperties = vertical ? { top: gap(T), bottom: gap(B) } : { left: gap(L), right: gap(R) };
  const roofs = vertical ? [{ d: near, move: arch & T ? 'translate(0,2.6)' : undefined }] : [
    { d: near, move: arch & L ? 'translate(2.6,0)' : undefined },
    { d: 'M35.8 8.6C39 15 39 26 35.8 33.4', move: arch & R ? 'translate(-2.6,0)' : undefined },
  ];
  return (
    <>
      <div className={`art-tunnel-floor ${vertical ? 'is-vertical' : ''}`} style={ends} />
      {/* 가로 터널은 위쪽 벽이 물체 뒤, 아래쪽 벽이 앞에 선다. */}
      {!vertical && <span className="tunnel-side back" style={{ zIndex: rowZ(row, 1), ...ends }} />}
      {!vertical && <span className="tunnel-side front" style={{ zIndex: rowZ(row, 3), ...ends }} />}
      {vertical && <span className="tunnel-side left" style={{ zIndex: rowZ(row, 1), ...ends }} />}
      {vertical && <span className="tunnel-side right" style={{ zIndex: rowZ(row, 1), ...ends }} />}
      <svg className="art-svg" viewBox="0 0 40 40" style={{ zIndex: rowZ(row, 1) }}>
        {roofs.map(({ d, move }) => (
          <g key={d} transform={move} fill="none" strokeLinecap="round">
            <path d={d} stroke={INK} strokeWidth="4.8" />
            <path d={d} stroke="#9db4d3" strokeWidth="2.6" />
            <path d={d} stroke="#fff" strokeWidth="1" transform="translate(-0.4,-0.8)" />
          </g>
        ))}
      </svg>
    </>
  );
}

// 색 벽: 네 면만 벽이고 가운데는 뚫려 있다(우물 모양). AND 는 둥글고 OR 는 각지다 — 버튼의 원·육각형과 같은 구분.
// 좌표는 한 칸 = 40. 벽 윗면(rim)은 칸 위쪽으로 조금 넘어 올라가고, 앞면은 돌벽 앞면만큼 높다.
// 아치가 선 쪽은 아치가 설 만큼 물러난다: 둘이 같은 자리에 겹쳐 서지 않는다.
interface Frame {
  rim: string; hole: string; front: string; course: string; joints: string; inside: string; sides: readonly string[]; ground: string;
  /** Middle, top and width of the wall, and how high its front is. */
  x: number; top: number; wide: number; tall: number;
  /** The mark on its front: where, and how big. */
  mark: { y: number; r: number };
  /** Where the side of the opening ends: below that the wall stands in front of the thing inside. */
  near: number;
}

const num = (value: number) => String(Math.round(value * 100) / 100);

function frameOf(kind: GroupKind, arch: number): Frame {
  const and = kind === 'and';
  const left = arch & L ? 3.6 : 1;
  const right = arch & R ? 36.4 : 39;
  const x = (left + right) / 2;
  // 뒷면 윗변 · 구멍 윗변 · 뒷면 안쪽 높이 · 구멍 아랫변 · 앞면 윗변
  const [top, inner, deep, sill, lip] = arch & T ? [3.6, 6.8, 2.6, 23.4, 27.2] : [-3.4, 1, 4.8, 21.4, 25.6];
  const foot = 39;
  const mid = (lip + foot) / 2;
  /** The corners of the outline and of the opening are round (AND) or cut off (OR). */
  const [a, b, c, d] = and ? [8.6, 7, 5.2, 4.4] : [7.8, 6.6, 5, 4.4];
  const to = (rx: number, ry: number, sweep: 0 | 1, px: number, py: number) => (
    and ? `A${rx} ${ry} 0 0 ${sweep} ${num(px)} ${num(py)}` : `L${num(px)} ${num(py)}`
  );
  const box = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number) => (
    `M${num(x0 + rx)} ${num(y0)}H${num(x1 - rx)}${to(rx, ry, 1, x1, y0 + ry)}V${num(y1 - ry)}${to(rx, ry, 1, x1 - rx, y1)}`
    + `H${num(x0 + rx)}${to(rx, ry, 1, x0, y1 - ry)}V${num(y0 + ry)}${to(rx, ry, 1, x0 + rx, y0)}Z`
  );
  /** The lower edge of the rim, and the same line further down the front. */
  const edge = (y: number) => `M${num(left)} ${num(y - b)}${to(a, b, 0, left + a, y)}H${num(right - a)}${to(a, b, 0, right, y - b)}`;
  const lines = (list: readonly (readonly [number, number, number])[]) => list.map(([px, from, until]) => `M${num(px)} ${num(from)}V${num(until)}`).join('');
  const side = (px: number, out: number) => (and
    ? `M${num(px)} ${num(lip - 7)}C${num(px)} ${num(lip - 4.2)} ${num(px + 1.8 * out)} ${num(lip - 1.8)} ${num(px + 4.2 * out)} ${num(lip - 0.7)}V${num(foot - 0.8)}`
      + `C${num(px + 1.8 * out)} ${num(foot - 1.8)} ${num(px)} ${num(foot - 4.2)} ${num(px)} ${num(foot - 7)}Z`
    : `M${num(px)} ${num(lip - b)}L${num(px + a * out)} ${num(lip)}V${num(foot)}L${num(px)} ${num(foot - b)}Z`);
  const [x0, x1] = [left + 5.2, right - 5.2];
  return {
    rim: box(left, top, right, lip, a, b),
    hole: box(x0, inner, x1, sill, c, d),
    front: `${edge(lip)}V${num(foot - b)}${to(a, b, 1, right - a, foot)}H${num(left + a)}${to(a, b, 1, left, foot - b)}Z`,
    course: edge(mid),
    joints: lines(and
      ? [[x - 6, lip, mid], [x + 6, lip, mid], [left + 3.6, lip - 1, mid - 1.1], [right - 3.6, lip - 1, mid - 1.1], [left + 7.4, mid - 0.1, foot - 0.1], [right - 7.4, mid - 0.1, foot - 0.1], [x, mid, foot]]
      : [[x - 4.8, lip, mid], [x + 4.8, lip, mid], [left + 3.9, lip - 3.2, mid - 3.3], [right - 3.9, lip - 3.2, mid - 3.3], [x - 7.6, mid, foot], [x + 7.6, mid, foot]]),
    inside: `M${num(x0)} ${num(inner + d)}${to(c, d, 1, x0 + c, inner)}H${num(x1 - c)}${to(c, d, 1, x1, inner + d)}V${num(inner + d + deep)}`
      + `${to(c, d, 0, x1 - c, inner + deep)}H${num(x0 + c)}${to(c, d, 0, x0, inner + d + deep)}Z`,
    sides: [side(left, 1), side(right, -1)],
    ground: and
      ? box(left, arch & T ? 3.6 : 2, right, 38.4, 8, 8) + box(left + 6.2, arch & T ? 9.4 : 8.2, right - 6.2, 32.2, 5, 5)
      : box(left, arch & T ? 3.6 : 2, right, 38.4, 7.4, 7.4) + box(left + 6.2, arch & T ? 9.4 : 8.2, right - 6.2, 32.2, 4.6, 4.6),
    x, top, wide: right - left, tall: foot - lip, near: sill - d,
    // 아래쪽 아치의 숫자판에 가리지 않게 조금 위로.
    mark: arch & B ? { y: lip + 3.9, r: 3.3 } : { y: lip + 5.3, r: 4 },
  };
}
/** Every wall there is, by the sides that make room for an arch. */
const framesOf = (kind: GroupKind) => Array.from({ length: 16 }, (_, arch) => frameOf(kind, arch));
const FRAMES: Record<GroupKind, readonly Frame[]> = { and: framesOf('and'), or: framesOf('or') };
const FRAME_SNOW = 'M9 -2.2C9.6 -4.8 14 -5 15.8 -3.4C18 -5.4 22.6 -5.3 24.2 -3.4C26 -4.9 30.4 -4.6 31 -2.2C30.4 -.4 28 -.8 26.8 -1.6C25.2 .1 21.6 0 20.2 -1.4C18.4 .2 15 -.1 13.8 -1.6C12.4 -.5 9.4 -.6 9 -2.2Z';

/** The mark of the group's buttons on its wall: a circle (AND) or a hexagon (OR). */
function Mark({ kind, x, y, r, fill, line, width = 1.2 }: { kind: GroupKind; x: number; y: number; r: number; fill: string; line: string; width?: number }) {
  return kind === 'and'
    ? <circle cx={x} cy={y} r={r} fill={fill} stroke={line} strokeWidth={width} />
    : <polygon points={hexPoints(r * 1.12, x, y)} fill={fill} stroke={line} strokeWidth={width} strokeLinejoin="round" />;
}

/**
 * AND/OR wall: as tall as a stone wall, but only on the four sides of the cell. The middle stays
 * open, because the cell may hold a button, a goal or a flake, and whatever is inside when it
 * closes stays trapped in plain sight. The far side is behind that thing, the near side in front.
 * Open, it has sunk into the ground and only a dashed trace is left.
 */
export function ColorWallArt({ kind, closed, palette, row, size, arch = 0 }: {
  kind: GroupKind; closed: boolean; palette: GroupPalette['wall']; row: number; size: number;
  /** The sides with an arch. */
  arch?: number;
}) {
  const w = FRAMES[kind][arch];
  const snow = `translate(${w.x},${w.top + 3.4}) scale(${w.wide / 38},1) translate(-20,0)`;
  const tiny = size < 16;
  const { fill, edge } = palette;
  const solid = (
    <g>
      <path d={w.inside} fill={fill} stroke={edge} strokeWidth="1" />
      <path d={w.inside} fill="#14213f" opacity="0.46" />
      <path d={w.front} fill={fill} />
      <path d={w.front} fill="#14213f" opacity="0.1" />
      {!tiny && w.sides.map((d) => <path key={d} d={d} fill="#14213f" opacity="0.16" />)}
      {!tiny && <path d={`${w.course}${w.joints}`} fill="none" stroke={edge} strokeWidth="1" opacity="0.75" />}
      <path d={w.front} fill="none" stroke={edge} strokeWidth="1.3" strokeLinejoin="round" />
      <path d={w.rim + w.hole} fill={fill} fillRule="evenodd" />
      <path d={w.rim + w.hole} fill="#fff" fillRule="evenodd" opacity="0.38" />
      <path d={w.rim + w.hole} fill="none" stroke={edge} strokeWidth="1.3" strokeLinejoin="round" />
      {!tiny && (
        <>
          <path d={FRAME_SNOW} fill="#a9c4e2" transform={`translate(0,.9) ${snow}`} />
          <path d={FRAME_SNOW} fill="#fff" transform={snow} />
          <Mark kind={kind} x={w.x} y={w.mark.y} r={w.mark.r} fill="#fff" line={edge} width={1.5} />
          <Mark kind={kind} x={w.x} y={w.mark.y} r={w.mark.r * 0.45} fill={fill} line={edge} width={0.8} />
        </>
      )}
    </g>
  );
  return (
    <div className={`art-frame ${closed ? 'is-closed' : 'is-open'}`} style={{ '--sink': `${w.tall}px`, '--near': `${w.near * 2.5}%` } as CSSProperties}>
      <svg className="art-svg frame-trace" viewBox="0 0 40 40">
        <path d={w.ground} fill={fill} fillOpacity="0.16" fillRule="evenodd" />
        <path d={w.ground} fill="none" stroke={edge} strokeWidth="1.4" strokeDasharray="3.2 2.6" opacity="0.85" />
        {!tiny && <Mark kind={kind} x={w.x} y={arch & B ? 32.4 : 35.3} r={2.9} fill={fill} line={edge} />}
      </svg>
      {/* 같은 벽을 두 번 그린다: 한 번은 안에 든 것 뒤에, 아래쪽 절반은 그 앞에. */}
      <svg className="art-svg frame-solid" viewBox="0 0 40 40" style={{ zIndex: rowZ(row, 1) }}>{solid}</svg>
      <svg className="art-svg frame-solid is-near" viewBox="0 0 40 40" style={{ zIndex: rowZ(row, 4) }}>{solid}</svg>
    </div>
  );
}

function hexPoints(r: number, cx = 20, cy = 20): string {
  return [0, 60, 120, 180, 240, 300]
    .map((deg) => {
      const a = (deg * Math.PI) / 180;
      return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    })
    .join(' ');
}

// 모서리 삼각 벽: 막힌 두 변은 돌, 빗면은 눈덩이가 꺾이는 얼음 거울. 왼쪽 모양만 그리고 오른쪽은 뒤집는다.
const WEDGE = {
  top: {
    clip: 'polygon(2% 2%, 68% 2%, 2% 68%)',
    outline: 'M.9 .9H27.6L.9 27.6Z', ice: 'M27.6 .9L.9 27.6V18.4L18.4 .9Z', lit: 'M27.6 .9L.9 27.6V25L25 .9Z', deep: 'M20.4 .9L.9 20.4V18.4L18.4 .9Z',
    seam: 'M18.4 .9L.9 18.4', glint: 'M18.9 4.7L10.9 12.7M8.2 15.4L6.7 16.9', shade: 'M31 1H27.6L1 27.6V31Z',
    snow: 'M.9 .9H18C15.4 4.4 13.2 2.7 10.7 4.2C7.6 6 5.2 3.7 .9 6.2Z',
  },
  bottom: {
    clip: 'polygon(2% 98%, 68% 98%, 2% 32%)',
    outline: 'M.9 39.1H27.6L.9 12.4Z', ice: 'M27.6 39.1L.9 12.4V21.6L18.4 39.1Z', lit: 'M27.6 39.1L.9 12.4V15L25 39.1Z', deep: 'M20.4 39.1L.9 19.6V21.6L18.4 39.1Z',
    seam: 'M18.4 39.1L.9 21.6', glint: 'M4.7 21.1L12.7 29.1M15.4 31.8L16.9 33.3', shade: '',
    snow: 'M.9 39.1V31.4C3.2 29.9 4.7 32.4 7 31.9C9.6 31.3 9.8 34.2 12 34.7C14.3 35.2 14 37.6 16 39.1Z',
  },
} as const;

export function TriangleArt({ corner, row, arch = 0 }: { corner: TriangleCorner; row: number; arch?: number }) {
  const top = corner === 'tl' || corner === 'tr';
  const left = corner === 'tl' || corner === 'bl';
  const aside = `${arch & (left ? L : R) ? (left ? ROOM : -ROOM) : 0}% ${arch & (top ? T : B) ? (top ? ROOM : -ROOM) : 0}%`;
  const w = top ? WEDGE.top : WEDGE.bottom;
  // 거울 방향은 늘 보여야 하므로 물체보다 위에 그린다(물체는 빈 쪽으로 비켜 선다).
  return (
    <div className={`art-wedge ${left ? '' : 'is-right'}`} style={{ zIndex: rowZ(row, 3), translate: aside }}>
      {w.shade && <svg viewBox="0 0 40 40"><path d={w.shade} fill="#1c3266" opacity="0.16" /></svg>}
      <div className="wedge-stone" style={{ clipPath: w.clip }} />
      <svg viewBox="0 0 40 40">
        <path d={w.snow} fill="#a9c4e2" transform={top ? 'translate(0,0.9)' : 'translate(0.8,-0.6)'} />
        <path d={w.snow} fill="#fff" />
        <path d={w.ice} fill="#9bd5fb" />
        <path d={w.deep} fill="#5fa7dd" />
        <path d={w.lit} fill="#e3f6ff" />
        <path d={w.glint} stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        <path d={w.seam} stroke={INK} strokeWidth="0.9" opacity="0.7" />
        <path d={w.outline} fill="none" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

// 벽 윗면의 눈 띠 — 양끝 높이가 같아 옆 칸과 이어진다.
const SNOW_LIP = [
  'M0 0H40V4.6C37.4 7.6 33.6 7.8 31 5.2C28.4 9 22 9.4 19 5.8C16 8.4 10.6 8.6 8.4 5.4C6 7.8 2.6 7.4 0 4.6Z',
  'M0 0H40V4.6C38 6.9 35.2 7.1 33 5.3C30 9.6 24.4 9.2 22.4 5.8C19 7.8 15.6 7.6 13.6 5.2C10.6 9.4 4.4 9 0 4.6Z',
  'M0 0H40V4.6C36.6 8.8 31.2 8.6 28.6 5.5C25.8 7.8 21 7.6 18.6 5C15.4 9.4 9 9.2 6.6 5.6C4.8 6.8 2 6.8 0 4.6Z',
];

export function WallArt({ exposed, radius, variant, row, arch = 0 }: { exposed: number; radius?: string; variant: number; row: number; arch?: number }) {
  const lip = SNOW_LIP[variant % SNOW_LIP.length];
  const gap = (side: number) => (arch & side ? `${ROOM}%` : undefined);
  return (
    <div className={`art-wall ${exposed & T ? 't' : ''} ${exposed & R ? 'r' : ''} ${exposed & B ? 'b' : ''} ${exposed & L ? 'l' : ''}`}
      style={{ borderRadius: radius, zIndex: rowZ(row, 0), top: gap(T), right: gap(R), bottom: gap(B), left: gap(L) }}>
      <div className="wall-top" />
      {(exposed & B) !== 0 && (
        <div className="wall-front">
          <svg viewBox="0 0 40 10" preserveAspectRatio="none"><path d={lip} fill="#a9c4e2" transform="translate(0,0.9)" /><path d={lip} fill="#fff" /></svg>
        </div>
      )}
      {(exposed & T) !== 0 && (
        <svg className="wall-snow" viewBox="0 0 40 10" preserveAspectRatio="none">
          <path d={SNOW_LIP[(variant + 1) % SNOW_LIP.length]} fill="#a9c4e2" transform="translate(0,1)" />
          <path d={SNOW_LIP[(variant + 1) % SNOW_LIP.length]} fill="#fff" />
        </svg>
      )}
    </div>
  );
}

/** Required mass of a covered button, in the shape of the button; filled once it is pressed. */
export function MassBadge({ mass, kind, palette, pressed, row }: {
  mass: number; kind: 'goal' | GroupKind; palette: GroupPalette | null; pressed: boolean; row: number;
}) {
  const title = pressed ? `요구 질량 ${mass} · 눌림` : `요구 질량 ${mass} · 아직 안 눌림`;
  const line = kind === 'goal' ? '#1f7a43' : palette?.badge.line ?? '#456';
  const fill = !pressed ? '#ffffff' : kind === 'goal' ? '#2fa562' : palette?.badge.on ?? '#456';
  const text = !pressed ? (kind === 'goal' ? '#17683a' : palette?.badge.text ?? '#345') : kind === 'goal' ? '#fff' : palette?.badge.onText ?? '#fff';
  let shape: ReactNode;
  if (kind === 'or') shape = <polygon points={hexPoints(18.6)} fill={fill} stroke={line} strokeWidth="3.4" strokeLinejoin="round" />;
  else if (kind === 'and') shape = <circle cx="20" cy="20" r="17.4" fill={fill} stroke={line} strokeWidth="3.4" />;
  else shape = <rect x="3" y="3" width="34" height="34" rx="9" fill={fill} stroke={line} strokeWidth="3.4" />;
  return (
    <svg className="mass-badge" viewBox="0 0 40 40" style={{ zIndex: rowZ(row, 16) }}>
      <title>{title}</title>
      {shape}
      <text x="20" y="28.4" textAnchor="middle" fontSize="24" fontWeight="800" fill={text} fontFamily={NUMBER_FONT}>{mass}</text>
    </svg>
  );
}

/** The cell of a covered footplate keeps a border in its color, so the plate is not forgotten under a crate. */
export function PlateRing({ color }: { color: string }) {
  return <span className="plate-ring" style={{ borderColor: color }} />;
}

/** Snow lies under the object standing here. */
export function FlakeUnderBadge({ row }: { row: number }) {
  return (
    <span className="flake-badge" title="이 물체 밑에 눈꽃이 있음" style={{ zIndex: rowZ(row, 16) }}>
      <img src={ART.flakeMark} alt="" draggable={false} />
    </span>
  );
}

// 아치: 돌로 된 낮은 문. 색 벽(칸을 두르는 틀)과 헷갈리지 않게 색이 없고, 칸 경계 위에만 선다.
// 가운데 문 모양 표지의 숫자까지 지나갈 수 있다. 크기 2 문은 표지가 더 높고 들보가 두 겹이다.
const GATE = { stone: '#8292ac', lit: '#d3deed', dark: '#5b6a86', line: '#1b2743' };

/**
 * An arch on the border of two cells: only things up to `level` in size pass under it. Its beam
 * stands on the border, behind what is in front of it; the sign is drawn on top of everything.
 * The drawing is a cell square centered on the middle of the border.
 */
export function ArchArt({ level, vertical, part }: { level: number; vertical: boolean; part: 'beam' | 'sign' }) {
  const high = level === 2;
  if (part === 'sign') {
    // On the border itself: what lies in the two cells stays free.
    const gate = (grow: number) => {
      const r = 5 + grow;
      return `M${20 - r} ${24.6 + grow}V19.2A${r} ${r} 0 0 1 ${20 + r} 19.2V${24.6 + grow}Z`;
    };
    return (
      <svg className="art-arch" viewBox="0 0 40 40" aria-hidden="true">
        <path d={gate(1)} fill={GATE.line} />
        <path d={gate(0)} fill="#fff" />
        <path d={gate(-1.1)} fill="#2c3a58" />
        <text x="20" y="22.9" textAnchor="middle" fontSize="8.6" fontWeight="800" fill="#fff" fontFamily={NUMBER_FONT}>{level}</text>
      </svg>
    );
  }
  const { stone, lit, line } = GATE;
  if (vertical) {
    // Seen from its end: the top of a narrow wall running down the border.
    const half = high ? 2.8 : 2;
    return (
      <svg className="art-arch" viewBox="0 0 40 40" aria-hidden="true">
        <rect x={20 - half} y="-1" width={half * 2} height="42" fill={lit} stroke={line} strokeWidth="1.2" />
        <rect x={20 + half - 1.6} y="0" width="1.1" height="40" fill={stone} />
        <path d={`M${20 - half} 10h${half * 2}M${20 - half} 30h${half * 2}${high ? 'M20 0V40' : ''}`} stroke={line} strokeWidth="0.8" />
        {[0, 40].map((y) => <GatePost key={y} x={20} y={y} />)}
      </svg>
    );
  }
  const [top, foot] = high ? [16.8, 22.8] : [17.6, 22.2];
  return (
    <svg className="art-arch" viewBox="0 0 40 40" aria-hidden="true">
      <path d={`M0 ${foot + 1.1}H40`} stroke="#14213f" strokeWidth="1.8" opacity="0.2" />
      <rect x="-1" y={top} width="42" height={foot - top} fill={stone} stroke={line} strokeWidth="1.2" />
      <rect x="-1" y={top} width="42" height="2" fill={lit} stroke={line} strokeWidth="0.8" />
      <path d={`M10 ${top + 2}V${foot}M30 ${top + 2}V${foot}${high ? `M0 ${top + 4}H40` : ''}`} stroke={line} strokeWidth="0.8" />
      {[0, 40].map((x) => <GatePost key={x} x={x} y={20} />)}
    </svg>
  );
}

/** A post on the corner of the cells (`x`, `y`), shared by the arches that meet there. */
function GatePost({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x},${y})`}>
      <rect x="-3" y="-3" width="6" height="7.4" rx="1" fill={GATE.dark} stroke={GATE.line} strokeWidth="1.1" />
      <rect x="-3.6" y="-5" width="7.2" height="3.8" rx="1.3" fill={GATE.lit} stroke={GATE.line} strokeWidth="1.1" />
    </g>
  );
}
