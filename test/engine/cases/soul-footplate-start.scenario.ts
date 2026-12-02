import {
  defineScenario,
  expectObject,
  expectStatus,
  type ScenarioDefinition,
} from '../harness';
import { applyTurnZero } from '../../../src/engine/turn';

export const scenarios: ScenarioDefinition[] = [
  defineScenario({
    // Starting on a soul footplate counts as already standing on it: turn 0 arms the plate,
    // so the very first wait moves the soul (2026-12-02 사용자 제보 — 전에는 첫 대기는 무장만
    // 하고 두 번째 대기에 옮겨 갔다).
    name: 'a player that starts on a soul footplate swaps on the first wait',
    width: 4,
    height: 1,
    setup: (board) => {
      board
        .player(0, 0, 2)
        .tile(0, 0, { isSoulSwap: true })
        .snowman(0, 3, 2);
      applyTurnZero(board.level);
    },
    actions: ['wait'],
    verify: (result) => {
      expectStatus(result, 'playing');
      expectObject(result.level, 0, 0, 'snowman', 2);
      expectObject(result.level, 0, 3, 'player', 2);
    },
  }),
  defineScenario({
    // Stepping off the starting plate on the first turn disarms it as usual.
    name: 'leaving the starting soul footplate on the first turn does not swap',
    width: 4,
    height: 1,
    setup: (board) => {
      board
        .player(0, 0, 2)
        .tile(0, 0, { isSoulSwap: true })
        .snowman(0, 3, 2);
      applyTurnZero(board.level);
    },
    actions: ['right'],
    verify: (result) => {
      expectObject(result.level, 0, 1, 'player', 2);
      expectObject(result.level, 0, 3, 'snowman', 2);
    },
  }),
];
