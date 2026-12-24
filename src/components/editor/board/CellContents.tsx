import type { GameObject, Tile } from '../../../types';
import { buttonMass, isPressedBy } from '../../../engine/helpers';
import { buttonColor, buttonKind, wallColor, wallKind } from '../../../utils/buttonGroups';
import { GROUP_PALETTES } from '../groupPalette';
import {
  ColorWallArt, CrackArt, FlakeArt, FlakeUnderBadge, GoalArt, HoleArt, MassBadge, PlateArt, PlateRing, SoulPlateArt, TriangleArt, TunnelArt, WallArt,
} from './CellArt';
import { B, L, R, T, cornerRadius, frameRoom, unpackSurroundings } from './terrain';

/**
 * Everything drawn inside one cell, from the ground up. The board, the palette icons and the
 * placement ghost all use it, so what the editor shows is what the board draws.
 */
export function CellContents({ tile, obj, size, row, col, around, goalActive, wallClosed, soulArmed = false }: {
  tile: Tile;
  obj: GameObject | null;
  size: number;
  row: number;
  col: number;
  /** Packed neighbors (packSurroundings). */
  around: number;
  goalActive: boolean;
  wallClosed: boolean;
  soulArmed?: boolean;
}) {
  if (tile.isVoid) return null;
  const { out, wall, warmEdge, holeEdge, underWarm, arch } = unpackSurroundings(around);
  const isWall = obj?.type === 'wall';
  const warm = isWall ? underWarm : tile.isWarm;
  const covered = !!obj;
  const button = buttonKind(tile);
  const palette = button && GROUP_PALETTES[buttonColor(tile, button)];
  const frame = wallKind(tile);
  const pressed = isPressedBy(tile, obj);
  const board = size * 0.14;
  const free = (15 & ~wall) | arch;

  // What lies on the ground. Inside a color wall it is drawn small enough for the opening.
  const plates = (
    <>
      {tile.isGoal && <GoalArt locked={!goalActive} />}
      {tile.isSoulSwap && <SoulPlateArt armed={soulArmed} />}
      {tile.isKeyTile && <PlateArt kind="goal" mass={covered || tile.isYellowButton ? null : buttonMass(tile)} pressed={pressed} size={size} />}
      {button && (
        <PlateArt kind={button} color={buttonColor(tile, button)} palette={palette} mass={covered ? null : buttonMass(tile)}
          pressed={pressed} size={size} />
      )}
      {/* 눈꽃은 버튼 위 레이어 — 버튼 그림에 가려지지 않게 (2026-11-30) */}
      {tile.isFlake && !covered && <FlakeArt onPlate={!!(tile.isKeyTile || button || tile.isSoulSwap || tile.isGoal)} />}
    </>
  );

  return (
    <>
      {warm && (
        <div className={`warm-patch ${sideClasses(isWall ? 0 : warmEdge)}`}
          style={{ borderRadius: cornerRadius(out, board) }} />
      )}
      {!isWall && (wall & T) !== 0 && <span className="contact-shadow" />}
      {/* 그늘은 땅에만 진다 — 버튼·목적지의 색이 달라 보이면 안 된다. */}
      {tile.isShade && !isWall && (
        <div className="shade-patch" style={{ borderRadius: cornerRadius(out, board) }} />
      )}
      {(tile.isRowArch || tile.isColumnArch) && <TunnelArt vertical={tile.isRowArch} row={row} arch={arch} />}
      {tile.isHole && <HoleArt edges={holeEdge} size={size} />}
      {tile.isCrack && <CrackArt warm={tile.isWarm} armed={!!tile.crackArmed} turn={(row * 7 + col * 3) % 4} />}
      {frame ? <div className={`in-frame ${wallClosed ? 'is-closed' : ''}`} style={frameRoom(arch)}>{plates}</div> : plates}
      {isWall && (
        <WallArt exposed={free} radius={cornerRadius(free, size * 0.16)} variant={row * 3 + col} row={row} arch={arch} />
      )}
      {frame && <ColorWallArt kind={frame} closed={wallClosed} palette={GROUP_PALETTES[wallColor(tile, frame)].wall} row={row} size={size} arch={arch} />}
      {tile.triangle && <TriangleArt corner={tile.triangle} row={row} arch={arch} />}
      {covered && !isWall && (tile.isKeyTile || button) && <PlateRing color={palette?.wall.fill ?? '#2fa562'} />}
      {covered && !isWall && tile.isSoulSwap && !tile.isKeyTile && !button && <PlateRing color="#a57bf0" />}
      {/* 버튼 위에 무언가 있으면 요구 질량을 모서리에 — 눌렸으면 칠한다 (2026-11-13). */}
      {covered && (tile.isKeyTile || button) && size >= 18 && (
        <MassBadge mass={buttonMass(tile)} kind={tile.isRedButton ? 'or' : tile.isKeyTile ? 'goal' : 'and'} palette={palette} pressed={pressed} row={row} />
      )}
      {/* 물체(상자·레이저·나무·벽 등) 밑에 깔린 눈꽃 — 칸 왼쪽 아래 작은 표식 (2026-11-30) */}
      {covered && tile.isFlake && size >= 14 && <FlakeUnderBadge row={row} />}
    </>
  );
}

function sideClasses(mask: number): string {
  return `${mask & T ? 'e-t ' : ''}${mask & R ? 'e-r ' : ''}${mask & B ? 'e-b ' : ''}${mask & L ? 'e-l' : ''}`;
}
