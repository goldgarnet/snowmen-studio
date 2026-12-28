import type { CSSProperties } from 'react';
import type { TriangleCorner } from '../../../types';
import { ART, flakeSrc, type FlakePlace } from './assets';
import { B, HIGH, L, R, ROOM, T, cornerRadius, rowZ } from './terrain';

// 칸에 깔리는 그림들: 눈꽃 · 목적지 · 영혼 발판 · 구멍 · 균열 · 터널 · 삼각 벽 · 돌벽. 버튼은 Plate.tsx, 색 벽은 ColorWall.tsx.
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

export function FlakeArt({ on = 'ground' }: { on?: FlakePlace }) {
  return (
    <div className={`art-flake on-${on}`}>
      <img src={flakeSrc(on)} alt="" draggable={false} />
      {on === 'ground' && <><i className="twinkle a" /><i className="twinkle b" /></>}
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

// 모서리 삼각 벽: 막힌 두 변은 돌, 빗면은 눈덩이가 꺾이는 얼음 거울. 왼쪽 모양만 그리고 오른쪽은 뒤집는다.
// 다른 벽과 같은 높이로 서므로(HIGH) 붙은 벽과 단차가 없다. front = 윗면 밑으로 보이는 앞면.
const WEDGE = {
  top: {
    clip: 'polygon(2% 2%, 68% 2%, 2% 68%)',
    outline: 'M.9 .9H27.6L.9 27.6Z', ice: 'M27.6 .9L.9 27.6V18.4L18.4 .9Z', lit: 'M27.6 .9L.9 27.6V25L25 .9Z', deep: 'M20.4 .9L.9 20.4V18.4L18.4 .9Z',
    seam: 'M18.4 .9L.9 18.4', glint: 'M18.9 4.7L10.9 12.7M8.2 15.4L6.7 16.9', front: `M27.6 .9L.9 27.6V${27.6 + HIGH}L27.6 ${0.9 + HIGH}Z`, frontFill: '#4a84b8',
  },
  bottom: {
    clip: 'polygon(2% 98%, 68% 98%, 2% 32%)',
    outline: 'M.9 39.1H27.6L.9 12.4Z', ice: 'M27.6 39.1L.9 12.4V21.6L18.4 39.1Z', lit: 'M27.6 39.1L.9 12.4V15L25 39.1Z', deep: 'M20.4 39.1L.9 19.6V21.6L18.4 39.1Z',
    seam: 'M18.4 39.1L.9 21.6', glint: 'M4.7 21.1L12.7 29.1M15.4 31.8L16.9 33.3', front: `M.9 39.1H27.6V${39.1 + HIGH}H.9Z`, frontFill: '#3b4a70',
  },
} as const;

export function TriangleArt({ corner, row, arch = 0 }: { corner: TriangleCorner; row: number; arch?: number }) {
  const top = corner === 'tl' || corner === 'tr';
  const left = corner === 'tl' || corner === 'bl';
  const aside = `${arch & (left ? L : R) ? (left ? ROOM : -ROOM) : 0}% calc(${arch & (top ? T : B) ? (top ? ROOM : -ROOM) : 0}% - var(--lift))`;
  const w = top ? WEDGE.top : WEDGE.bottom;
  // 거울 방향은 늘 보여야 하므로 물체보다 위에 그린다(물체는 빈 쪽으로 비켜 선다).
  return (
    <div className={`art-wedge ${left ? '' : 'is-right'}`} style={{ zIndex: rowZ(row, 3), translate: aside }}>
      <svg viewBox="0 0 40 40"><path d={w.front} fill={w.frontFill} stroke={INK} strokeWidth="1.3" strokeLinejoin="round" /></svg>
      <div className="wedge-stone" style={{ clipPath: w.clip }} />
      <svg viewBox="0 0 40 40">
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

// 벽(2026-12-29): 한 칸 = 돌 블록 하나, 어디에 있든 똑같다. 블록은 제 칸 위에 서 있다 — 앞면의 밑동이 칸의 아래 변이고, 윗면은 칸과
// 똑같은 네모가 조금(HIGH) 위로 올라간 것이다. 이웃은 전혀 보지 않는다. 앞(아랫줄)에 벽이 서면 그 벽의 윗면이 이 벽의 앞면을
// 정확히 가려서, 위아래로 쌓인 벽은 무엇이든 단차 없이 이어진다. 그래서 아랫줄 벽을 윗줄 것보다 위에 그린다(rowZ).
// 높이는 앞면에서 이어지는 그늘이 말한다(WallShade.tsx).

/** A number that looks random and always is the same for a cell. */
function dice(row: number, col: number): number {
  let n = Math.imul(row + 3, 73856093) ^ Math.imul(col + 5, 19349663);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  return (n ^ (n >>> 13)) >>> 0;
}

/**
 * The snow that lies on the middle of some blocks: one of 16 drawings (wall_snow.webp), half of them mirrored. The blocks
 * with the highest number around get it, so it is scattered evenly and not in heaps, and never the same as beside it.
 */
function snowOn(row: number, col: number): CSSProperties | null {
  const n = dice(row, col);
  const highest = [[0, 1], [1, 0], [0, -1], [-1, 0]].every(([dr, dc]) => n > dice(row + dr, col + dc));
  if (!highest && n < 0xc0000000) return null;
  const pick = (row * 7 + col * 3 + ((n >>> 9) & 1)) & 15;
  return { backgroundPosition: `${(pick % 4) * 100 / 3}% ${(pick >> 2) * 100 / 3}%`, transform: n & 4096 ? 'scaleX(-1)' : undefined };
}

/** Only an arch on its side moves the edge of a wall. */
export function WallArt({ row, col, arch = 0 }: { row: number; col: number; arch?: number }) {
  const gap = (side: number) => (arch & side ? `${ROOM}%` : '0%');
  const snow = snowOn(row, col);
  return (
    <div className="art-wall" style={{ inset: `${gap(T)} ${gap(R)} ${gap(B)} ${gap(L)}`, zIndex: rowZ(row, 0) }}>
      <div className="wall-top" />
      <i className="wall-lip" />
      {snow && <i className="wall-snow" style={snow} />}
    </div>
  );
}

/** The cell of a covered soul plate keeps a border in its color, so the plate is not forgotten under a crate. */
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
