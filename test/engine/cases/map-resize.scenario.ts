import type { Level } from '../../../src/types';
import { continueResize, resizeLevel } from '../../../src/utils/resize';
import { defineScenario, expect, type ScenarioDefinition } from '../harness';

/** Editor map-size fields: typing passes through shorter numbers ("1" on the way to "12"). */
function check(name: string, setup: ScenarioDefinition['setup'], verify: (level: Level) => void): ScenarioDefinition {
  return defineScenario({ name, width: 8, height: 8, setup, actions: [], verify: ({ level }) => verify(level) });
}

export const scenarios: ScenarioDefinition[] = [
  check('resize: typing 12 keeps what the passing 1 cut off',
    (board) => { board.object(2, 7, 'block', 1).tile(3, 6, { isWarm: true }); },
    (level) => {
      const one = continueResize(null, level, 1, 8);
      expect(one.result.width === 1 && one.result.tiles[0].length === 1, 'the passing value is applied');
      const twelve = continueResize(one, one.result, 12, 8);
      expect(twelve.base === level, 'the board from before the typing stays the base');
      expect(twelve.result.width === 12 && twelve.result.tiles[2].length === 12, 'the final size is applied');
      expect(twelve.result.objects[2][7]?.type === 'block', 'the block is still there');
      expect(twelve.result.tiles[3][6].isWarm, 'the warm cell is still there');
    }),
  check('resize: a board changed in between becomes the new base',
    (board) => { board.object(2, 7, 'block', 1); },
    (level) => {
      const one = continueResize(null, level, 4, 8);
      const edited = resizeLevel(one.result, 4, 8);
      const next = continueResize(one, edited, 8, 8);
      expect(next.base === edited, 'starts over from the edited board');
      expect(next.result.objects[2][7] === null, 'what was cut before that edit does not come back');
    }),
  check('resize: the source board is not touched',
    (board) => { board.object(0, 0, 'block', 1); },
    (level) => {
      const resized = resizeLevel(level, 3, 2);
      resized.tiles[0][0].isWarm = true;
      resized.objects[0][0]!.size = 2;
      expect(level.width === 8 && level.tiles.length === 8, 'size unchanged');
      expect(!level.tiles[0][0].isWarm && level.objects[0][0]?.size === 1, 'cells are copies');
    }),
];
