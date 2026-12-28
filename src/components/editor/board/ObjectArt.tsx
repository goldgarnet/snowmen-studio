import type { CSSProperties } from 'react';
import type { GameObject, TriangleCorner } from '../../../types';
import {
  ART, ASPECT, CRATE_WIDTH, EMPTY_TALL, PLAYER_TALL, SKIN_WIDE, ballWidth, bodyWidth, footLine, laserTall, laserWide, puddleLine, puddleSize, treeTall,
} from './assets';
import { SkinnedBody } from './SkinnedBody';

// 칸 위에 서 있는 물체 그림. 구조는 모두 같다:
//   .obj-seat              칸 안에서 서는 자리(--foot = 발밑 높이, 칸 비율)
//     .obj-shadow          발밑 그림자
//     .obj-lift            껑충 뛰는 높이(gridFx 가 움직인다)
//       .obj-body          찌그러짐·커지고 작아짐(gridFx 가 움직인다, 기준점은 발밑)
//         그림 · 크기 숫자

function Shadow({ width, size }: { width: number; size: number }) {
  return <span className="obj-shadow" style={{ width: width * size, height: Math.max(3, width * size * 0.3), marginLeft: (width * size) / -2 }} />;
}

// 녹는 중: 이번 턴이 끝날 때까지 햇볕에 있으면 크기가 줄어드는 몸. 발밑에 물이 고이고, 겉이 젖어 흘러내린다.
function Puddle({ size, foot }: { size: number; foot: number }) {
  const { width, height } = puddleSize(size);
  return (
    <img className="melt-puddle" src={ART.puddle} alt="" draggable={false}
      style={{ width: `${width * 100}%`, height: `${height * 100}%`, bottom: `${puddleLine(foot, height) * 100}%` }} />
  );
}

/** Wet snow running down a body. `mask` keeps the water inside the drawing. */
function Wet({ mask }: { mask?: string }) {
  return <span className="melt-wet" style={mask ? { maskImage: `url(${mask})` } : undefined} />;
}

function Drips() {
  return (
    <span className="melt-drips" aria-hidden="true">
      {['a', 'b', 'c', 'd'].map((name) => <img key={name} className={name} src={ART.drop} alt="" draggable={false} />)}
      <i className="a" /><i className="b" />
    </span>
  );
}

// 삼각 상자(예전 맵): 막힌 두 변은 나무, 빗면은 얼음 거울.
const CRATE_WEDGE: Record<TriangleCorner, { wood: string; mirror: string; planks: string }> = {
  tl: { wood: '3,3 37,3 3,37', mirror: 'M37 3L3 37', planks: 'M3 14H26M3 25H15' },
  tr: { wood: '37,3 3,3 37,37', mirror: 'M3 3L37 37', planks: 'M37 14H14M37 25H25' },
  bl: { wood: '3,37 3,3 37,37', mirror: 'M3 3L37 37', planks: 'M3 26H26M3 15H15' },
  br: { wood: '37,37 37,3 3,37', mirror: 'M37 3L3 37', planks: 'M37 26H14M37 15H25' },
};

export function ObjectArt({ seat = '', ...art }: ArtProps & {
  /** Extra classes for a body that makes room for something in its cell (Grid.css .obj-seat). */
  seat?: string;
}) {
  return (
    <div className={`obj-seat ${seat}`} style={{ '--foot': footLine(art.obj, art.framed) } as CSSProperties}>
      <Standing {...art} />
    </div>
  );
}

interface ArtProps {
  obj: GameObject;
  /** Cell side in px. */
  size: number;
  /** Mark the body that holds the soul. */
  ring?: boolean;
  /** This body loses a size at the end of the turn unless it leaves the sun. */
  melting?: boolean;
  /** It stands in the cell of a color wall. */
  framed?: boolean;
}

function Standing({ obj, size, ring = false, melting = obj.isMelting, framed }: ArtProps) {
  const px = (cells: number) => Math.round(cells * size * 10) / 10;
  const numbers = size >= 16;

  if (obj.skin && (obj.type === 'player' || obj.type === 'snowman')) {
    return (
      <>
        <Shadow width={bodyWidth(obj.size)} size={size} />
        {melting && <Puddle size={obj.size} foot={footLine(obj)} />}
        {ring && <span className="obj-ring" />}
        <div className="obj-lift"><div className="obj-body">
          <SkinnedBody skin={obj.skin} size={obj.size} isPlayer={obj.type === 'player'} px={px(SKIN_WIDE[obj.skin])} />
          {melting && <Drips />}
        </div></div>
      </>
    );
  }

  switch (obj.type) {
    case 'player':
    case 'snowman': {
      const body = bodyWidth(obj.size);
      const isPlayer = obj.type === 'player';
      const digit = Math.max(8, px(body * 0.34));
      /** On a small cell it does not fit on the belly of the player: it stands beside that, and the face stays free. */
      const beside = isPlayer && digit * 0.72 > px(body * 0.32);
      return (
        <>
          <Shadow width={body * 1.12} size={size} />
          {melting && <Puddle size={obj.size} foot={footLine(obj)} />}
          {ring && isPlayer && <span className="obj-ring" />}
          <div className="obj-lift"><div className="obj-body">
            <img className="obj-img" src={isPlayer ? ART.player : ART.empty} alt="" draggable={false}
              style={{ width: px(body * (isPlayer ? 1.022 : 1.003)), height: px(body * (isPlayer ? PLAYER_TALL : EMPTY_TALL)) }} />
            {melting && <Wet mask={isPlayer ? ART.player : ART.empty} />}
            {numbers && (
              <span className={`obj-num ${beside ? 'is-beside' : ''}`} style={{ fontSize: digit, bottom: px(body * (beside ? 0.14 : isPlayer ? 0.015 : 0.05)) }}>
                {obj.size}
              </span>
            )}
            {melting && <Drips />}
          </div></div>
        </>
      );
    }
    case 'snowball': {
      const d = ballWidth(obj.size);
      return (
        <>
          <Shadow width={d * 1.05} size={size} />
          {melting && <Puddle size={obj.size} foot={footLine(obj)} />}
          <div className="obj-lift"><div className="obj-body">
            <div className="ball" style={{ width: px(d), height: px(d) }}>
              <span className="ball-skin" />
              {melting && <Wet />}
              <span className="ball-shade" />
            </div>
            {melting && <Drips />}
          </div></div>
        </>
      );
    }
    case 'block': {
      if (obj.triangleCorner) {
        const w = CRATE_WEDGE[obj.triangleCorner] ?? CRATE_WEDGE.tl;
        return (
          <div className="obj-lift is-flat"><div className="obj-body">
            <svg className="obj-img" width={size} height={size} viewBox="0 0 40 40">
              <polygon points={w.wood} fill="#c98a4b" stroke="#22385c" strokeWidth="1.8" strokeLinejoin="round" />
              <path d={w.planks} stroke="#8a5527" strokeWidth="1.4" />
              <path d={w.mirror} stroke="#22385c" strokeWidth="5" strokeLinecap="round" />
              <path d={w.mirror} stroke="#cfeeff" strokeWidth="2.8" strokeLinecap="round" />
            </svg>
          </div></div>
        );
      }
      return (
        <>
          <Shadow width={0.7} size={size} />
          <div className="obj-lift"><div className="obj-body">
            <img className="obj-img" src={ART.crate} alt="" draggable={false} style={{ width: px(CRATE_WIDTH), height: px(CRATE_WIDTH / ASPECT.crate) }} />
          </div></div>
        </>
      );
    }
    case 'tree': {
      const height = obj.treeHeight ?? 1;
      const tall = treeTall(height, framed);
      return (
        <>
          <Shadow width={framed ? 0.52 : 0.68} size={size} />
          <div className="obj-lift"><div className="obj-body">
            <img className="obj-img" src={ART.tree} alt="" draggable={false} style={{ width: px(tall * ASPECT.tree), height: px(tall) }} />
            {numbers && (
              <span className="tree-num" style={{ fontSize: Math.max(8, px(framed ? 0.17 : 0.2)) }} title="나무 높이 (그림자 길이)">
                {Number.isInteger(height) ? height : height.toFixed(1)}
              </span>
            )}
          </div></div>
        </>
      );
    }
    case 'laser': {
      const dir = obj.laserDirection ?? 'right';
      const side = dir === 'left' || dir === 'right';
      const style: CSSProperties = { width: px(laserWide(dir)), height: px(laserTall(dir)) };
      if (dir === 'left') style.transform = 'scaleX(-1)';
      return (
        <>
          <Shadow width={0.7} size={size} />
          <div className="obj-lift"><div className="obj-body">
            <img className="obj-img" src={side ? ART.laser : dir === 'up' ? ART.laserUp : ART.laserDown} alt="" draggable={false} style={style} />
          </div></div>
        </>
      );
    }
    default:
      return null;
  }
}
