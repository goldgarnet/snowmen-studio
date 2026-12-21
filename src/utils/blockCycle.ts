import type { Level, SunDirection, TriangleCorner } from '../types';
import { buttonMass } from '../engine/helpers';
import { buttonColor } from './buttonGroups';

// Both orders turn clockwise.
const LASER_ORDER: SunDirection[] = ['up', 'right', 'down', 'left'];
const TRIANGLE_ORDER: TriangleCorner[] = ['tl', 'tr', 'br', 'bl'];
// Clicking only walks trees through 1..3. Taller trees come from the height input.
const TREE_CLICK_MAX = 3;

const nextIn = <T,>(order: T[], current: T): T => order[(order.indexOf(current) + 1) % order.length];

/**
 * Advance the direction / number of the block already placed at this cell, if it is the
 * kind that `tool` places. Mutates `level`; returns false (unchanged) when there is no
 * such block, so the caller places a new one instead. `color` is the selected AND/OR group:
 * a button of another group is not advanced, so the caller moves it to that group.
 */
export function cycleBlock(level: Level, row: number, col: number, tool: string, color?: number): boolean {
  const tile = level.tiles[row][col];
  const obj = level.objects[row][col];
  switch (tool) {
    case 'triangle':
      if (!tile.triangle) return false;
      tile.triangle = nextIn(TRIANGLE_ORDER, tile.triangle);
      return true;
    case 'laser':
      if (obj?.type !== 'laser') return false;
      obj.laserDirection = nextIn(LASER_ORDER, obj.laserDirection ?? 'right');
      return true;
    case 'tree': {
      if (obj?.type !== 'tree') return false;
      const height = obj.treeHeight ?? 1;
      obj.treeHeight = height < TREE_CLICK_MAX ? height + 1 : 1;
      return true;
    }
    case 'keyTile':
    case 'yellowButton':
    case 'redButton': {
      const placed = tool === 'keyTile' ? tile.isKeyTile
        : tool === 'yellowButton' ? tile.isYellowButton : tile.isRedButton;
      if (!placed) return false;
      const kind = tool === 'yellowButton' ? 'and' : tool === 'redButton' ? 'or' : null;
      if (kind && color !== undefined && buttonColor(tile, kind) !== color) return false;
      const mass = (buttonMass(tile) % 3) + 1;
      tile.buttonMass = mass > 1 ? mass : undefined;
      return true;
    }
  }
  return false;
}
