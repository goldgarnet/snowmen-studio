import type { GameObject, Level, SunDirection, Tile, TriangleCorner } from '../types';
import { buttonMass } from '../engine/helpers';
import {
  GROUP_COLOR_NAMES, buttonColor, buttonKind, storedColor, wallColor, wallKind, type GroupKind,
} from './buttonGroups';
import { createDefaultTile } from './level';
import { brushRefusal } from './tileRules';

// What the map editor's tools do to one cell. Pure functions over a Level, so a click, the
// ghost under the mouse, the eyedropper and the status line all follow the same rules.

export type EditorTool =
  | 'select'
  | 'warm'
  | 'cool'
  | 'removeGround'
  | 'restoreGround'
  | 'flake'
  | 'goal'
  | 'rowTunnel'
  | 'columnTunnel'
  | 'soulSwap'
  | 'keyTile'
  | 'yellowButton'
  | 'yellowWall'
  | 'redButton'
  | 'redWall'
  | 'hole'
  | 'crackWarm'
  | 'crackCool'
  | 'edgeArch1'
  | 'edgeArch2'
  | 'player'
  | 'snowballLarge'
  | 'snowballSmall'
  | 'snowman1'
  | 'snowman2'
  | 'snowman3'
  | 'wall'
  | 'block'
  | 'tree'
  | 'laser'
  | 'triangle'
  | 'eraser';

/** The settings a tool paints with. */
export interface PaintOptions {
  treeHeight: number;
  laserDirection: SunDirection;
  /** Required mass of the next button. */
  mass: number;
  corner: TriangleCorner;
  /** The group color of the AND and of the OR tools. */
  color: Record<GroupKind, number>;
  /** What the whole map was last filled with; the eraser turns other ground back into it. */
  baseGround: 'warm' | 'cool' | null;
}

export interface PaintResult {
  /** False when the board is still the same: the caller records no undo step. */
  changed: boolean;
  /** Why the tool may not touch this cell. */
  refused: string | null;
}

export const VOID_CELL_MSG = '땅이 없는 칸입니다. ‘땅 복원’을 먼저 쓰세요';

// Object tools place an object in the cell; they clear any hole there first (an object
// can't sit on a hole), matching the "no objects on holes" rule.
const OBJECT_TOOLS: ReadonlySet<EditorTool> = new Set<EditorTool>([
  'player', 'snowballLarge', 'snowballSmall', 'snowman1', 'snowman2', 'snowman3', 'wall', 'block', 'tree', 'laser',
]);

/** Apply `tool` to one cell. Mutates `level`. */
export function paintCell(level: Level, row: number, col: number, tool: EditorTool, options: PaintOptions): PaintResult {
  const tile = level.tiles[row][col];

  // Removed ground is deliberately inert. Restore it before painting terrain or placing an
  // object, so invisible authored data cannot hide inside the board mask.
  if (tile.isVoid && tool !== 'removeGround' && tool !== 'restoreGround') {
    return { changed: false, refused: tool === 'eraser' ? null : VOID_CELL_MSG };
  }

  // Same-cell rules (tileRules.ts): a brush that would make a forbidden pair — a button
  // with a crack or hole, a triangle with a yellow/red button or wall, red with red or
  // with another button/wall color — leaves the cell as it is and says why.
  const refused = brushRefusal(tile, tool);
  if (refused) return { changed: false, refused };

  // `false`, 0 and a missing field mean the same thing in a tile.
  const snapshot = () => JSON.stringify([level.tiles[row][col], level.objects[row][col]], (_key, value) => value || undefined);
  const before = snapshot();
  let elsewhere = false;
  const place = (object: Pick<GameObject, 'type' | 'size'> & Partial<GameObject>) => {
    level.objects[row][col] = { isMelting: false, createdAt: 0, ...object };
  };

  if (OBJECT_TOOLS.has(tool)) tile.isHole = false;

  switch (tool) {
    case 'removeGround':
      level.tiles[row][col] = { ...createDefaultTile(), isVoid: true };
      level.objects[row][col] = null;
      // Edge arches belong to their lower/right cell. Clear every edge touching
      // the removed cell so restoring ground cannot reveal a dangling arch.
      if (row + 1 < level.height && level.tiles[row + 1][col].edgeArchTop) {
        level.tiles[row + 1][col].edgeArchTop = 0;
        elsewhere = true;
      }
      if (col + 1 < level.width && level.tiles[row][col + 1].edgeArchLeft) {
        level.tiles[row][col + 1].edgeArchLeft = 0;
        elsewhere = true;
      }
      break;
    case 'restoreGround':
      level.tiles[row][col] = createDefaultTile();
      level.objects[row][col] = null;
      break;
    case 'warm':
      tile.isWarm = true;
      tile.isFlake = false;
      break;
    case 'cool':
      tile.isWarm = false;
      break;
    case 'flake':
      tile.isFlake = true;
      tile.isWarm = false;
      break;
    case 'goal':
      level.tiles.forEach((line, r) => line.forEach((other, c) => {
        if (other.isGoal && (r !== row || c !== col)) { other.isGoal = false; elsewhere = true; }
      }));
      tile.isGoal = true;
      break;
    case 'rowTunnel':
      tile.isRowArch = true;
      tile.isColumnArch = false;
      tile.isShade = true;
      tile.isWarm = false;
      break;
    case 'columnTunnel':
      tile.isColumnArch = true;
      tile.isRowArch = false;
      tile.isShade = true;
      tile.isWarm = false;
      break;
    case 'soulSwap':
      tile.isSoulSwap = true;
      break;
    case 'keyTile':
      tile.isKeyTile = true;
      tile.buttonMass = storedMass(options.mass);
      break;
    // A triangle wall and a yellow/red button or wall never share a cell (brushRefusal
    // above; the map code stores triangle and yellow in the same slot, B-12).
    case 'yellowButton':
      paintGroupButton(tile, 'and', options);
      break;
    case 'yellowWall':
      tile.isYellowWall = true;
      tile.wallColor = storedColor(options.color.and, 'and');
      break;
    case 'redButton':
      paintGroupButton(tile, 'or', options);
      break;
    case 'redWall':
      tile.isRedWall = true;
      tile.wallColor = storedColor(options.color.or, 'or');
      break;
    case 'hole':
      // A hole can't hold an object or a crack.
      tile.isHole = true;
      tile.isCrack = false;
      tile.crackArmed = false;
      level.objects[row][col] = null;
      break;
    case 'crackWarm':
      tile.isCrack = true;
      tile.isWarm = true;
      tile.isFlake = false;
      tile.isHole = false;
      break;
    case 'crackCool':
      tile.isCrack = true;
      tile.isWarm = false;
      tile.isHole = false;
      break;
    case 'player':
      level.objects.forEach((line, r) => line.forEach((object, c) => {
        if (object?.type === 'player' && (r !== row || c !== col)) { level.objects[r][c] = null; elsewhere = true; }
      }));
      place({ type: 'player', size: 2 });
      break;
    case 'snowballLarge':
      place({ type: 'snowball', size: 2 });
      break;
    case 'snowballSmall':
      place({ type: 'snowball', size: 1 });
      break;
    case 'snowman1':
      place({ type: 'snowman', size: 1 });
      break;
    case 'snowman2':
      place({ type: 'snowman', size: 2 });
      break;
    case 'snowman3':
      place({ type: 'snowman', size: 3 });
      break;
    case 'wall':
      place({ type: 'wall', size: 100 });
      break;
    case 'block':
      place({ type: 'block', size: 1 });
      break;
    case 'tree':
      place({ type: 'tree', size: 100, treeHeight: options.treeHeight });
      break;
    case 'laser':
      place({ type: 'laser', size: 1, laserDirection: options.laserDirection });
      break;
    case 'triangle':
      tile.triangle = options.corner;
      break;
    case 'eraser':
      eraseTop(level, row, col, options.baseGround);
      break;
    case 'select':
    case 'edgeArch1': // Edge arches go on the lines between cells, not into them.
    case 'edgeArch2':
      break;
  }
  return { changed: elsewhere || snapshot() !== before, refused: null };
}

const storedMass = (mass: number): number | undefined => (mass > 1 ? mass : undefined);

function paintGroupButton(tile: Tile, kind: GroupKind, options: PaintOptions): void {
  const flag = kind === 'and' ? 'isYellowButton' : 'isRedButton';
  const color = options.color[kind];
  // Moving a placed button to another group keeps its required mass.
  const moved = !!tile[flag] && buttonColor(tile, kind) !== color;
  tile[flag] = true;
  tile.buttonColor = storedColor(color, kind);
  if (!moved) tile.buttonMass = storedMass(options.mass);
}

// ───────── what a cell holds ─────────

type LayerKind =
  | 'object' | 'triangle' | 'crack' | 'hole' | 'orWall' | 'andWall' | 'orButton' | 'andButton' | 'greenButton'
  | 'soulPlate' | 'tunnel' | 'flake' | 'goal' | 'shade';

/** The things in a cell from the top down: the order they are seen in, and erased in. */
function layersOf(tile: Tile, object: GameObject | null): LayerKind[] {
  const layers: LayerKind[] = [];
  if (object) layers.push('object');
  if (tile.triangle) layers.push('triangle');
  if (tile.isCrack) layers.push('crack');
  if (tile.isHole) layers.push('hole');
  if (tile.isRedWall) layers.push('orWall');
  if (tile.isYellowWall) layers.push('andWall');
  if (tile.isRedButton) layers.push('orButton');
  if (tile.isYellowButton) layers.push('andButton');
  if (tile.isKeyTile) layers.push('greenButton');
  if (tile.isSoulSwap) layers.push('soulPlate');
  if (tile.isRowArch || tile.isColumnArch) layers.push('tunnel');
  if (tile.isFlake) layers.push('flake');
  if (tile.isGoal) layers.push('goal');
  if (tile.isShade) layers.push('shade');
  return layers;
}

/**
 * Remove exactly one visible layer. This keeps stacked elements inspectable, and the ground
 * itself goes back to the map's base only after everything on it is gone.
 * (Edge arches are erased by clicking their edge.)
 */
function eraseTop(level: Level, row: number, col: number, baseGround: PaintOptions['baseGround']): void {
  const tile = level.tiles[row][col];
  switch (layersOf(tile, level.objects[row][col])[0]) {
    case 'object':
      level.objects[row][col] = null;
      break;
    case 'triangle':
      tile.triangle = undefined;
      break;
    case 'crack':
      tile.isCrack = false;
      tile.crackArmed = false;
      break;
    case 'hole':
      tile.isHole = false;
      break;
    case 'orWall':
      tile.isRedWall = false;
      if (!tile.isYellowWall) delete tile.wallColor;
      break;
    case 'andWall':
      tile.isYellowWall = false;
      delete tile.wallColor;
      break;
    // The buttons of one cell share its required mass: drop it with the last button.
    case 'orButton':
      tile.isRedButton = false;
      if (!tile.isYellowButton) delete tile.buttonColor;
      if (!tile.isKeyTile && !tile.isYellowButton) delete tile.buttonMass;
      break;
    case 'andButton':
      tile.isYellowButton = false;
      delete tile.buttonColor;
      if (!tile.isKeyTile && !tile.isRedButton) delete tile.buttonMass;
      break;
    case 'greenButton':
      tile.isKeyTile = false;
      delete tile.buttonMass;
      break;
    case 'soulPlate':
      tile.isSoulSwap = false;
      break;
    case 'tunnel':
      tile.isRowArch = false;
      tile.isColumnArch = false;
      tile.isShade = false;
      break;
    case 'flake':
      tile.isFlake = false;
      break;
    case 'goal':
      tile.isGoal = false;
      break;
    case 'shade':
      tile.isShade = false;
      break;
    case undefined:
      // Ground of the other temperature is erasable paint, not removable ground.
      if (baseGround) tile.isWarm = baseGround === 'warm';
      break;
  }
}

export interface PickedTool {
  tool: EditorTool;
  /** The settings that paint the same thing again. */
  options: Partial<Omit<PaintOptions, 'color' | 'baseGround'>> & { color?: number };
}

/** Eyedropper: the tool (and its settings) that paints what lies on top of this cell. */
export function pickTool(tile: Tile, object: GameObject | null): PickedTool {
  if (tile.isVoid) return { tool: 'removeGround', options: {} };
  switch (layersOf(tile, object)[0]) {
    case 'object':
      return pickObject(object!);
    case 'triangle':
      return { tool: 'triangle', options: { corner: tile.triangle } };
    case 'crack':
      return { tool: tile.isWarm ? 'crackWarm' : 'crackCool', options: {} };
    case 'hole':
      return { tool: 'hole', options: {} };
    case 'orWall':
      return { tool: 'redWall', options: { color: wallColor(tile, 'or') } };
    case 'andWall':
      return { tool: 'yellowWall', options: { color: wallColor(tile, 'and') } };
    case 'orButton':
      return { tool: 'redButton', options: { color: buttonColor(tile, 'or'), mass: buttonMass(tile) } };
    case 'andButton':
      return { tool: 'yellowButton', options: { color: buttonColor(tile, 'and'), mass: buttonMass(tile) } };
    case 'greenButton':
      return { tool: 'keyTile', options: { mass: buttonMass(tile) } };
    case 'soulPlate':
      return { tool: 'soulSwap', options: {} };
    case 'tunnel':
      return { tool: tile.isColumnArch ? 'columnTunnel' : 'rowTunnel', options: {} };
    case 'flake':
      return { tool: 'flake', options: {} };
    case 'goal':
      return { tool: 'goal', options: {} };
    default:
      return { tool: tile.isWarm ? 'warm' : 'cool', options: {} };
  }
}

function pickObject(object: GameObject): PickedTool {
  switch (object.type) {
    case 'player':
      return { tool: 'player', options: {} };
    case 'snowball':
      return { tool: object.size >= 2 ? 'snowballLarge' : 'snowballSmall', options: {} };
    case 'snowman':
      return { tool: object.size >= 3 ? 'snowman3' : object.size === 2 ? 'snowman2' : 'snowman1', options: {} };
    case 'wall':
      return { tool: 'wall', options: {} };
    case 'block':
      return { tool: 'block', options: {} };
    case 'tree':
      return { tool: 'tree', options: { treeHeight: object.treeHeight ?? 1 } };
    case 'laser':
      return { tool: 'laser', options: { laserDirection: object.laserDirection ?? 'right' } };
  }
}

const ARROW: Record<SunDirection, string> = { left: '←', right: '→', up: '↑', down: '↓' };
const CORNER: Record<TriangleCorner, string> = { tl: '◤', tr: '◥', bl: '◣', br: '◢' };

/** The names of what is in a cell, from the top down to the ground. */
export function describeCell(tile: Tile, object: GameObject | null): string[] {
  if (tile.isVoid) return ['땅 없음'];
  const button = buttonKind(tile);
  const wall = wallKind(tile);
  const group = (kind: GroupKind | null, color: number) => `${GROUP_COLOR_NAMES[color]} ${kind === 'or' ? 'OR' : 'AND'}`;
  const names = layersOf(tile, object).map((layer) => {
    switch (layer) {
      case 'object': return describeObject(object!);
      case 'triangle': return `삼각 벽 ${CORNER[tile.triangle!]}`;
      case 'crack': return tile.isWarm ? '따뜻한 균열' : '균열';
      case 'hole': return '구멍';
      case 'orWall':
      case 'andWall': return `${group(wall, wallColor(tile, wall!))} 벽`;
      case 'orButton':
      case 'andButton': return `${group(button, buttonColor(tile, button!))} 버튼(질량 ${buttonMass(tile)})`;
      case 'greenButton': return `목적지 버튼(질량 ${buttonMass(tile)})`;
      case 'soulPlate': return '영혼 발판';
      case 'tunnel': return tile.isColumnArch ? '가로 터널' : '세로 터널';
      case 'flake': return '눈꽃';
      case 'goal': return '목적지';
      // A tunnel is shaded by itself; only shade on open ground is worth a name.
      case 'shade': return tile.isRowArch || tile.isColumnArch ? '' : '그늘';
    }
  }).filter(Boolean);
  if (!tile.isHole && !tile.isCrack) names.push(tile.isWarm ? '따뜻한 땅' : '눈 바닥');
  return names;
}

function describeObject(object: GameObject): string {
  switch (object.type) {
    case 'player': return `플레이어(크기 ${object.size})`;
    case 'snowball': return `눈덩이(크기 ${object.size})`;
    case 'snowman': return `눈사람(크기 ${object.size})`;
    case 'wall': return '벽';
    case 'block': return '블록';
    case 'tree': return `나무(높이 ${object.treeHeight ?? 1})`;
    case 'laser': return `레이저 ${ARROW[object.laserDirection ?? 'right']}`;
  }
}

/** Whether the map has the two things every map needs. */
export function missingEssentials(level: Level): { player: boolean; goal: boolean } {
  return {
    player: !level.objects.some((line) => line.some((object) => object?.type === 'player')),
    goal: !level.tiles.some((line) => line.some((tile) => tile.isGoal)),
  };
}
