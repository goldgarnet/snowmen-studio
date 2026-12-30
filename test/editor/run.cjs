// 맵 에디터 도구 규칙 테스트 — `npm run test:editor`
// 엔진 테스트(test/engine/run.cjs)와 같은 방식으로 TS 소스를 그대로 불러와 돌린다.
const fs = require('fs');
const assert = require('node:assert/strict');
const ts = require('../../node_modules/typescript');

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
    },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

const { createLevel } = require('../../src/utils/level.ts');
const { encodeLevelCode } = require('../../src/utils/levelCode.ts');
const { executeTurn } = require('../../src/engine/turn.ts');
const { paintCell } = require('../../src/utils/editorPaint.ts');

// 그림 파일을 부르는 모듈(board/assets.ts)도 불러올 수 있게 — 그림은 빈 이름이면 된다.
for (const kind of ['.webp', '.svg']) require.extensions[kind] = (module) => { module.exports = ''; };
const { ballWidth, bodyTall, bodyWidth, footLine, treeTall } = require('../../src/components/editor/board/assets.ts');
const { halfWidth, meetings, pushRolls, touchAhead } = require('../../src/components/editor/board/collisions.ts');
const { edgeNear, edgesAlong } = require('../../src/components/editor/board/edges.ts');
const { corners } = require('../../src/components/editor/board/keyframes.ts');
const { perform } = require('../../src/components/editor/board/perform.ts');
const { planTurn } = require('../../src/components/editor/board/score.ts');
const { FULL, isCramped, lampPaths, measures, plateFace } = require('../../src/components/editor/board/plateShape.ts');
const terrain = require('../../src/components/editor/board/terrain.ts');
const { isPosed, motionAt } = require('../../src/components/editor/board/track.ts');
const { TurnQueue, atOnce, playbackOf } = require('../../src/components/editor/useTurnPlayback.ts');
const { fitBar } = require('../../src/components/editor/useBarFit.ts');
const { advanceSolutionState, createSolutionState, encodeSolution, parseMoveCode } = require('../../src/utils/solution.ts');

const OPTIONS = {
  treeHeight: 1, laserDirection: 'right', mass: 1, corner: 'tl', color: { and: 0, or: 1 }, baseGround: null,
};
const board = () => createLevel(4, 3);
const paint = (level, row, col, tool, options = {}) => paintCell(level, row, col, tool, { ...OPTIONS, ...options });

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('플레이어와 목적지는 하나뿐이다: 새로 놓으면 앞의 것이 사라진다', () => {
  const level = board();
  paint(level, 0, 0, 'player');
  paint(level, 2, 3, 'player');
  assert.equal(level.objects[0][0], null);
  assert.equal(level.objects[2][3].type, 'player');
  paint(level, 0, 0, 'goal');
  paint(level, 1, 1, 'goal');
  assert.equal(level.tiles.flat().filter((tile) => tile.isGoal).length, 1);
  assert.equal(level.tiles[1][1].isGoal, true);
});

test('이미 그런 칸을 또 칠하면 바뀐 것이 없다고 답한다(되돌리기 단계가 생기지 않는다)', () => {
  const TOOLS = [
    'warm', 'cool', 'flake', 'goal', 'rowTunnel', 'columnTunnel', 'soulSwap', 'keyTile', 'yellowButton', 'yellowWall',
    'redButton', 'redWall', 'hole', 'crackWarm', 'crackCool', 'player', 'snowballLarge', 'snowballSmall', 'snowman1',
    'snowman2', 'snowman3', 'wall', 'block', 'tree', 'laser', 'triangle', 'removeGround', 'restoreGround',
  ];
  for (const tool of TOOLS) {
    const level = board();
    paint(level, 1, 1, tool);
    assert.equal(paint(level, 1, 1, tool).changed, false, tool);
  }
  assert.equal(paint(board(), 1, 1, 'eraser').changed, false, '빈 칸 지우기');
});

test('물체를 놓으면 구멍이 메워지고, 구멍을 놓으면 물체와 균열이 사라진다', () => {
  const level = board();
  paint(level, 1, 1, 'hole');
  paint(level, 1, 1, 'block');
  assert.equal(level.tiles[1][1].isHole, false);
  assert.equal(level.objects[1][1].type, 'block');
  paint(level, 1, 2, 'crackCool');
  paint(level, 1, 2, 'snowballSmall');
  paint(level, 1, 2, 'hole');
  assert.equal(level.objects[1][2], null);
  assert.equal(level.tiles[1][2].isCrack, false);
  assert.equal(level.tiles[1][2].isHole, true);
});

test('땅이 없는 칸은 건드리지 않고, 함께 둘 수 없는 짝은 이유를 말하며 거부한다. 판은 그대로다', () => {
  const level = board();
  paint(level, 0, 1, 'removeGround');
  paint(level, 2, 2, 'crackCool');
  const before = encodeLevelCode(level);
  for (const tool of ['wall', 'warm', 'eraser']) {
    assert.deepEqual(paint(level, 0, 1, tool), { changed: false, refused: null }, tool);
  }
  const button = paint(level, 2, 2, 'keyTile');
  assert.equal(button.changed, false);
  assert.ok(button.refused, '균열 위 버튼은 이유와 함께 거부');
  assert.equal(encodeLevelCode(level), before);
});

test('땅을 지우면 그 칸에 닿은 아치도 함께 사라진다', () => {
  const level = board();
  level.tiles[1][1].edgeArchTop = 1;
  level.tiles[1][1].edgeArchLeft = 2;
  level.tiles[2][1].edgeArchTop = 1;
  level.tiles[1][2].edgeArchLeft = 1;
  level.tiles[0][3].edgeArchLeft = 2;
  assert.equal(paint(level, 1, 1, 'removeGround').changed, true);
  const arches = level.tiles.flatMap((line, row) => line.flatMap((tile, col) => [
    ...(tile.edgeArchTop ? [`${row},${col}:top`] : []), ...(tile.edgeArchLeft ? [`${row},${col}:left`] : []),
  ]));
  assert.deepEqual(arches, ['0,3:left'], '닿지 않은 아치만 남는다');
});

test('지우개는 위에 보이는 것부터 한 겹씩 지우고, 마지막에 땅을 바탕으로 되돌린다', () => {
  const level = board();
  paint(level, 1, 1, 'warm');
  paint(level, 1, 1, 'goal');
  paint(level, 1, 1, 'soulSwap');
  paint(level, 1, 1, 'keyTile', { mass: 3 });
  paint(level, 1, 1, 'snowman2');
  const left = () => {
    const tile = level.tiles[1][1];
    return [
      level.objects[1][1] && 'snowman', tile.isKeyTile && `button ${tile.buttonMass}`, tile.isSoulSwap && 'soul', tile.isGoal && 'goal',
      tile.isWarm && 'warm',
    ].filter(Boolean);
  };
  const all = ['snowman', 'button 3', 'soul', 'goal', 'warm'];
  for (let gone = 0; gone <= all.length; gone++) {
    assert.deepEqual(left(), all.slice(gone));
    assert.equal(paint(level, 1, 1, 'eraser', { baseGround: 'cool' }).changed, gone < all.length);
  }
});

test('같은 칸의 버튼이 모두 사라질 때 질량도 사라진다', () => {
  const level = board();
  paint(level, 1, 1, 'keyTile', { mass: 2 });
  paint(level, 1, 1, 'yellowButton', { mass: 2 });
  paint(level, 1, 1, 'eraser');
  assert.equal(level.tiles[1][1].isYellowButton, false);
  assert.equal(level.tiles[1][1].buttonMass, 2);
  paint(level, 1, 1, 'eraser');
  assert.equal(level.tiles[1][1].buttonMass, undefined);
});

test('놓은 버튼을 다른 색으로 바꿔도 질량은 그대로다', () => {
  const level = board();
  paint(level, 1, 1, 'yellowButton', { mass: 3 });
  paint(level, 1, 1, 'yellowButton', { mass: 1, color: { and: 4, or: 1 } });
  assert.equal(level.tiles[1][1].buttonMass, 3);
  assert.equal(level.tiles[1][1].buttonColor, 4);
});

// ── 아치 도구가 가리키는 선(board/edges.ts). 자리는 칸 단위라 칸이 화면에서 얼마나 작든 같다 ──
const named = (edge) => edge && `${edge.row},${edge.col}:${edge.side}`;
const near = (level, x, y) => named(edgeNear(level, { x, y })?.edge ?? null);

test('아치 도구: 선 한가운데에서 앞뒤 양옆으로 칸의 1/4 안을 누르면 늘 그 선이 잡힌다(세로 30칸 맵)', () => {
  const level = createLevel(9, 30);
  const SLIPS = [-0.24, -0.1, 0, 0.1, 0.24];
  for (let row = 0; row < level.height; row++) {
    for (let col = 0; col < level.width; col++) {
      for (const dx of SLIPS) {
        for (const dy of SLIPS) {
          if (row > 0) assert.equal(near(level, col + 0.5 + dx, row + dy), `${row},${col}:top`);
          if (col > 0) assert.equal(near(level, col + dx, row + 0.5 + dy), `${row},${col}:left`);
        }
      }
    }
  }
});

test('아치 도구: 칸 한가운데, 네 칸이 만나는 모서리, 맵 바깥 선, 땅 없는 칸의 선은 잡히지 않는다', () => {
  const level = board();
  assert.equal(near(level, 1.5, 1.5), null, '칸 한가운데');
  assert.equal(near(level, 2.05, 1.04), null, '모서리');
  assert.equal(near(level, 1.5, 0.1), null, '맨 윗변');
  assert.equal(near(level, 3.95, 1.5), null, '맨 오른변');
  assert.equal(near(level, 2.1, 0.03), '0,2:left', '바깥 선 가까이에서도 안쪽 선은 잡힌다');
  paint(level, 1, 1, 'removeGround');
  assert.equal(near(level, 1.5, 1), null, '땅 없는 칸의 윗변');
  assert.equal(near(level, 2, 1.5), null, '땅 없는 칸의 오른변');
  assert.equal(near(level, 2.5, 1), '1,2:top');
});

test('아치 도구로 끌기: 손이 반 칸 안에서 흔들려도 그 줄에만 놓고, 빨라도 건너뛰지 않는다', () => {
  const level = createLevel(12, 4);
  const start = { row: 2, col: 0, side: 'top' };
  const whole = Array.from({ length: 11 }, (_, index) => `2,${index + 1}:top`);
  assert.deepEqual(edgesAlong(level, { x: 0.5, y: 2 }, { x: 11.5, y: 2 }, start).map(named), whole, '한 번에 11칸');
  const path = Array.from({ length: 56 }, (_, step) => ({ x: 0.5 + step * 0.2, y: 2 + 0.45 * Math.sin(step) }));
  const passed = [];
  let last = start;
  for (let step = 1; step < path.length; step++) {
    for (const edge of edgesAlong(level, path[step - 1], path[step], last)) { passed.push(named(edge)); last = edge; }
  }
  assert.deepEqual([...new Set(passed)], whole, '흔들리는 손');
  // 모서리를 조금 넘은 것만으로는 옆 칸에 놓지 않는다.
  assert.deepEqual(edgesAlong(level, { x: 0.5, y: 2 }, { x: 1.1, y: 2 }, start), []);
});

test('아치 도구로 끌기: 모서리를 돌면 이어진 선으로 옮겨 가고, 땅 없는 칸은 건너뛴다', () => {
  const level = createLevel(5, 5);
  const start = { row: 1, col: 1, side: 'top' };
  const across = edgesAlong(level, { x: 1.5, y: 1 }, { x: 3, y: 1 }, start);
  assert.deepEqual(across.map(named), ['1,2:top']);
  assert.deepEqual(edgesAlong(level, { x: 3, y: 1 }, { x: 3, y: 3.5 }, across[0]).map(named), ['1,3:left', '2,3:left', '3,3:left']);
  paint(level, 1, 2, 'removeGround');
  assert.deepEqual(edgesAlong(level, { x: 0.5, y: 1 }, { x: 4.5, y: 1 }, { row: 1, col: 0, side: 'top' }).map(named),
    ['1,1:top', '1,3:top', '1,4:top']);
});

// ── 아무 판이나 만들어 밀어 본다 ──
const DELTA = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };
const DIRS = Object.keys(DELTA);
const idOf = (obj, row, col) => obj.motionId ?? `${obj.type}:${row}:${col}`;
const places = (level) => new Map(level.objects.flatMap((line, row) => line.flatMap((obj, col) => (
  obj ? [[idOf(obj, row, col), { row, col, obj }]] : []))));

function dice(seed) {
  const random = () => { // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { random, pick: (list) => list[Math.floor(random() * list.length)] };
}

/** 플레이어가 무언가를 밀기 좋은 판과 그 방향. `hazards` 면 구멍·볕·레이저도 있다. */
function randomPush({ random, pick }, hazards = false) {
  const thing = (type, size, more = {}) => ({ type, size, isMelting: false, createdAt: 0, ...more });
  const level = createLevel(4 + Math.floor(random() * 6), 1 + Math.floor(random() * 5));
  for (const [row, line] of level.tiles.entries()) {
    for (const [col, tile] of line.entries()) {
      const ground = random();
      if (ground < 0.05) tile.triangle = pick(['tl', 'tr', 'bl', 'br']);
      else if (ground < 0.07) tile.isVoid = true;
      else if (ground < 0.09) tile.isColumnArch = true;
      else if (ground < 0.11) tile.isFlake = true;
      else if (ground < 0.13) tile.isYellowWall = true;
      else if (ground < 0.15) tile.isYellowButton = true;
      else if (hazards && ground < 0.2) tile.isHole = true;
      else if (hazards && ground < 0.26) tile.isWarm = true;
      if (row > 0 && random() < 0.03) tile.edgeArchTop = pick([1, 2]);
      if (col > 0 && random() < 0.04) tile.edgeArchLeft = pick([1, 2]);
      if (tile.isVoid || tile.isHole) continue;
      const what = random();
      if (what < 0.2) level.objects[row][col] = thing('snowball', random() < 0.7 ? 1 : 2);
      else if (what < 0.23) level.objects[row][col] = thing('wall', 100);
      else if (what < 0.25) level.objects[row][col] = thing('block', 1);
      else if (what < 0.27) level.objects[row][col] = thing('snowman', pick([1, 2, 3]));
      else if (what < 0.28) level.objects[row][col] = thing('tree', 100, { treeHeight: 1 });
      else if (what < 0.285) level.objects[row][col] = thing('block', 1, { triangleCorner: pick(['tl', 'tr', 'bl', 'br']) });
      else if (hazards && what < 0.295) level.objects[row][col] = thing('laser', 1, { laserDirection: pick(DIRS) });
    }
  }
  const row = Math.floor(random() * level.height);
  const col = Math.floor(random() * level.width);
  const dir = pick(DIRS);
  if (level.tiles[row][col].isVoid || level.tiles[row][col].isHole) return randomPush({ random, pick }, hazards);
  level.objects[row][col] = thing('player', pick([2, 3, 3]));
  // 대부분은 바로 앞에 공이 있고 그 앞이 비어 있게 — 그래야 자주 구른다.
  const ahead = { row: row + DELTA[dir][0], col: col + DELTA[dir][1] };
  const beyond = { row: ahead.row + DELTA[dir][0], col: ahead.col + DELTA[dir][1] };
  const next = level.tiles[ahead.row]?.[ahead.col];
  if (random() < 0.8 && next && !next.isVoid && !next.isHole) {
    level.objects[ahead.row][ahead.col] = thing('snowball', pick([1, 1, 2]));
    if (level.objects[beyond.row]?.[beyond.col]) level.objects[beyond.row][beyond.col] = null;
  }
  return { level, dir, code: `${encodeLevelCode(level)} · ${dir}` };
}

// 화면은 구르던 공이 무엇에 부딪힐지 한 틱 먼저 읽는다(board/collisions.ts). 아무 판이나 굴려 엔진의 다음 틱과 견준다.
test('구르는 공이 다음에 만나는 것을 엔진과 똑같이 읽는다', () => {
  const chance = dice(20261223);
  const seen = { roll: 0, stop: 0, handoff: 0, step: 0 };
  for (let turns = 0; turns < 6000; turns++) {
    const { level, dir, code } = randomPush(chance);
    const { frames, infiniteLoop } = executeTurn(level, dir);
    if (infiniteLoop || !frames.length) continue;
    let rolling = new Map();
    let before = places(level);
    for (const [index, frame] of frames.entries()) {
      const now = places(frame.level);
      if (frame.phase === 'movement') {
        const moved = [...now].filter(([id, to]) => {
          const from = before.get(id);
          return from && Math.abs(to.row - from.row) + Math.abs(to.col - from.col) === 1;
        });
        const wayOf = ([id, to]) => DIRS.find((way) => DELTA[way][0] === to.row - before.get(id).row && DELTA[way][1] === to.col - before.get(id).col);
        const player = moved.find(([id]) => before.get(id).obj.type === 'player');
        const pushed = moved.filter((entry) => entry !== player);
        // 첫 프레임에 플레이어가 제자리면 깨기·쪼개기다(쪼개진 반쪽에 밀린 것은 한 칸만 간다).
        const rolls = player ? pushRolls(before.get(player[0]).obj.size, pushed.map(([id]) => before.get(id).obj)) : index > 0;
        rolling = new Map(rolls ? pushed.map((entry) => [entry[0], wayOf(entry)]) : []);
        if (player && pushed.length && !rolls) {
          seen.step++;
          assert.ok(!frames.slice(index + 1).some((later) => later.phase === 'movement'), `한 칸만 밀린다: ${code}`);
        }
      } else if (frame.phase === 'resolved' && rolling.size) {
        const balls = [...rolling].filter(([id]) => now.has(id)).map(([id, way]) => ({ id, dir: way, pos: { row: now.get(id).row, col: now.get(id).col } }));
        const read = meetings(frame.level, balls);
        const rest = frames.slice(index + 1);
        const then = rest.find((later) => later.phase === 'movement');
        const next = then ? places(then.level) : new Map();
        for (const { id, pos } of balls) {
          const { outcome, reach } = read.get(id);
          const to = next.get(id);
          const moves = !!then && (!to || to.row !== pos.row || to.col !== pos.col); // 구멍에 빠졌으면 판에서 사라진다
          seen[outcome]++;
          assert.equal(moves, outcome === 'roll', `${outcome}: ${code} · ${id}`);
          assert.equal(rest[0]?.phase === 'impact' && !moves && outcome === 'handoff', outcome === 'handoff', `${outcome}: ${code} · ${id}`);
          assert.ok(outcome === 'roll' || (reach > 0 && reach < 1.5), `닿는 거리 ${reach}: ${code} · ${id}`);
        }
      }
      if (frame.phase !== 'impact') before = now;
    }
  }
  assert.ok(seen.roll > 500 && seen.stop > 500 && seen.handoff > 50 && seen.step > 200, `모든 경우가 나왔다 ${JSON.stringify(seen)}`);
});

// ── 화면의 움직임 ──
// 룰은 엔진이 끝냈다. 화면은 그 사이를 물리로 잇는다(board/score.ts · perform.ts) — 이어도 룰과 어긋나면 안 된다.

/** 어느 때(틱)에 그 물체가 있는 자리. */
function placeAt({ x, y, from, step }, t) {
  const k = Math.min(x.length - 1, Math.max(0, (t - from) / step));
  const i = Math.min(Math.floor(k), Math.max(0, x.length - 2));
  const mix = (list) => (list.length < 2 ? list[0] : list[i] + (list[i + 1] - list[i]) * (k - i));
  const speed = (list) => (k >= list.length - 1 ? 0 : (list[i + 1] - list[i]) / step);
  return { x: mix(x), y: mix(y), vx: speed(x), vy: speed(y) };
}

/** 한 턴의 움직임이 룰과 맞는지 본다. `now` 는 턴이 시작할 때 물체가 하고 있던 것(track.ts Motion). */
function checkTurn(level, result, plan, played, code, now = () => null) {
  const { tracks, moments, still } = played;
  const start = places(level);
  const end = places(result.level);
  for (const [id, { row, col, obj }] of end) {
    const track = tracks.get(id);
    const was = start.get(id);
    if (!track) {
      // 움직이지 않은 것, 그리고 연출이 따로 있는 것(새 눈사람 · 영혼이 들어간 몸).
      if (was) assert.ok(was.row === row && was.col === col, `자리가 바뀌었는데 움직이지 않는다: ${id} · ${code}`);
      else assert.notEqual(obj.type, 'snowball', `새로 생겼는데 움직임이 없다: ${id} · ${code}`);
      continue;
    }
    const last = { x: track.x.at(-1), y: track.y.at(-1) };
    assert.ok(Math.abs(last.x - col) + Math.abs(last.y - row) < 1e-6, `제 칸에서 멎지 않는다: ${id} (${last.x}, ${last.y}) ≠ (${col}, ${row}) · ${code}`);
    for (const list of [track.sx, track.sy]) assert.ok(Math.abs(list.at(-1) - 1) < 0.01, `눌린 채 끝난다: ${id} · ${code}`);
    assert.ok(Math.abs(track.rot.at(-1)) < 0.1 && track.lift.at(-1) < 0.001, `기운 채 끝난다: ${id} · ${code}`);
  }
  for (const [id, track] of tracks) {
    for (let k = 1; k < track.x.length; k++) {
      const speed = Math.hypot(track.x[k] - track.x[k - 1], track.y[k] - track.y[k - 1]) / track.step;
      assert.ok(speed < 6, `순간이동한다(틱당 ${speed.toFixed(1)}칸): ${id} · ${code}`);
    }
    assert.ok([...track.sx, ...track.sy].every((scale) => scale > 0.2 && scale < 1.5), `너무 납작하다: ${id} · ${code}`);
  }
  // 룰이 옮긴 칸에는 제때 있다.
  for (const { id, cells, runs } of plan.actors.values()) {
    const track = tracks.get(id);
    for (const [index, run] of runs.entries()) {
      if (run.to === run.from) continue;
      const due = run.start + (run.to - run.from) * run.takes;
      const until = Math.min(due + 1.8, runs[index + 1]?.start ?? Infinity);
      let near = Infinity;
      for (let t = due - 1; t <= until; t += 0.05) {
        const at = placeAt(track, t);
        near = Math.min(near, Math.hypot(at.x - cells[run.to].col, at.y - cells[run.to].row));
      }
      assert.ok(near < 0.55, `늦는다(${near.toFixed(2)}칸 모자란다): ${id} · ${code}`);
    }
  }
  // 가만히 있던 것은 닿기 전에 움직이지 않는다.
  for (const { rear, front, kind, rearAt, frontAt, way } of plan.links) {
    if (kind === 'stop' || !front || front.part !== 'whole' || front.runs[0]?.from !== frontAt) continue;
    const from = now(front.id);
    if (from && (Math.hypot(from.goes.x, from.goes.y) > 0.02 || !isBehind(from.is, way))) continue;
    const track = tracks.get(front.id);
    const pusher = tracks.get(rear.id);
    const leaves = track.x.findIndex((x, k) => Math.hypot(x - track.x[0], track.y[k] - track.y[0]) > 0.02);
    if (leaves < 0 || !pusher) continue;
    const at = placeAt(pusher, track.from + leaves * track.step);
    const gap = (track.x[leaves] - at.x) * DELTA[way][1] + (track.y[leaves] - at.y) * DELTA[way][0] - rear.half[rearAt] - front.half[frontAt];
    assert.ok(gap < 0.08, `닿기 전에 떠난다(${gap.toFixed(2)}칸 떨어져 있다): ${rear.id} → ${front.id} · ${code}`);
  }
  assert.ok(moments.every((moment, k) => moment.at >= 0 && moment.at <= still + 0.1 && (k === 0 || moment.at >= moments[k - 1].at)), `때가 뒤섞였다: ${code}`);
  assert.ok(plan.shots.every(({ at }, k) => at >= 0 && (k === 0 || at >= plan.shots[k - 1].at)), `판의 차례가 뒤섞였다: ${code}`);
  assert.ok(still < plan.end + 4, `너무 오래 움직인다: ${code}`);
}

/** 제 칸에 있거나, 가는 쪽으로 아직 제 칸에 못 미쳤다. */
const isBehind = ({ x, y }, dir) => { const along = x * DELTA[dir][1] + y * DELTA[dir][0]; return along < 0.002 && Math.abs(Math.hypot(x, y) + along) < 0.002; };

/** 끼어든 턴은 물체가 하던 것을 그대로 이어 간다: 자리도, 눌림 · 기울기 · 높이도 튀지 않는다. */
function checkJoint(level, plan, played, now, code) {
  for (const [id, { row, col }] of places(level)) {
    const from = now(id);
    const track = played.tracks.get(id);
    if (!from || !plan.actors.has(id) || Math.abs(from.is.x) + Math.abs(from.is.y) > 2.2) continue;
    if (!track) {
      assert.ok(!isPosed(from) && Math.hypot(from.is.x, from.is.y) < 0.005, `하던 움직임이 뚝 끊긴다: ${id} · ${code}`);
      continue;
    }
    const first = { x: track.x[0] - col, y: track.y[0] - row, sx: track.sx[0], sy: track.sy[0], rot: track.rot[0], lift: track.lift[0] };
    for (const [channel, value] of Object.entries(first)) {
      const slack = channel === 'rot' ? 0.05 : 0.002;
      assert.ok(Math.abs(value - from.is[channel]) < slack, `튄다(${channel} ${from.is[channel].toFixed(3)} → ${value.toFixed(3)}): ${id} · ${code}`);
    }
  }
}

/** 쪼개진 공: 두 반쪽은 공이 깨질 때 나와 제 칸에 앉고, 둘 다 막히면 되돌아와 눈사람이 된다. */
function checkSplit(plan, played, code) {
  const parts = (part) => [...plan.actors.values()].filter((actor) => actor.part === part);
  const [halves, ghosts, [built]] = [parts('half'), parts('ghost'), parts('built')];
  const at = (kind) => played.moments.find((moment) => moment.kind === kind)?.at;
  if (at('crack') === undefined) {
    assert.equal(halves.length + ghosts.length, 0, `금도 안 갔는데 쪼개진다: ${code}`);
    return null;
  }
  assert.ok(at('burst') - at('crack') > 0.3, `금이 보일 새가 없다: ${code}`);
  assert.equal(halves.length + ghosts.length, 2, `두 쪽이 아니다: ${code}`);
  for (const { id } of [...halves, ...ghosts]) {
    const { from } = played.tracks.get(id);
    assert.ok(from >= at('burst') && from < at('burst') + 0.05, `깨질 때 나오지 않는다: ${id} · ${code}`);
  }
  if (!built) return halves.some(({ runs: [run] }) => run.to === run.from) ? 'beside' : 'apart';
  assert.equal(ghosts.length, 2, `막힌 두 쪽: ${code}`);
  const joins = played.tracks.get(built.id).from;
  for (const { id, ways, runs: [{ over }] } of ghosts) {
    const { from, step, x, y } = played.tracks.get(id);
    const out = x.map((_, k) => (x[k] - x.at(-1)) * DELTA[ways[0] ?? over][1] + (y[k] - y.at(-1)) * DELTA[ways[0] ?? over][0]);
    assert.ok(Math.max(...out) > 0.06, `옆에 부딪히지 않는다: ${id} · ${code}`);
    assert.ok(Math.abs(from + (x.length - 1) * step - joins) < 0.6 && from < joins, `되돌아온 때와 뭉치는 때가 다르다: ${id} · ${code}`);
  }
  return 'joined';
}

/**
 * 앞 턴이 다 끝나기 전에 다음 턴이 끼어드는 판: `ways` 로 잇달아 간다. `pause` 틱 늦게 들어오면 이음매 안에서는(useTurnPlayback SEAM)
 * 앞 턴이 끝난 때부터 세어 그만큼 늦게 시작한 턴이고, 그보다 늦으면 들어온 때부터 센다.
 */
function playOn({ level: first, code }, ways, visit, pause = () => 0) {
  let level = first;
  let before = null; // 앞 턴의 움직임과, 그것이 끊긴 때
  let trail = code;
  for (const [turn, way] of ways.entries()) {
    const result = executeTurn(level, way);
    if (result.infiniteLoop) return;
    if (turn > 0) trail += ` ${way}`;
    const plan = planTurn(level, result.frames, way);
    const cells = places(level);
    const waited = before ? pause() : 0;
    const late = waited < 0.2 ? waited : 0;
    const start = (before?.end ?? 0) + waited - late;
    const now = (id, later = 0) => {
      const track = before?.played.tracks.get(id);
      const cell = cells.get(id);
      return track && cell ? motionAt(track, start + late + later, cell) : null;
    };
    const played = perform(plan, now, late);
    if (waited) trail += ` +${waited.toFixed(2)}`;
    visit({ level, result, plan, played, now, turn, code: trail });
    if (result.status !== 'playing') return;
    // 새 턴과 상관없는 것은 하던 움직임을 이어 간다.
    const tracks = new Map(played.tracks);
    for (const [id, track] of before?.played.tracks ?? []) if (!plan.actors.has(id)) tracks.set(id, { ...track, from: track.from - start });
    before = { played: { ...played, tracks }, end: plan.end };
    level = result.level;
  }
}

test('화면의 움직임은 룰이 정한 칸에서 정확히 멎는다: 순간이동도, 닿기 전에 떠나는 것도 없다', () => {
  const chance = dice(20261224);
  const seen = {};
  const count = (kind) => { if (kind) seen[kind] = (seen[kind] ?? 0) + 1; };
  for (let boards = 0; boards < 600; boards++) {
    const first = randomPush(chance, true);
    const ways = [0, 1, 2].map((turn) => (turn === 0 || chance.random() < 0.6 ? first.dir : chance.pick(DIRS)));
    playOn(first, ways, ({ level, result, plan, played, now, code }) => {
      checkTurn(level, result, plan, played, code, now);
      checkJoint(level, plan, played, now, code);
      count(checkSplit(plan, played, code));
      for (const { kind } of played.moments) count(kind);
    }, () => (chance.random() < 0.5 ? 0 : chance.random() * 0.8));
  }
  const all = ['step', 'kick', 'lean', 'bump', 'hit', 'crash', 'splat', 'crack', 'burst', 'merge', 'turn', 'fall', 'land', 'apart', 'beside'];
  for (const kind of all) assert.ok(seen[kind] > 2, `${kind} 이 나왔다 ${JSON.stringify(seen)}`);
});

test('큰 공을 쪼개면 금이 간 뒤 두 쪽으로 갈라진다: 옆이 막히면 부딪혀 돌아오고, 둘 다 막히면 눈사람이 된다', () => {
  for (const [name, blocked, kind] of [['트임', [], 'apart'], ['한쪽 막힘', [0], 'beside'], ['둘 다 막힘', [0, 2], 'joined']]) {
    for (const what of ['wall', 'tree', 'snowman']) {
      const level = createLevel(4, 3);
      const put = (row, col, type, size) => { level.objects[row][col] = { type, size, isMelting: false, createdAt: 0, ...(type === 'tree' ? { treeHeight: 1 } : {}) }; };
      put(1, 0, 'player', 3);
      put(1, 1, 'snowball', 2);
      put(1, 2, 'wall', 100);
      for (const row of blocked) { put(row, 1, what, what === 'snowman' ? 3 : 100); if (what === 'snowman') put(row, 2, 'wall', 100); }
      const code = `${name} ${what}`;
      playOn({ level, code }, ['right', 'left'], ({ level: before, result, plan, played, now, turn }) => {
        checkTurn(before, result, plan, played, code, now);
        checkJoint(before, plan, played, now, code);
        if (turn === 0) assert.equal(checkSplit(plan, played, code), kind, code);
      });
    }
  }
});

test('예전 맵의 삼각 상자에 꺾인 공이 바로 뒤 구멍에 빠진다: 상자를 뚫고 날아가지 않는다', () => {
  const level = createLevel(5, 2);
  level.tiles[0][3].isHole = true;
  level.objects[1][0] = { type: 'player', size: 2, isMelting: false, createdAt: 0 };
  level.objects[1][1] = { type: 'snowball', size: 1, isMelting: false, createdAt: 0 };
  level.objects[1][3] = { type: 'block', size: 1, isMelting: false, createdAt: 0, triangleCorner: 'br' };
  const result = executeTurn(level, 'right');
  const plan = planTurn(level, result.frames, 'right');
  const played = perform(plan);
  checkTurn(level, result, plan, played, '삼각 상자 뒤 구멍');
  const fall = played.moments.find(({ kind }) => kind === 'fall');
  const track = played.tracks.get(fall?.id);
  assert.ok(track, '구멍에 빠진다');
  assert.ok(Math.hypot(track.x.at(-1) - 3, track.y.at(-1)) < 0.4, `구멍에서 멎는다(${track.x.at(-1)}, ${track.y.at(-1)})`);
});

test('눈사람을 밀고 바로 M: 남은 몸은 방금 밀려 간 눈사람의 이름을 받지 않는다', () => {
  // 플레이어가 위로 밀어 눈사람이 (2,1)→(1,1), 플레이어는 (2,1). 거기서 M 을 누르면 (2,1)에 새 눈사람이 남는다.
  const start = createLevel(3, 4);
  start.soulSwapEnabled = true;
  start.objects[3][1] = { type: 'player', size: 2, isMelting: false, createdAt: 0 };
  start.objects[2][1] = { type: 'snowman', size: 1, isMelting: false, createdAt: 0 };
  const names = (level) => level.objects.flatMap((line, row) => line.flatMap((object, col) => (object ? [object.motionId ?? `${object.type}:${row}:${col}`] : [])));
  let state = advanceSolutionState(createSolutionState(start), 'up');
  assert.deepEqual(names(state.level), ['snowman:2:1', 'player:3:1']);
  const seen = new Set(names(state.level));
  state = advanceSolutionState(state, 'soul');
  assert.equal(state.level.objects[1][1].type, 'player');
  assert.equal(state.level.objects[2][1].type, 'snowman');
  const now = names(state.level);
  assert.equal(new Set(now).size, 2);
  assert.ok(now.every((name) => !seen.has(name)), now.join(' '));
  // 다음 턴에도 그 이름 그대로다.
  const next = advanceSolutionState(state, 'wait');
  assert.deepEqual(names(next.level), now);
  // 움직인 적 없는 다른 몸의 이름은 그대로 둔다(첫 턴 전이라 이름표가 없어도).
  const still = createLevel(3, 3);
  still.soulSwapEnabled = true;
  still.objects[0][0] = { type: 'player', size: 2, isMelting: false, createdAt: 0 };
  still.objects[0][2] = { type: 'snowman', size: 2, isMelting: false, createdAt: 0 };
  still.objects[2][2] = { type: 'snowman', size: 1, isMelting: false, createdAt: 0 };
  const cycled = advanceSolutionState(createSolutionState(still), 'soul').level;
  assert.equal(names(cycled)[2], 'snowman:2:2');
  assert.equal(cycled.objects[2][2].motionId, undefined);
});

test('막힌 쪽에 부딪히고 물러서던 몸도 다음 밀기에는 똑같이 빨리 다가간다', () => {
  const level = createLevel(5, 1);
  level.objects[0][1] = { type: 'player', size: 3, isMelting: false, createdAt: 0 };
  level.objects[0][0] = { type: 'wall', size: 100, isMelting: false, createdAt: 0 };
  level.objects[0][2] = { type: 'block', size: 1, isMelting: false, createdAt: 0 };
  const touches = (ways) => {
    let at;
    playOn({ level, code: '물러서다 밀기' }, ways, ({ played }) => { at = played.moments.find(({ kind }) => kind === 'lean')?.at; }, () => 0.3);
    return at;
  };
  const fresh = touches(['right']);
  const after = touches(['left', 'right']);
  assert.ok(fresh < 0.45 && after < fresh + 0.35, `닿는 때: 가만히 있다가 ${fresh?.toFixed(2)} · 부딪히고 나서 ${after?.toFixed(2)}`);
});

test('녹던 공이 막 부딪히는 순간에 다음 밀기가 이어져도 한계보다 납작해지지 않는다', () => {
  for (const pause of [0, 0.02, 0.05, 0.1, 0.2]) for (const size of [1, 2, 3]) {
    const level = createLevel(8, 1);
    const put = (col, type, big) => { level.objects[0][col] = { type, size: big, isMelting: false, createdAt: 0 }; };
    put(1, 'player', 3); put(2, 'snowball', 2); put(4, 'snowman', size); put(6, 'snowball', 2);
    level.tiles[0][3].isWarm = true;
    playOn({ level, code: `눈사람 ${size}` }, ['right', 'right'], ({ played, code }) => {
      for (const [id, { sx, sy }] of played.tracks) assert.ok(Math.min(...sx, ...sy) > 0.33, `${id} 가 ${Math.min(...sx, ...sy).toFixed(2)} 까지 눌린다 · ${code}`);
    }, () => pause);
  }
});

test('쉬지 않고 밀어도 끊기지 않는다: 닿은 것끼리 붙은 채 고르게 나아간다', () => {
  const small = ['snowball', 1];
  const crate = ['block', 1];
  const rows = [[], [small], [['snowball', 2]], [crate], [['snowman', 1]], [small, crate], [crate, small], [small, small], [['snowball', 2], small], [small, ['snowball', 2]], [small, small, small]];
  const pushed = new Set();
  for (const dir of DIRS) for (const size of [2, 3]) for (const row of rows) {
    const [dr, dc] = DELTA[dir];
    const level = dc !== 0 ? createLevel(14, 1) : createLevel(1, 14);
    for (const [k, [type, mass]] of [['player', size], ...row].entries()) {
      const at = dr + dc > 0 ? k : 13 - k;
      level.objects[dc !== 0 ? 0 : at][dc !== 0 ? at : 0] = { type, size: mass, isMelting: false, createdAt: 0 };
    }
    const name = `P${size} ${row.map(([type, mass]) => `${type}${mass}`).join(' ')} ${dir}`;
    playOn({ level, code: name }, Array(8).fill(dir), ({ level: before, result, plan, played, now, turn, code }) => {
      const then = places(result.level);
      const together = [...places(before)].every(([id, at]) => then.get(id)?.row === at.row + dr && then.get(id)?.col === at.col + dc);
      if (!together) return; // 발로 차서 굴러가는 공, 너무 무거워 못 미는 줄
      checkTurn(before, result, plan, played, code, now);
      checkJoint(before, plan, played, now, code);
      if (turn < 4) return;
      pushed.add(row.length);
      for (const [id, track] of played.tracks) {
        for (let t = 0.05; t < plan.end; t += 0.05) {
          const { vx, vy } = placeAt(track, t);
          const speed = vx * dc + vy * dr;
          assert.ok(speed > 0.75 && speed < 1.25, `고르지 않다(${turn}턴 ${t.toFixed(2)}틱에 틱당 ${speed.toFixed(2)}칸): ${id} · ${code}`);
        }
      }
    });
  }
  assert.deepEqual([...pushed].sort(), [0, 1, 2, 3]);
});

test('누르고 있으면 다음 턴이 부딪히기 직전에 끼어든다: 날던 공은 마저 부딪혀 튕기고, 플레이어는 그 공을 쫓아 튀지 않는다', () => {
  // 공이 한 칸 굴러 앞 공에 막히고, 곧바로 또 밀면 둘이 눈사람이 된다.
  const level = createLevel(7, 1);
  for (const [col, type, size] of [[0, 'player', 2], [1, 'snowball', 1], [3, 'snowball', 1], [5, 'wall', 100]]) level.objects[0][col] = { type, size, isMelting: false, createdAt: 0 };
  const halves = 2 * halfWidth({ type: 'snowball', size: 1 });
  let hits = 0;
  playOn({ level, code: '이어 차기' }, ['right', 'right', 'right', 'right'], ({ level: before, result, plan, played, now, turn, code }) => {
    checkTurn(before, result, plan, played, code, now);
    checkJoint(before, plan, played, now, code);
    const { x, step } = played.tracks.get('player:0:0');
    const fastest = Math.max(...x.slice(1).map((value, k) => Math.abs(value - x[k]) / step));
    assert.ok(fastest < 2.6, `플레이어가 튄다(틱당 ${fastest.toFixed(1)}칸): 턴 ${turn}`);
    if (turn !== 2) return;
    const [ball, mate] = ['snowball:0:1', 'snowball:0:3'].map((id) => played.tracks.get(id));
    const merge = played.moments.find(({ kind }) => kind === 'merge');
    for (let t = 0; t < merge.at; t += 0.05) {
      const deep = halves - (placeAt(mate, t).x - placeAt(ball, t).x);
      assert.ok(deep < 0.16, `앞 공 속으로 파고든다(${deep.toFixed(2)}칸): ${t.toFixed(2)}틱`);
    }
    hits = played.moments.filter(({ kind, at }) => kind === 'hit' && at < merge.at).length;
  });
  assert.ok(hits > 0, '앞 턴에 날던 공이 부딪히지 않는다');
});

test('부딪힌 공은 멈칫하지 않고 곧바로 튕긴다', () => {
  const level = createLevel(5, 1);
  for (const [col, type, size] of [[0, 'player', 2], [1, 'snowball', 1], [4, 'wall', 100]]) level.objects[0][col] = { type, size, isMelting: false, createdAt: 0 };
  playOn({ level, code: '벽에 차기' }, ['right'], ({ played }) => {
    const { x, step } = played.tracks.get('snowball:0:1');
    const crash = played.moments.find(({ kind }) => kind === 'crash').at;
    const kick = played.moments.find(({ kind }) => kind === 'kick').at;
    assert.ok(crash - kick < 2.36 * 0.62, `걸음보다 훨씬 빨리 굴러간다: ${(crash - kick).toFixed(2)}틱`);
    const top = x.indexOf(Math.max(...x));
    assert.ok(top * step - crash < 0.2, `닿은 뒤 ${(top * step - crash).toFixed(2)}틱이나 붙어 있다`);
    const left = [0.3, 0.6, 1.1].map((after) => (x[Math.min(x.length - 1, top + Math.round(after / step))] - x.at(-1)) / (x[top] - x.at(-1)));
    assert.ok(left[0] < 0.72 && left[1] < 0.35 && left[2] < 0.05, `튕긴 직후가 빠르고 차차 선다: ${left.map((value) => value.toFixed(2)).join(' ')}`);
  });
});

test('움직임을 몇 개의 점으로 줄여도 원래 길에서 벗어나지 않는다', () => {
  const { random } = dice(5);
  for (let count = 0; count < 60; count++) {
    // 매끄럽다가 가끔 꺾이는 두 값
    const list = [[0], [0]];
    const speed = [0, 0];
    for (let k = 1; k < 160; k++) {
      for (const c of [0, 1]) {
        speed[c] = random() < 0.05 ? random() * 0.08 - 0.04 : speed[c] * 0.98;
        list[c].push(list[c][k - 1] + speed[c]);
      }
    }
    const slack = [0.003, 0.02];
    const kept = corners(list, slack);
    assert.equal(kept[0], 0);
    assert.equal(kept.at(-1), 159);
    assert.ok(kept.length < 90, `${kept.length}개`);
    for (let i = 1; i < kept.length; i++) {
      for (let k = kept[i - 1]; k <= kept[i]; k++) {
        for (const c of [0, 1]) {
          const [a, b] = [kept[i - 1], kept[i]];
          const drawn = list[c][a] + ((list[c][b] - list[c][a]) * (k - a)) / (b - a);
          assert.ok(Math.abs(drawn - list[c][k]) <= slack[c] + 1e-9);
        }
      }
    }
  }
});

// ── 턴 연출 재생 줄(useTurnPlayback.ts) ──

/** 시계를 손으로 돌리는 줄. `log` 에는 보인 판과 그때(ms)가 쌓인다. */
function handQueue(speed = 1) {
  const real = { now: performance.now, setTimeout, clearTimeout };
  const timers = new Map();
  let now = 1000;
  let made = 0;
  performance.now = () => now;
  globalThis.setTimeout = (fn, ms = 0) => { made += 1; timers.set(made, { at: now + ms, fn }); return made; };
  globalThis.clearTimeout = (id) => timers.delete(id);
  const log = [];
  const state = { busy: false, tickMs: null, since: {} };
  const queue = new TurnQueue({
    show: ({ display, cue }) => { log.push([display, now - 1000]); state.since[display] = cue?.since && cue.since - 1000; },
    pace: (tickMs) => { state.tickMs = tickMs; },
    busy: (busy) => { state.busy = busy; },
  }, speed);
  const run = (ms) => {
    const until = now + ms;
    for (;;) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > until) break;
      timers.delete(next[0]);
      now = Math.max(now, next[1].at);
      next[1].fn();
    }
    now = until;
  };
  const close = () => { performance.now = real.now; globalThis.setTimeout = real.setTimeout; globalThis.clearTimeout = real.clearTimeout; };
  return { queue, log, state, run, close };
}
/** 두 틱에 걸쳐 판 셋을 보이는 턴. */
const turnOf = (name) => ({ steps: [0, 0.5, 1.5].map((at, k) => ({ display: `${name}${k}`, cue: {}, at })), end: 2 });

test('재생 줄은 판마다 제때 보이고, 턴이 끝나면 다음 턴을 잇는다', () => {
  const { queue, log, state, run, close } = handQueue();
  try {
    queue.enqueue(turnOf('a'));
    assert.deepEqual(log, [['a0', 0]], '누르는 순간 시작한다');
    assert.equal(queue.pending, 1);
    run(1000);
    assert.deepEqual(log, [['a0', 0], ['a1', 75], ['a2', 225]]);
    assert.equal(queue.pending, 0);
    assert.equal(state.busy, false);
    // 판이 하나뿐인 턴(대기 · 막힘 · 연출 끔)은 바로 끝난다.
    queue.enqueue(atOnce('b'));
    assert.deepEqual(log.at(-1), ['b', 1000]);
    assert.equal(queue.pending, 0);
  } finally { close(); }
});

test('앞 턴이 끝나자마자 이어진 턴은 끝난 그때 시작한 것으로 친다: 판정이 늦은 만큼 걸음이 끊기지 않는다', () => {
  const { queue, log, state, run, close } = handQueue();
  try {
    queue.enqueue(turnOf('a'));
    run(320); // 300ms 에 끝났다
    queue.enqueue(turnOf('b'));
    run(380); // b 는 300 → 600ms, 100ms 를 쉰다
    queue.enqueue(turnOf('c'));
    run(400);
    assert.deepEqual(log.filter(([name]) => name[0] !== 'a'), [['b0', 320], ['b1', 375], ['b2', 525], ['c0', 700], ['c1', 775], ['c2', 925]]);
    assert.deepEqual([state.since.a0, state.since.b0, state.since.b1, state.since.c0], [undefined, 300, undefined, undefined]);
    // 막힌 턴은 움직임이 없었다: 이어지는 것이 아니다.
    queue.enqueue(atOnce('d', {}));
    run(20);
    queue.enqueue(turnOf('e'));
    assert.equal(state.since.e0, undefined);
  } finally { close(); }
});

test('밀린 입력은 버리지 않고 빨리 따라잡는다. 너무 많이 밀리면 오래된 턴부터 끝 판만 보인다', () => {
  const { queue, log, run, close } = handQueue();
  try {
    queue.enqueue(turnOf('a'));
    run(30);
    for (const name of ['b', 'c']) queue.enqueue(turnOf(name));
    run(2000);
    assert.deepEqual(log.map(([name]) => name), ['a0', 'a1', 'a2', 'b0', 'b1', 'b2', 'c0', 'c1', 'c2'], '모든 판이 차례로 지나간다');
    const when = Object.fromEntries(log);
    assert.ok(when.b0 < 180, `두 턴이 밀려 a 가 빨리 끝난다(${when.b0}ms)`);
    assert.ok(when.c0 - when.b0 < 300 && when.c0 - when.b0 > 100, `한 턴이 밀리면 1.9배(${when.c0 - when.b0}ms)`);
    log.length = 0;
    for (const name of 'defghij') queue.enqueue(turnOf(name));
    run(3000);
    const names = log.map(([name]) => name);
    assert.deepEqual(names.slice(0, 5), ['d0', 'd1', 'd2', 'e2', 'f2'], '넷보다 많이 밀린 만큼은 끝 판만');
    assert.equal(names.at(-1), 'j2');
    assert.ok(['g', 'h', 'i', 'j'].every((name) => [0, 1, 2].every((k) => names.includes(`${name}${k}`))), names.join(' '));
  } finally { close(); }
});

test('재생 줄을 비우면 멈추고, 속도를 바꾸면 흐른 만큼은 그대로 두고 빨라진다', () => {
  const { queue, log, state, run, close } = handQueue();
  try {
    queue.enqueue(turnOf('a'));
    run(150); // 한 틱
    queue.setSpeed(2);
    assert.equal(state.tickMs, 75);
    run(1000);
    assert.deepEqual(log.at(-1), ['a2', 187.5]);
    queue.enqueue(turnOf('b'));
    queue.enqueue(turnOf('c'));
    assert.equal(queue.clear().display, 'c2', '보이지 못한 마지막 판');
    run(1000);
    assert.equal(log.at(-1)[0], 'b0');
    assert.equal(queue.pending, 0);
    assert.equal(queue.clear(), null);
  } finally { close(); }
});

test('재생할 판: 턴이 시작할 때의 판에서 시작해 룰이 끝낸 판으로 끝난다', () => {
  const chance = dice(77);
  for (let count = 0; count < 200; count++) {
    const { level, dir, code } = randomPush(chance, true);
    const result = executeTurn(level, dir);
    const { steps, end } = playbackOf(level, dir, result, (shown, last) => ({ shown, last }));
    assert.equal(steps.at(-1).display.shown, result.level, code);
    assert.equal(steps.filter(({ display }) => display.last).length, 1);
    assert.ok(steps[0].cue.plan, '움직임은 첫 판에 걸린다');
    if (result.frames.length) assert.equal(steps[0].display.shown, level, '첫 판은 아직 그대로다');
    assert.ok(steps.every(({ at }) => at <= end + 1e-9), code);
    const wait = playbackOf(level, 'wait', { frames: [], level: result.level }, (shown) => shown);
    assert.equal(wait.steps.length, 1);
    assert.equal(wait.steps[0].cue.plan, undefined);
  }
});

/** Everything that can stand in a cell. */
const THINGS = [
  ...[1, 2].map((size) => ({ type: 'snowball', size })),
  ...['snowman', 'player'].flatMap((type) => [1, 2, 3].flatMap((size) => (
    [undefined, 'chiikawa', 'hachiware', 'usagi'].map((skin) => ({ type, size, skin }))))),
  { type: 'block', size: 1 },
  ...['up', 'down', 'left', 'right'].map((laserDirection) => ({ type: 'laser', size: 1, laserDirection })),
  ...[1, 2, 3, 4].map((treeHeight) => ({ type: 'tree', size: 100, treeHeight })),
];

// ── 색 벽(2026-12-29 사용자 결정): 솟는 것은 벽뿐이다. 칸에 놓인 것은 움직이지도 크기가 바뀌지도 않고, 벽이 솟든 내려가든 구멍 안에 다 들어간다 ──
test('색 벽 칸에 설 수 있는 것은 모두 벽의 구멍 안에 들어가고, 벽 밖에서와 크기가 같다', () => {
  const { HIGH, MAKE_ROOM, RIM, T, R, B, L } = terrain;
  for (let arch = 0; arch < 16; arch++) {
    const room = (side) => (arch & side ? MAKE_ROOM[side] : 0);
    const thick = [(RIM * (40 - room(T) - room(B))) / 40, (RIM * (40 - room(L) - room(R))) / 40];
    // 내려간 벽의 위쪽 변과 솟은 벽의 아래쪽 변이 가장 안쪽까지 온다.
    const [above, below] = [room(T) + thick[0], room(B) + thick[0] + HIGH];
    const beside = Math.max(room(L), room(R)) + thick[1];
    for (const thing of THINGS) {
      const name = `${thing.type} ${thing.skin ?? thing.treeHeight ?? thing.laserDirection ?? ''} ${thing.size} · 아치 ${arch}`;
      const foot = footLine(thing, true) * 40; // 칸 한가운데에 서므로 머리 위에도 이만큼 남는다
      assert.ok(foot >= above && foot >= below, `${name}: 위아래로 ${foot.toFixed(2)} 남는데 ${Math.max(above, below).toFixed(2)} 이 있어야 한다`);
      assert.ok((0.5 - halfWidth(thing)) * 40 >= beside, `${name}: 옆으로 넘친다`);
      if (thing.type !== 'tree') assert.equal(footLine(thing), footLine(thing, true), name);
    }
  }
});

// ── 버튼(2026-12-29 팀 요청): 무게를 알려 주는 테두리가 위에 선 물체에 가려지지 않는다 ──
/** Points along an svg path of straight lines and small arcs against the clock (board/groove.ts, plateShape.ts), and its length. */
function walk(path) {
  const points = [];
  let long = 0;
  let from;
  let start;
  for (const [, letter, rest] of path.matchAll(/([MLAZ])([^MLAZ]*)/g)) {
    const n = rest.trim().split(/\s+/).filter(Boolean).map(Number);
    if (letter === 'M') { from = start = n; continue; }
    const to = letter === 'A' ? n.slice(5) : letter === 'L' ? n : start;
    let at = (t) => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    if (letter === 'A') {
      const [r, ry] = n;
      const k = r / ry; // 세로를 늘려 원으로 본다
      const [dx, dy] = [to[0] - from[0], (to[1] - from[1]) * k];
      const d = Math.hypot(dx, dy);
      const h = Math.sqrt(Math.max(0, r * r - (d * d) / 4)) / d;
      const [cx, cy] = [(from[0] + to[0]) / 2 + dy * h, ((from[1] + to[1]) * k) / 2 - dx * h];
      const a = Math.atan2(from[1] * k - cy, from[0] - cx);
      let turn = a - Math.atan2(to[1] * k - cy, to[0] - cx);
      if (turn <= 0) turn += 2 * Math.PI;
      at = (t) => [cx + r * Math.cos(a - turn * t), (cy + r * Math.sin(a - turn * t)) / k];
    }
    for (let i = 1; i <= 200; i++) {
      const [p, q] = [at((i - 1) / 200), at(i / 200)];
      const step = Math.hypot(q[0] - p[0], q[1] - p[1]);
      long += step;
      points.push({ x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, step });
    }
    from = to;
  }
  return { points, long };
}

test('버튼 위에 무엇이 서도 테두리의 조각은 저마다 절반 넘게(밑받침이 넓은 레이저는 1/3 넘게) 보인다', () => {
  for (const round of [true, false]) for (const need of [1, 2, 3]) for (const path of lampPaths(FULL, round, need)) {
    const { points, long } = walk(path);
    for (const thing of THINGS.filter(({ type }) => type !== 'tree')) {
      const [half, foot] = [halfWidth(thing) * 40, footLine(thing) * 40];
      // 눈으로 된 몸은 둥글고, 상자와 레이저는 네모로 친다.
      const hides = ({ x, y }) => (['block', 'laser'].includes(thing.type)
        ? Math.abs(x - 20) < half && Math.abs(y - 20) < 20 - foot
        : ((x - 20) / half) ** 2 + ((y - 20) / (20 - foot)) ** 2 < 1);
      const seen = points.reduce((sum, point) => sum + (hides(point) ? 0 : point.step), 0) / long;
      assert.ok(seen > (thing.type === 'laser' ? 1 / 3 : 0.5), `${round ? '목적지' : '네모'} 버튼 ${need} 조각 위 ${thing.type} ${thing.skin ?? thing.laserDirection ?? ''} ${thing.size}: ${(seen * 100).toFixed(0)}% 만 보인다`);
    }
  }
});

test('버튼은 어느 자리에서나 가로세로가 같고, 테두리는 길이가 똑같은 조각으로 나뉜다', () => {
  const places = [{}, { isYellowWall: true }, { isRowArch: true }, { isColumnArch: true }, ...['tl', 'tr', 'bl', 'br'].map((triangle) => ({ triangle }))];
  for (const place of places) for (let arch = 0; arch < 16; arch++) for (const round of [true, false]) {
    const face = plateFace(place, arch);
    const ratio = (face.right - face.left) / (face.bottom - face.top);
    assert.ok(ratio > 0.99 && ratio < 1.06, `${JSON.stringify(place)} 아치 ${arch}: 가로가 세로의 ${ratio.toFixed(2)} 배`);
    for (const need of [2, 3]) {
      const pieces = lampPaths(face, round, need).map((path) => walk(path).long);
      assert.equal(pieces.length, need);
      assert.ok(Math.max(...pieces) - Math.min(...pieces) < 0.1 && pieces[0] > 5, `${JSON.stringify(place)} 아치 ${arch}: ${pieces.map((n) => n.toFixed(2))}`);
    }
  }
});

test('색 벽 칸의 버튼은 벽이 솟든 내려가든 구멍 안에 있고, 테두리가 가려질 만큼 좁은 칸에서는 꼬리표가 조각까지 보인다', () => {
  const { HIGH, MAKE_ROOM, RIM, T, R, B, L } = terrain;
  for (let arch = 0; arch < 16; arch++) {
    const room = (side) => (arch & side ? MAKE_ROOM[side] : 0);
    const thick = [(RIM * (40 - room(T) - room(B))) / 40, (RIM * (40 - room(L) - room(R))) / 40];
    for (const wall of ['isYellowWall', 'isRedWall']) {
      const face = plateFace({ [wall]: true }, arch);
      const gaps = [face.top - room(T) - thick[0], 40 - face.bottom - measures(face).thick - room(B) - thick[0] - HIGH, face.left - room(L) - thick[1], 40 - face.right - room(R) - thick[1]];
      assert.ok(Math.min(...gaps) > 0.5, `아치 ${arch}: ${gaps.map((n) => n.toFixed(2))}`);
      assert.ok(isCramped(face));
    }
    assert.ok(!isCramped(plateFace({}, arch)), `맨바닥, 아치 ${arch}`);
  }
});

test('크기 1 · 2 · 3 은 차례로 커지고, 플레이어와 눈사람은 키가 같으며, 나무는 제 칸 안에 선다', () => {
  assert.ok(bodyTall(2) / bodyTall(1) > 1.12 && bodyTall(3) / bodyTall(2) > 1.12);
  assert.ok(ballWidth(2) / ballWidth(1) > 1.3);
  for (const size of [1, 2, 3]) {
    assert.equal(footLine({ type: 'player', size }), footLine({ type: 'snowman', size }));
    assert.ok(bodyWidth(size) < bodyTall(size) * 0.75, '눈사람은 머리와 몸통이 따로 보일 만큼 갸름하다');
  }
  for (const treeHeight of [1, 2, 3, 4]) {
    assert.ok(footLine({ type: 'tree', size: 100, treeHeight }) + treeTall(treeHeight) <= 1, `나무 ${treeHeight}`);
  }
});

test('솟은 색 벽에 갇힌 몸은 막힌 쪽으로 밀어도 벽 위로 올라타지 않는다', () => {
  const level = board();
  Object.assign(level.tiles[1][1], { isYellowWall: true });
  level.objects[1][1] = { type: 'player', size: 3, isMelting: false, createdAt: 0 };
  for (const dir of ['up', 'down', 'left', 'right']) assert.ok(touchAhead(level, { row: 1, col: 1 }, dir, level.objects[1][1]).reach <= 0.02, dir);
});

test('움직임 코드: 저장된 풀이와 같은 글자만 읽고, 소문자 · 빈칸 · 줄바꿈은 봐준다', () => {
  const read = parseMoveCode(' ud lr\nWm ');
  assert.equal(read.bad, null);
  assert.equal(encodeSolution(read.moves), 'UDLRWM');
  assert.deepEqual(parseMoveCode('  \n'), { moves: [], bad: null });
  assert.deepEqual(parseMoveCode('UD LS R'), { moves: [], bad: { char: 'S', at: 4 } });
});

// ── 위 바는 한 줄(2026-12-31 사용자 요청) ──
/** A bar whose parts are as wide as `widths` says after 0, 1, 2 … steps of shortening. The title shrinks when there is no room. */
function fakeBar(room, widths, { title, slider = true }) {
  const names = new Set();
  const step = () => ['data-tuck', 'data-short', 'data-tight', 'data-spare'].filter((name) => names.has(name)).length;
  class Part {
    constructor(read) { this.read = read; this.classList = { contains: () => false }; }
    get offsetWidth() { return this.read(); }
  }
  const others = () => widths.reduce((sum, list) => sum + list[Math.min(step(), list.length - 1)], 0) + 10 * widths.length;
  const name = new Part(() => Math.max(0, Math.min(title, room - others())));
  name.scrollWidth = title;
  const parts = [name, ...widths.map((list) => new Part(() => list[Math.min(step(), list.length - 1)]))];
  const bar = {
    children: parts, clientWidth: room, step, wraps: () => names.has('data-wrap'),
    querySelector: (what) => (what === '.sim-title' ? name : slider ? {} : null),
    removeAttribute: (key) => names.delete(key), setAttribute: (key) => names.add(key),
    toggleAttribute: (key, on) => (on ? names.add(key) : names.delete(key)),
  };
  const kept = [global.HTMLElement, global.getComputedStyle];
  global.HTMLElement = Part;
  global.getComputedStyle = () => ({ paddingLeft: '0px', paddingRight: '0px', columnGap: '10px', display: 'flex' });
  try { fitBar(bar); } finally { [global.HTMLElement, global.getComputedStyle] = kept; }
  return bar;
}

test('위 바: 한 줄에 다 들어갈 때까지만, 덜 쓰는 것부터 차례로 줄인다', () => {
  const widths = [[80, 80, 80, 40], [900, 600, 450, 300, 200]];
  const steps = [];
  for (let room = 1400; room >= 340; room -= 1) {
    const bar = fakeBar(room, widths, { title: 160 });
    const step = bar.step();
    assert.ok(!bar.wraps(), `폭 ${room}`);
    const used = 20 + widths.reduce((sum, list) => sum + list[Math.min(step, list.length - 1)], 0);
    assert.ok(room - used >= (step < 4 ? 140 : 56), `폭 ${room} 단계 ${step}: 이름 자리 ${room - used}`);
    if (steps.at(-1) !== step) steps.push(step);
  }
  assert.deepEqual(steps, [0, 1, 2, 3, 4], '좁아질수록 한 단계씩');
  assert.ok(fakeBar(300, widths, { title: 160 }).wraps(), '그래도 안 되면 잘리지 않고 두 줄이 된다');
});

test('위 바: 자리가 없어 0 으로 눌린 이름도 센다. 애니메이션을 꺼도 켰을 때의 자리를 친다', () => {
  assert.equal(fakeBar(1000, [[80], [900, 600]], { title: 160 }).step(), 1, '이름이 들어갈 자리가 없으면 줄인다');
  const room = 1170;
  assert.equal(fakeBar(room, [[80], [900, 600]], { title: 160 }).step(), 0);
  assert.equal(fakeBar(room, [[80], [900 - 266, 600]], { title: 160, slider: false }).step(), 0);
  assert.equal(fakeBar(room - 40, [[80], [900 - 266, 600]], { title: 160, slider: false }).step(), fakeBar(room - 40, [[80], [900, 600]], { title: 160 }).step());
});

test('굴러온 공에 맞은 공은 뒤에 선 작은 눈사람에게까지 밀린다(크기가 바뀌어도)', () => {
  for (const size of [1, 2, 3]) {
    const level = createLevel(8, 1);
    const put = (col, type, size) => { level.objects[0][col] = { type, size, isMelting: false, createdAt: 0, motionId: `${type}-${col}` }; };
    put(0, 'player', 2); put(1, 'snowball', 1); put(4, 'snowball', 1); put(5, 'snowman', size); put(6, 'snowman', 3);
    const { links } = planTurn(level, executeTurn(level, 'right').frames, 'right');
    assert.ok(links.some((link) => link.rear.id === 'snowball-4' && !link.front), `크기 ${size}`);
  }
});

let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`  FAIL ${name}`);
    console.log(`       ${String(error && error.message).split('\n').slice(0, 6).join('\n       ')}`);
  }
}
console.log(`\n${tests.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
