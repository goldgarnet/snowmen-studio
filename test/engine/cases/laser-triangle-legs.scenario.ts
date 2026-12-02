import {
  defineScenario,
  expect,
  expectEmpty,
  expectObject,
  type ScenarioDefinition,
} from '../harness';
import { laserBeamCells } from '../../../src/engine/turn';

// A triangle wall stops a laser beam on its two solid legs exactly as a wall would
// (2026-12-02 사용자 결정). A leg met head-on stops the beam BEFORE the triangle cell; a
// beam coming in through an open edge reaches the cell — melting what stands in it — and
// stops at the opposite leg. Corners: tl = legs up+left, tr = up+right, bl = down+left,
// br = down+right.
const has = (cells: { row: number; col: number }[], row: number, col: number) =>
  cells.some((cell) => cell.row === row && cell.col === col);

export const scenarios: ScenarioDefinition[] = [
  defineScenario({
    // The reported board: a beam going up meets the bottom leg of a ◣ (bl) triangle.
    name: 'a beam that meets a triangle leg stops before the triangle cell',
    width: 2,
    height: 4,
    setup: (board) => {
      board
        .snowball(0, 0, 1)
        .tile(1, 0, { triangle: 'bl' })
        .snowball(1, 0, 1)
        .laser(3, 0, 'up')
        .player(3, 1, 1);
    },
    actions: ['wait'],
    verify: (result) => {
      const beam = laserBeamCells(result.initialLevel);
      expect(has(beam, 2, 0), 'the beam must reach the cell in front of the triangle');
      expect(!has(beam, 1, 0), 'the triangle cell is behind the leg, so it is not hit');
      expectObject(result.level, 1, 0, 'snowball', 1);
      expectObject(result.level, 0, 0, 'snowball', 1);
    },
  }),
  defineScenario({
    // Going up into a ◤ (tl) triangle: its bottom edge is open, its top edge is a leg.
    name: 'a beam entering through an open edge hits the triangle cell and stops at the far leg',
    width: 2,
    height: 4,
    setup: (board) => {
      board
        .snowball(0, 0, 1)
        .tile(1, 0, { triangle: 'tl' })
        .snowball(1, 0, 1)
        .laser(3, 0, 'up')
        .player(3, 1, 1);
    },
    actions: ['wait'],
    verify: (result) => {
      const beam = laserBeamCells(result.initialLevel);
      expect(has(beam, 1, 0), 'the triangle cell is reached through its open edge');
      expect(!has(beam, 0, 0), 'the far leg stops the beam');
      expectEmpty(result.level, 1, 0);
      expectObject(result.level, 0, 0, 'snowball', 1);
    },
  }),
  defineScenario({
    // A laser standing in a ◥ (tr) cell cannot fire across its own right leg ...
    name: 'a laser inside a triangle cell cannot fire across its own leg',
    width: 3,
    height: 2,
    setup: (board) => {
      board
        .tile(0, 0, { triangle: 'tr' })
        .laser(0, 0, 'right')
        .snowball(0, 2, 1)
        .player(1, 2, 1);
    },
    actions: ['wait'],
    verify: (result) => {
      expect(laserBeamCells(result.initialLevel).length === 0, 'no beam leaves through the leg');
      expectObject(result.level, 0, 2, 'snowball', 1);
    },
  }),
  defineScenario({
    // ... but fires out through an open edge (◥ is open on the left and bottom).
    name: 'a laser inside a triangle cell fires through an open edge',
    width: 3,
    height: 2,
    setup: (board) => {
      board
        .tile(0, 2, { triangle: 'tr' })
        .laser(0, 2, 'left')
        .snowball(0, 0, 1)
        .player(1, 0, 1);
    },
    actions: ['wait'],
    verify: (result) => {
      expectEmpty(result.level, 0, 0);
    },
  }),
  defineScenario({
    // The leg belongs to the triangle cell only: a beam running alongside a triangle in
    // the next column is not affected.
    name: 'a beam beside a triangle cell is not blocked',
    width: 2,
    height: 3,
    setup: (board) => {
      board
        .snowball(0, 1, 1)
        .tile(1, 0, { triangle: 'br' })
        .laser(2, 1, 'up')
        .player(2, 0, 1);
    },
    actions: ['wait'],
    verify: (result) => {
      expectEmpty(result.level, 0, 1);
    },
  }),
];
