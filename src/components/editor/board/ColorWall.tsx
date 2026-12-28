import type { CSSProperties } from 'react';
import type { GroupKind } from '../../../utils/buttonGroups';
import { groove } from './groove';
import { LAMPS } from './lamps';
import { B, L, R, ROOM, T, rowZ } from './terrain';

// 색 벽(2026-12-29): 돌벽과 똑같은 돌 블록에 네모난 구멍을 낸 것. 테두리에 새긴 홈이 그룹 색으로 빛난다(버튼의 홈과 같은 말이다).
//   열렸을 때 — 블록이 바닥 홈에 내려앉아 눈에 덮인 채 칸을 꽉 채운다. 무엇이든 그 위를 지나간다.
//   닫힐 때   — 네모가 모양 그대로 돌벽 높이(HIGH)까지 똑바로 위로 올라간다. 밑동은 바닥에 그대로 있고 그 사이로 앞면이 드러나며,
//               솟는 만큼 바닥에 그늘이 진다(WallShade.tsx). 다 솟으면 돌벽과 같은 높이라 어디에 붙어도 단차가 없다.
// 얼마나 솟았는지는 --up(0 바닥 … 1 돌벽과 같은 높이) 하나가 정한다(Grid.css). 바닥보다 아래는 밑동 선에서 잘려 보이지 않을 뿐이다.
// 안에 든 것은 크기 그대로 벽과 함께 올라간다(assets.ts raiseLine). 좌표는 한 칸 = 40.

/** The middle of the groove, from the outer edge, and its corners. */
const LINE = 4.2;
const BEND = 3.4;

/** AND: one piece of the groove for every button of the group, and as many lit as are pressed. OR: one whole ring with a round lamp. */
function Groove({ kind, w, h, total, lit, size }: { kind: GroupKind; w: number; h: number; total: number; lit: number; size: number }) {
  const n = kind === 'or' ? 1 : Math.max(1, total);
  const paths = groove(LINE, LINE, w - LINE, h - LINE, BEND, n, n > 6 ? 4 : 5.4);
  /** On a small cell the line takes the whole groove, so its color still shows. */
  const small = size < 32;
  const isLit = (i: number) => (kind === 'or' ? lit > 0 : i < lit);
  return (
    <svg className={`groove ${small ? 'is-small' : ''}`} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <g className="groove-bed">{paths.map((d) => <path key={d} d={d} />)}{kind === 'or' && <circle cx={w / 2} cy={h - LINE} r="1.5" />}</g>
      <g className="groove-line">{paths.map((d, i) => <path key={d} d={d} className={isLit(i) ? 'is-lit' : ''} />)}
        {kind === 'or' && <circle cx={w / 2} cy={h - LINE} r="1.5" className={lit > 0 ? 'is-lit' : ''} />}</g>
      <g className="groove-core">{paths.map((d, i) => (isLit(i) ? <path key={d} d={d} /> : null))}{kind === 'or' && lit > 0 && <circle cx={w / 2} cy={h - LINE} r="0.9" />}</g>
    </svg>
  );
}

export function ColorWallArt({ kind, closed, color, row, size, arch, total, lit }: {
  kind: GroupKind; closed: boolean; color: number; row: number; size: number;
  /** The sides with an arch. */
  arch: number;
  /** How many buttons the group has, and how many of them are pressed. */
  total: number; lit: number;
}) {
  const lamp = LAMPS.groups[color];
  const room = (side: number) => (arch & side ? ROOM * 0.4 : 0);
  const [w, h] = [40 - room(L) - room(R), 40 - room(T) - room(B)];
  const px = (n: number) => (n * size) / 40;
  return (
    <div className={`art-frame rises ${closed ? 'is-closed' : ''}`} style={{
      '--face': lamp.face, '--deep': lamp.deep, '--on': lamp.on, '--glow': lamp.glow, '--z': rowZ(row, 0),
      left: px(room(L)), top: px(room(T)), width: px(w), height: px(h),
    } as CSSProperties}>
      {/* On the ground: the shade inside, and the far side of the wall, which rises from the far edge of the opening. */}
      <i className="frame-dusk" />
      <div className="frame-well"><i /></div>
      {/* The block. What is below its foot is cut away. */}
      <div className="frame-rise">
        <div className="frame-block">
          <div className="hollow">
            <i className="hollow-stone" /><i className="hollow-rim" />
            <Groove kind={kind} w={w} h={h} total={total} lit={lit} size={size} />
            <div className="frame-slot"><b /></div>
          </div>
          <i className="wall-lip" />
        </div>
      </div>
    </div>
  );
}
