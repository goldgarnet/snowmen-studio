import type { TurnFrame, TurnFramePhase } from '../../../engine/turn';
import type { Direction, Level } from '../../../types';
import { findPlayer } from '../../../utils/level';
import { makeFxCue } from '../gridFx';
import type { PlaybackTurn } from '../useTurnPlayback';

// 도형 판의 한 턴 — 그림 판이 나오기 전의 박자다: 엔진 프레임을 하나씩 보이고, 움직인 프레임마다
// 한 틱(150ms), 부딪힌 프레임은 80ms 머문다. 나머지는 곧바로 다음 프레임으로 넘어간다.
const HOLD: Partial<Record<TurnFramePhase, number>> = { movement: 1, impact: 80 / 150 };

/** 방향 입력 뒤에도 같은 몸이 같은 칸에 있으면 그 방향(막힘·부수기), 아니면 null. */
function blockedWay(before: Level, after: Level, move: Direction): Direction | null {
  const a = findPlayer(before);
  const b = findPlayer(after);
  if (!a || !b || a.row !== b.row || a.col !== b.col) return null;
  const was = before.objects[a.row][a.col]?.motionId;
  const is = after.objects[b.row][b.col]?.motionId;
  return was && is && was !== is ? null : move;
}

export function classicTurn<D>(
  shown: Level, move: Direction, frames: readonly TurnFrame[], level: Level, display: (level: Level, last: boolean) => D,
): PlaybackTurn<D> {
  const bump = blockedWay(shown, level, move);
  if (!frames.some(({ phase }) => phase === 'movement')) {
    return { steps: [{ display: display(level, true), cue: { ...makeFxCue('turn-end'), bump }, at: 0 }], end: 0 };
  }
  let at = 0;
  const steps = frames.map(({ level: board, phase }, index) => {
    const step = {
      display: display(index === frames.length - 1 ? level : board, index === frames.length - 1),
      cue: { ...makeFxCue(phase), bump: index === 0 ? bump : null }, at,
    };
    at += HOLD[phase] ?? 0;
    return step;
  });
  return { steps, end: at };
}
