import type { Level } from '../../../src/types';
import { isClosedPartition } from '../../../src/engine/helpers';
import { laserBeamCells } from '../../../src/engine/turn';
import { cycleBlock } from '../../../src/utils/blockCycle';
import {
  buttonColor, countGroup, freeColor, listGroups, swapGroupColors, wallColor,
} from '../../../src/utils/buttonGroups';
import { createLevel } from '../../../src/utils/level';
import { decodeLevelCode, encodeLevelCode } from '../../../src/utils/levelCode';
import { cellConflicts } from '../../../src/utils/tileRules';
import { defineScenario, expect, type ScenarioDefinition } from '../harness';

/**
 * Button groups (2026-12-21 user request): each AND / OR color is its own group. Tiles
 * without a color are the first groups (yellow AND, red OR), so older maps do not change.
 */
const closed = (level: Level, row: number, col: number) => isClosedPartition(level, { row, col });

/** A check that needs no turn: runs on the board that `setup` leaves. */
function check(name: string, width: number, height: number,
  setup: ScenarioDefinition['setup'], verify: (level: Level) => void): ScenarioDefinition {
  return defineScenario({ name, width, height, setup, actions: [], verify: ({ level }) => verify(level) });
}

export const scenarios: ScenarioDefinition[] = [
  defineScenario({
    name: 'groups: AND colors open independently, each needing all of its own buttons',
    width: 5, height: 3,
    setup: (board) => {
      board.player(0, 0, 1)
        .tile(0, 1, { isYellowButton: true })
        .tile(1, 0, { isYellowButton: true, buttonColor: 2 }).object(1, 0, 'block', 1)
        .tile(1, 1, { isYellowButton: true, buttonColor: 2 })
        .tile(2, 2, { isYellowWall: true })
        .tile(2, 3, { isYellowWall: true, wallColor: 2 });
    },
    actions: ['right', 'down'],
    verify: ({ initialLevel, turns }) => {
      expect(closed(initialLevel, 2, 2) && closed(initialLevel, 2, 3), 'both groups start closed');
      expect(!closed(turns[0].level, 2, 2), 'the only yellow button is pressed → yellow opens');
      expect(closed(turns[0].level, 2, 3), 'one of two navy buttons is not enough');
      expect(closed(turns[1].level, 2, 2), 'leaving the yellow button closes yellow');
      expect(!closed(turns[1].level, 2, 3), 'both navy buttons pressed → navy opens');
    },
  }),
  check('groups: OR colors open independently, one button each', 5, 2, (board) => {
    board.player(0, 0, 1)
      .tile(0, 1, { isRedButton: true, buttonColor: 3 }).object(0, 1, 'block', 1)
      .tile(0, 2, { isRedButton: true, buttonColor: 3 })
      .tile(0, 3, { isRedButton: true })
      .tile(1, 0, { isRedWall: true, wallColor: 3 })
      .tile(1, 1, { isRedWall: true });
  }, (level) => {
    expect(!closed(level, 1, 0), 'one pressed orange button opens orange');
    expect(closed(level, 1, 1), 'red stays closed');
  }),
  check('groups: AND and OR of the same color never mix', 4, 1, (board) => {
    board.player(0, 0, 1)
      .tile(0, 1, { isRedButton: true, buttonColor: 4 }).object(0, 1, 'block', 1)
      .tile(0, 2, { isYellowWall: true, wallColor: 4 });
  }, (level) => expect(closed(level, 0, 2), 'an OR button does not open an AND wall')),
  check('groups: a laser passes an open group and stops at a closed one', 6, 2, (board) => {
    board.player(1, 0, 1)
      .object(0, 0, 'laser', 1, { laserDirection: 'right' })
      .tile(1, 1, { isRedButton: true, buttonColor: 5 }).object(1, 1, 'block', 1)
      .tile(0, 2, { isRedWall: true, wallColor: 5 })
      .tile(0, 4, { isRedWall: true, wallColor: 6 });
  }, (level) => {
    expect(laserBeamCells(level).map(({ col }) => col).join() === '1,2,3', 'the beam ends before the closed purple wall');
  }),
  check('groups: a map code keeps every color, for a button inside a wall too', 6, 2, (board) => {
    board.player(1, 0, 2)
      .tile(0, 0, { isYellowButton: true, buttonColor: 7, buttonMass: 3 })
      .tile(0, 1, { isYellowWall: true, wallColor: 1 })
      .tile(0, 2, { isRedButton: true, buttonColor: 0, buttonMass: 2, isYellowWall: true, wallColor: 2 })
      .tile(0, 3, { isYellowButton: true, buttonColor: 3, isRedWall: true, wallColor: 4 })
      .tile(0, 4, { isYellowButton: true, isYellowWall: true, wallColor: 5 })
      .tile(0, 5, { isRedWall: true });
  }, (level) => {
    const code = encodeLevelCode(level);
    const back = decodeLevelCode(code)!;
    level.tiles[0].forEach((tile, col) => {
      const read = back.tiles[0][col];
      for (const key of ['buttonColor', 'wallColor', 'buttonMass', 'isYellowButton', 'isYellowWall', 'isRedButton', 'isRedWall'] as const) {
        expect((tile[key] || undefined) === (read[key] || undefined), `column ${col} keeps ${key}`);
      }
    });
    expect(encodeLevelCode(back) === code, 're-encoding gives the same code');
  }),
  check('groups: the first colors add nothing to a map code', 3, 1, (board) => {
    board.player(0, 0, 2).tile(0, 1, { isYellowButton: true }).tile(0, 2, { isRedWall: true });
  }, (level) => {
    const plain = encodeLevelCode(level);
    level.tiles[0][1].buttonColor = 0;
    level.tiles[0][2].wallColor = 1;
    expect(encodeLevelCode(level) === plain, 'explicit yellow / red encodes like no color');
  }),
  check('groups: recoloring trades colors with the group that has it', 4, 1, (board) => {
    board.tile(0, 0, { isYellowButton: true }).tile(0, 1, { isYellowWall: true })
      .tile(0, 2, { isRedButton: true }).tile(0, 3, { isRedWall: true });
  }, (level) => {
    expect(swapGroupColors(level, 0, 1), 'tiles changed');
    const [a, b, c, d] = level.tiles[0];
    expect(buttonColor(a, 'and') === 1 && wallColor(b, 'and') === 1, 'AND is now red');
    expect(buttonColor(c, 'or') === 0 && wallColor(d, 'or') === 0, 'OR is now yellow');
    swapGroupColors(level, 0, 1);
    expect(a.buttonColor === undefined && d.wallColor === undefined, 'trading back leaves no color stored');
  }),
  check('groups: the editor list always has one group per rule and hands out unused colors', 3, 1, (board) => {
    board.tile(0, 0, { isYellowButton: true, buttonColor: 1 });
  }, (level) => {
    const none = { and: [], or: [] };
    const groups = listGroups(level, none);
    expect(groups.and.join() === '1' && groups.or.join() === '0', 'OR takes a free color when AND already uses red');
    expect(freeColor([...groups.and, ...groups.or]) === 2, 'the next new group is the first unused color');
    expect(freeColor([0, 1, 2, 3, 4, 5, 6, 7]) === null, 'no color is left after eight groups');
    expect(listGroups(level, { and: [], or: [1, 5] }).or.join() === '5', 'an empty group gives way to a used color');
    expect(countGroup(level, 'and', 1).buttons === 1 && countGroup(level, 'and', 0).buttons === 0, 'counts are per color');
  }),
  check('groups: clicking a button of another group does not advance its mass', 2, 1, (board) => {
    board.tile(0, 0, { isYellowButton: true, buttonColor: 2 });
  }, (level) => {
    expect(!cycleBlock(level, 0, 0, 'yellowButton', 0), 'left to the brush');
    expect(cycleBlock(level, 0, 0, 'yellowButton', 2) && level.tiles[0][0].buttonMass === 2, 'its own group advances it');
  }),
  check('groups: an OR wall is warned about when its own color has no button', 3, 1, (board) => {
    board.tile(0, 0, { isRedButton: true }).tile(0, 1, { isRedWall: true }).tile(0, 2, { isRedWall: true, wallColor: 3 });
  }, (level) => {
    expect(cellConflicts(level).map(({ col }) => col).join() === '2', 'only the orange wall can never open');
    expect(createLevel(1, 1).tiles[0][0].wallColor === undefined, 'plain tiles carry no color');
  }),
];
