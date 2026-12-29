import type { GameObject, Tile } from '../../../types';
import { buttonMass, objectMass } from '../../../engine/helpers';
import { buttonColor, buttonKind, wallColor, wallKind } from '../../../utils/buttonGroups';
import { flakePlace } from './assets';
import { ColorWallArt } from './ColorWall';
import { PlateArt, PlateTag } from './Plate';
import { FULL, isCramped, middleOf, plateFace } from './plateShape';
import {
  CrackArt, FlakeArt, FlakeUnderBadge, GoalArt, HoleArt, PlateRing, SoulPlateArt, TriangleArt, TunnelArt, WallArt,
} from './CellArt';
import { cornerRadius, sideNames, unpackSurroundings } from './terrain';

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

  // What lies on the ground. A button that shares the cell with a goal, a soul plate or a button of the goal has that in its
  // middle instead of its own sign: the border of the button and the thing itself both stay in sight.
  const face = button || tile.isKeyTile ? plateFace(tile, arch) : null;
  const plates = face ? (
    <>
      {button && <PlateArt kind={button} color={buttonColor(tile, button)} face={face} need={need} on={on} size={size} plain={inside || !!tile.isKeyTile} />}
      {tile.isKeyTile && !button && <PlateArt kind="goal" face={face} need={need} on={on} size={size} plain={inside} />}
      {tile.isKeyTile && button && <div className="in-plate" style={middleOf(face, 0.68)}><PlateArt kind="goal" face={FULL} need={need} on={on} size={size} plain={inside} /></div>}
      {inside && <div className="in-plate" style={middleOf(face, tile.isKeyTile && button ? 0.38 : 0.6)}>{emblems}</div>}
      {/* 눈꽃은 버튼 위 레이어 — 버튼 그림에 가려지지 않게 (2026-11-30) */}
      {tile.isFlake && !covered && <div className="in-plate is-flake" style={middleOf(face, 0.68)}><FlakeArt on="button" /></div>}
    </>
  ) : (
    <>
      {emblems}
      {tile.isFlake && !covered && <FlakeArt on={flakePlace(tile)} />}
      {covered && !isWall && tile.isSoulSwap && <PlateRing color="#a57bf0" />}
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
      {frame && (
        <ColorWallArt kind={frame} closed={wallClosed} color={wallColor(tile, frame)} row={row} size={size} arch={arch}
          total={wallTotal} lit={wallLit} tunnel={tile.isRowArch || tile.isColumnArch} />
      )}
      {frame && !face ? <div className="frame-things">{plates}</div> : plates}
      {isWall && <WallArt row={row} col={col} arch={arch} />}
      {tile.triangle && <TriangleArt corner={tile.triangle} row={row} arch={arch} />}
      {/* 물체가 올라가 가운데 무늬가 가려진 버튼: 무슨 버튼인지 모서리에 (2026-12-29) */}
      {covered && !isWall && face && (button || isCramped(face)) && size >= 14 && (
        <PlateTag kind={button ?? 'goal'} color={button ? buttonColor(tile, button) : 0} face={face} row={row} framed={!!frame} need={need} on={on} />
      )}
      {/* 물체(상자·레이저·나무·벽 등) 밑에 깔린 눈꽃 — 칸 왼쪽 아래 작은 표식 (2026-11-30) */}
      {covered && tile.isFlake && size >= 14 && <FlakeUnderBadge row={row} framed={!!frame} />}
    </>
  );
}
