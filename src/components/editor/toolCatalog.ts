import type { GroupKind } from '../../utils/buttonGroups';
import type { EditorTool } from '../../utils/editorPaint';

// Names, short explanations, shortcuts and the palette's layout for every editor tool.

export interface Hotkey {
  /** KeyboardEvent.code, so a shortcut works even while a Korean IME is active. */
  code: string;
  label: string;
  shiftKey?: boolean;
}

export interface ToolInfo {
  name: string;
  /** What the thing does in the game, in one or two short sentences. */
  about: string;
  hotkey: Hotkey;
}

const key = (label: string, shiftKey = false, code = `Key${label}`): Hotkey => ({ code, label, shiftKey });

export const TOOLS: Readonly<Record<EditorTool, ToolInfo>> = {
  select: { name: '선택·이동', about: '칸을 끌어서 고르고, 고른 곳을 끌면 옮깁니다.', hotkey: key('`', false, 'Backquote') },
  eraser: { name: '지우개', about: '맨 위에 있는 것부터 하나씩 지웁니다. 다른 도구를 쓸 때는 우클릭이 지우개입니다.', hotkey: key('E') },

  cool: { name: '눈 바닥', about: '눈이 녹지 않는 바닥입니다.', hotkey: key('C') },
  warm: { name: '따뜻한 땅', about: '볕이 들면 이 위의 눈이 한 턴에 한 단계씩 녹습니다.', hotkey: key('H') },
  crackCool: { name: '균열', about: '무엇이든 올라가면 다음 턴에 무너져 구멍이 됩니다.', hotkey: key('D', true) },
  crackWarm: { name: '따뜻한 균열', about: '따뜻한 땅에 난 균열입니다. 올라가면 다음 턴에 무너집니다.', hotkey: key('D') },
  hole: { name: '구멍', about: '들어간 것은 빠져서 사라집니다. 메워지지 않습니다.', hotkey: key('0', false, 'Digit0') },
  flake: { name: '눈꽃', about: '눈으로 된 것이 지나가면 크기가 1 커지고 눈꽃은 사라집니다.', hotkey: key('F') },
  removeGround: { name: '땅 제거', about: '땅을 없애 맵 모양을 만듭니다. 맵 끝처럼 막힙니다.', hotkey: key('X') },
  restoreGround: { name: '땅 복원', about: '없앤 땅을 되살립니다. 이미 있는 칸은 비웁니다.', hotkey: key('X', true) },

  player: { name: '플레이어', about: '크기 2로 시작합니다. 맵에 하나만 둘 수 있습니다.', hotkey: key('P') },
  snowman1: { name: '눈사람 1', about: '눈덩이 1과 1을 쌓은 몸입니다. 영혼이 옮겨 갈 수 있습니다.', hotkey: key('1', true, 'Digit1') },
  snowman2: { name: '눈사람 2', about: '눈덩이 1과 2를 쌓은 몸입니다. 영혼이 옮겨 갈 수 있습니다.', hotkey: key('2', true, 'Digit2') },
  snowman3: { name: '눈사람 3', about: '눈덩이 2와 2를 쌓은 몸입니다. 영혼이 옮겨 갈 수 있습니다.', hotkey: key('3', true, 'Digit3') },
  snowballSmall: { name: '눈덩이 1', about: '나보다 작은 눈덩이는 밀면 부딪힐 때까지 굴러갑니다.', hotkey: key('1', false, 'Digit1') },
  snowballLarge: { name: '눈덩이 2', about: '크기 2로 밀면 한 칸 가고, 크기 3으로 밀면 굴러갑니다.', hotkey: key('2', false, 'Digit2') },

  wall: { name: '벽', about: '지나갈 수도 밀 수도 없습니다.', hotkey: key('W') },
  tree: { name: '나무', about: '벽처럼 막습니다. 그림자를 켠 맵에서는 높이만큼 그늘을 만듭니다.', hotkey: key('T') },
  block: { name: '블록', about: '밀 수 있는 상자입니다. 레이저를 막습니다.', hotkey: key('B') },
  triangle: { name: '삼각 벽', about: '두 변은 막혀 있고, 빗면은 거울입니다. 굴러온 눈덩이가 90° 꺾입니다.', hotkey: key('V') },
  edgeArch1: { name: '아치 1', about: '칸과 칸 사이에 놓습니다. 크기 1까지만 지나갑니다.', hotkey: key('[', false, 'BracketLeft') },
  edgeArch2: { name: '아치 2', about: '칸과 칸 사이에 놓습니다. 크기 2까지만 지나갑니다.', hotkey: key(']', false, 'BracketRight') },
  columnTunnel: { name: '가로 터널', about: '좌우로만 드나듭니다. 크기 1인 눈만 들어갈 수 있습니다.', hotkey: key('G', true) },
  rowTunnel: { name: '세로 터널', about: '위아래로만 드나듭니다. 크기 1인 눈만 들어갈 수 있습니다.', hotkey: key('V', true) },

  goal: { name: '목적지', about: '플레이어가 도착하면 클리어입니다. 맵에 하나만 둘 수 있습니다.', hotkey: key('G') },
  keyTile: { name: '목적지 버튼', about: '목적지 버튼을 모두 눌러야 목적지가 열립니다.', hotkey: key('K') },
  soulSwap: { name: '영혼 발판', about: '한 턴 더 머물면 영혼이 가장 가까운 눈사람으로 옮겨 갑니다.', hotkey: key('S') },
  laser: { name: '레이저', about: '앞으로 빔을 쏩니다. 빔에 닿은 눈은 바로 사라집니다. 밀 수 있습니다.', hotkey: key('L') },

  yellowButton: { name: 'AND 버튼', about: '같은 색 AND 버튼을 모두 누르는 동안 같은 색 벽이 열립니다.', hotkey: key('Y', true) },
  yellowWall: { name: 'AND 벽', about: '같은 색 AND 버튼을 모두 누르는 동안 열립니다.', hotkey: key('Y') },
  redButton: { name: 'OR 버튼', about: '하나만 눌러도 같은 색 벽이 열립니다.', hotkey: key('R', true) },
  redWall: { name: 'OR 벽', about: '같은 색 OR 버튼을 하나라도 누르는 동안 열립니다.', hotkey: key('R') },
};

export const FILL_HOTKEYS: Record<'warm' | 'cool', Hotkey> = { warm: key('H', true), cool: key('C', true) };

export interface ToolSection {
  title: string;
  tools: EditorTool[];
}

/** The palette, top to bottom. The AND/OR tools follow it, each with its color groups. */
export const SECTIONS: readonly ToolSection[] = [
  { title: '바닥', tools: ['cool', 'warm', 'crackCool', 'crackWarm', 'hole', 'flake', 'removeGround', 'restoreGround'] },
  { title: '눈사람과 눈덩이', tools: ['player', 'snowman1', 'snowman2', 'snowman3', 'snowballSmall', 'snowballLarge'] },
  { title: '막는 것', tools: ['wall', 'tree', 'block', 'triangle', 'edgeArch1', 'edgeArch2', 'columnTunnel', 'rowTunnel'] },
  { title: '목적지와 장치', tools: ['goal', 'keyTile', 'soulSwap', 'laser'] },
];

export const GROUP_TOOLS: Record<GroupKind, { rule: string; tools: EditorTool[] }> = {
  and: { rule: '모두 눌러야 열림', tools: ['yellowButton', 'yellowWall'] },
  or: { rule: '하나만 눌러도 열림', tools: ['redButton', 'redWall'] },
};

/** The group a tool paints for, if any. */
export const toolGroupKind = (tool: EditorTool): GroupKind | null => (
  tool === 'yellowButton' || tool === 'yellowWall' ? 'and' : tool === 'redButton' || tool === 'redWall' ? 'or' : null
);

/** Tools that keep painting while the mouse is held down. */
export const DRAG_TOOLS: ReadonlySet<EditorTool> = new Set<EditorTool>([
  'warm', 'cool', 'removeGround', 'restoreGround', 'flake', 'soulSwap', 'keyTile', 'yellowButton', 'yellowWall',
  'redButton', 'redWall', 'hole', 'crackWarm', 'crackCool', 'wall', 'eraser',
]);

// The eraser is intentionally not an edge tool: edge-mode exposes every grid
// edge and would intercept ordinary tile editing near cell borders. Existing
// edge arches remain right-clickable in Grid regardless of the selected tool.
export const EDGE_TOOLS: ReadonlySet<EditorTool> = new Set<EditorTool>(['edgeArch1', 'edgeArch2']);

/** Tools with their own settings, and what clicking a placed one again changes. */
export const TOOL_SETTING: Partial<Record<EditorTool, string>> = {
  triangle: '방향이',
  laser: '방향이',
  tree: '높이가',
  keyTile: '질량이',
  yellowButton: '질량이',
  redButton: '질량이',
};

export function matchesHotkey(event: KeyboardEvent, hotkey: Hotkey): boolean {
  return hotkey.code === event.code
    && Boolean(hotkey.shiftKey) === event.shiftKey
    && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** `⇧D` — for the corner of a tile. */
export const hotkeyLabel = (hotkey: Hotkey): string => `${hotkey.shiftKey ? '⇧' : ''}${hotkey.label}`;
/** `Shift+D` — for text. */
export const hotkeyTitle = (hotkey: Hotkey): string => `${hotkey.shiftKey ? 'Shift+' : ''}${hotkey.label}`;
