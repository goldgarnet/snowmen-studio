import type { CSSProperties } from 'react';
import type { GameObject, Tile } from '../../../types';
import { buttonMass, objectMass } from '../../../engine/helpers';
import { buttonColor, buttonKind, wallColor, wallKind } from '../../../utils/buttonGroups';
import { flakePlace } from './assets';
import { ColorWallArt } from './ColorWall';
import { PlateArt } from './Plate';
import {
  CrackArt, FlakeArt, FlakeUnderBadge, GoalArt, HoleArt, PlateRing, SoulPlateArt, TriangleArt, TunnelArt, WallArt,
} from './CellArt';
import { cornerRadius, rowZ, sideNames, unpackSurroundings } from './terrain';

/**
 * Everything drawn inside one cell, from the ground up. The board, the palette icons and the
 * placement ghost all use it, so what the editor shows is what the board draws.
 */
export function CellContents({ tile, obj, size, row, col, around, goalActive, wallClosed, wallTotal = 0, wallLit = 0, soulArmed = false }: {
  tile: Tile;
  obj: GameObject | null;
  size: number;
  row: number;
  col: number;
  /** Packed neighbors (packSurroundings). */
  around: number;
  goalActive: boolean;
  wallClosed: boolean;
  /** The buttons of the group of the wall here, and how many of them are pressed. */
  wallTotal?: number;
  wallLit?: number;
  soulArmed?: boolean;
}) {
  if (tile.isVoid) return null;
  const { out, warmEdge, holeEdge, underWarm, arch } = unpackSurroundings(around);
  const isWall = obj?.type === 'wall';
  const warm = isWall ? underWarm : tile.isWarm;
  const covered = !!obj;
  const button = buttonKind(tile);
  const frame = wallKind(tile);
  const on = obj ? objectMass(obj) : 0;
  const board = size * 0.14;

  const need = buttonMass(tile);
  const inside = tile.isGoal || tile.isSoulSwap;
  const emblems = (
    <>
      {tile.isGoal && <GoalArt locked={!goalActive} />}
      {tile.isSoulSwap && <SoulPlateArt armed={soulArmed} />}
    </>
  );

  // What lies on the ground. A button that shares the cell with a goal or a soul plate has that in its middle instead of its
  // own sign: the border of the button and the thing itself both stay in sight.
  const plates = (
    <>
      {button && <PlateArt kind={button} color={buttonColor(tile, button)} need={need} on={on} size={size} plain={inside || !!tile.isKeyTile} />}
      {tile.isKeyTile && <PlateArt kind="goal" need={need} on={on} size={size} plain={inside} small={!!button} />}
      {button || tile.isKeyTile ? inside && <div className="in-plate">{emblems}</div> : emblems}
      {/* 눈꽃은 버튼 위 레이어 — 버튼 그림에 가려지지 않게 (2026-11-30) */}
      {tile.isFlake && !covered && <FlakeArt on={flakePlace(tile)} />}
    </>
  );

  return (
    <>
      {warm && (
        <div className={`warm-patch ${sideNames(isWall ? 0 : warmEdge, 'e-')}`}
          style={{ borderRadius: cornerRadius(out, board) }} />
      )}
      {/* 그늘은 땅에만 진다 — 버튼·목적지의 색이 달라 보이면 안 된다. */}
      {tile.isShade && !isWall && (
        <div className="shade-patch" style={{ borderRadius: cornerRadius(out, board) }} />
      )}
      {(tile.isRowArch || tile.isColumnArch) && <TunnelArt vertical={tile.isRowArch} row={row} arch={arch} />}
      {tile.isHole && <HoleArt edges={holeEdge} size={size} />}
      {tile.isCrack && <CrackArt warm={tile.isWarm} armed={!!tile.crackArmed} turn={(row * 7 + col * 3) % 4} />}
      {/* 벽의 안쪽 뒷면은 바닥에 놓인 것 밑에 깔린다. */}
      {frame && (
        <ColorWallArt kind={frame} closed={wallClosed} color={wallColor(tile, frame)} row={row} size={size} arch={arch}
          total={wallTotal} lit={wallLit} />
      )}
      {frame ? <div className={`frame-things rises ${wallClosed ? 'is-closed' : ''}`} style={{ '--z': rowZ(row, 1) } as CSSProperties}>{plates}</div> : plates}
      {isWall && <WallArt row={row} col={col} arch={arch} />}
      {tile.triangle && <TriangleArt corner={tile.triangle} row={row} arch={arch} />}
      {covered && !isWall && tile.isSoulSwap && !tile.isKeyTile && !button && <PlateRing color="#a57bf0" />}
      {/* 물체(상자·레이저·나무·벽 등) 밑에 깔린 눈꽃 — 칸 왼쪽 아래 작은 표식 (2026-11-30) */}
      {covered && tile.isFlake && size >= 14 && <FlakeUnderBadge row={row} />}
    </>
  );
}
