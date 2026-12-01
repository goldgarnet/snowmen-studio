import {
  defineScenario,
  expect,
  expectEmpty,
  expectObject,
  type ScenarioDefinition,
} from '../harness';
import { laserBeamCells } from '../../../src/engine/turn';

export const scenarios: ScenarioDefinition[] = [
  defineScenario({
    // Removed ground (void) does not stop a laser: the beam flies over the gap and melts
    // the snowball on the far side (2026-12-02 사용자 제보 — 레이저 바로 앞이 제거된 땅이면
    // 빔이 한 칸도 나가지 못해 레이저가 없는 것처럼 보였다).
    name: 'a laser beam flies over removed ground and hits what lies beyond it',
    width: 2,
    height: 4,
    setup: (board) => {
      board
        .snowball(0, 0, 1)
        .tile(1, 0, { isVoid: true })
        .tile(2, 0, { isVoid: true })
        .laser(3, 0, 'up')
        .player(3, 1, 1);
    },
    actions: ['wait'],
    verify: (result) => {
      const beam = laserBeamCells(result.initialLevel);
      expect(beam.some((cell) => cell.row === 0 && cell.col === 0), 'the beam must reach the cell beyond the void gap');
      expect(!beam.some((cell) => cell.col === 0 && (cell.row === 1 || cell.row === 2)), 'void cells are not beam cells');
      expectEmpty(result.level, 0, 0);
      expectObject(result.level, 3, 1, 'player', 1);
    },
  }),
  defineScenario({
    // A blocker beyond the gap still stops the beam as usual.
    name: 'a wall beyond removed ground still blocks the beam',
    width: 2,
    height: 4,
    setup: (board) => {
      board
        .snowball(0, 0, 1)
        .object(1, 0, 'wall', 100)
        .tile(2, 0, { isVoid: true })
        .laser(3, 0, 'up')
        .player(3, 1, 1);
    },
    actions: ['wait'],
    verify: (result) => {
      expectObject(result.level, 0, 0, 'snowball', 1);
    },
  }),
];
