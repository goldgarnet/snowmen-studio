import type { Level, GameStatus, Direction } from '../types';
import { cloneLevel, nameSwappedBodies } from './level';
import { applyTurnZero, executeTurn, executeSkipTurn, cycleSoul, isLevelCleared, type TurnFrame } from '../engine/turn';

// A 풀이(solution) is a recorded sequence of the player's actions while clearing a
// map. It is stored as a compact letter string (one char per action) so it fits in
// a single text column and travels with the map code.
export type SolutionMove = 'up' | 'down' | 'left' | 'right' | 'wait' | 'soul';

const MOVE_TO_CHAR: Record<SolutionMove, string> = {
  up: 'U', down: 'D', left: 'L', right: 'R', wait: 'W', soul: 'M',
};
const CHAR_TO_MOVE: Record<string, SolutionMove> = {
  U: 'up', D: 'down', L: 'left', R: 'right', W: 'wait', M: 'soul',
};

// Human-facing label + arrow for the playback readout.
export const MOVE_LABEL: Record<SolutionMove, string> = {
  up: '▲ 위', down: '▼ 아래', left: '◀ 왼쪽', right: '▶ 오른쪽', wait: '⏸ 대기', soul: '🌀 영혼이동',
};

export function encodeSolution(moves: SolutionMove[]): string {
  return moves.map((m) => MOVE_TO_CHAR[m]).join('');
}

// Parse a stored solution string. Returns null if it contains any unknown char.
export function decodeSolution(str: string): SolutionMove[] | null {
  const moves: SolutionMove[] = [];
  for (const ch of str.trim()) {
    const m = CHAR_TO_MOVE[ch];
    if (!m) return null;
    moves.push(m);
  }
  return moves;
}

/**
 * 사람이 붙여넣은 움직임 코드를 읽는다. 저장된 풀이와 같은 글자(U D L R W M)이고, 소문자 · 빈칸 · 줄바꿈은 봐준다.
 * 모르는 글자가 있으면 `bad` 에 그 글자와 (빈칸을 뺀) 몇 번째인지를 담는다.
 */
export function parseMoveCode(text: string): { moves: SolutionMove[]; bad: { char: string; at: number } | null } {
  const moves: SolutionMove[] = [];
  for (const char of text.replace(/\s+/g, '')) {
    const move = CHAR_TO_MOVE[char.toUpperCase()];
    if (!move) return { moves: [], bad: { char, at: moves.length + 1 } };
    moves.push(move);
  }
  return { moves, bad: null };
}

export interface StepState {
  level: Level;
  status: GameStatus;
  turnCount: number;   // number of turns taken (soul cycles are free, not counted)
  // The last turn's roll was cut off by the tick limit — an endless loop (Q-13).
  infiniteLoop?: boolean;
  // Runtime-only snapshots for an interactive recorder to animate the most recent
  // turn. Stored solutions remain just the compact move string.
  frames?: TurnFrame[];
}

/**
 * Apply one recorded action to an already-derived solution state.
 *
 * Keeping this operation separate is important for interactive playback: callers can
 * advance from the current state in O(one turn), instead of replaying the whole move
 * list from the beginning after every key press.
 */
export function advanceSolutionState(state: StepState, move: SolutionMove, captureFrames = false): StepState {
  if (state.status !== 'playing') return state;

  if (move === 'soul') {
    const next = cycleSoul(state.level);
    if (!next) return state;
    return {
      level: nameSwappedBodies(state.level, next),
      status: isLevelCleared(next) ? 'cleared' : state.status,
      turnCount: state.turnCount,
      ...(captureFrames ? { frames: [] } : {}),
    };
  }

  const result = move === 'wait'
    ? executeSkipTurn(state.level)
    : executeTurn(state.level, move as Direction);
  return {
    level: result.level,
    status: result.status,
    turnCount: state.turnCount + 1,
    ...(result.infiniteLoop ? { infiniteLoop: true } : {}),
    ...(captureFrames ? { frames: result.frames } : {}),
  };
}

// A map can be over before the first move (B-024, team decision 2026-11-05): starting on
// an open goal clears at once, as the play screen does.
export function createSolutionState(startLevel: Level): StepState {
  const level = cloneLevel(startLevel);
  return { level, status: applyTurnZero(level), turnCount: 0 };
}

// Replay a sequence of moves from a fresh level, returning the resulting state.
// Used identically by the recorder (derive current state from captured moves) and
// the player (derive state from moves.slice(0, step)) so the two never disagree.
// Moves after a clear/gameover are ignored, matching the live simulator.
export function playMoves(startLevel: Level, moves: SolutionMove[]): StepState {
  let state = createSolutionState(startLevel);
  for (const m of moves) {
    if (state.status !== 'playing') break;
    state = advanceSolutionState(state, m);
  }
  return state;
}
