import { useImperativeHandle, useState, type Ref } from 'react';
import type { Level } from '../../types';
import { describeCell, type EditorTool, type PaintOptions } from '../../utils/editorPaint';
import { DRAG_TOOLS, EDGE_TOOLS, FILL_HOTKEYS, GROUP_TOOLS, SECTIONS, TOOLS, TOOL_SETTING, hotkeyTitle } from './toolCatalog';
import { ToolPicture } from './ToolPicture';

export interface EditorStatusApi {
  hover: (cell: { row: number; col: number } | null) => void;
}

/**
 * The line under the board: what the mouse does with the selected tool, and what is in the
 * cell under it. It holds the hovered cell itself, so moving the mouse redraws only this line.
 */
export function EditorStatus({ ref, level, tool, options, selected, onHelp }: {
  ref: Ref<EditorStatusApi>;
  level: Level;
  tool: EditorTool;
  options: PaintOptions;
  /** How many cells are selected. */
  selected: number;
  onHelp: () => void;
}) {
  const [cell, setCell] = useState<{ row: number; col: number } | null>(null);
  useImperativeHandle(ref, () => ({ hover: setCell }), []);
  const tile = cell && level.tiles[cell.row]?.[cell.col];

  return (
    <div className="editor-status">
      <span className="status-tool">
        <ToolPicture tool={tool} options={options} size={22} />
        <strong>{TOOLS[tool].name}</strong>
      </span>
      <span className="status-actions">
        {actionsOf(tool, selected).map(([input, effect]) => (
          <span key={input}><kbd>{input}</kbd>{effect}</span>
        ))}
      </span>
      <span className="status-about">{TOOLS[tool].about}</span>
      {cell && tile && (
        <span className="status-cell">
          <b>{cell.row + 1}행 {cell.col + 1}열</b>{describeCell(tile, level.objects[cell.row][cell.col]).join(' · ')}
        </span>
      )}
      <button type="button" className="status-help" onClick={onHelp} title="조작법과 단축키 (?)" aria-label="조작법과 단축키">?</button>
    </div>
  );
}

/** What each mouse action does with this tool. */
function actionsOf(tool: EditorTool, selected: number): [string, string][] {
  if (tool === 'select') {
    return selected > 0
      ? [['끌기', `${selected}칸 옮기기`], ['Ctrl+끌기', '복사'], ['Delete', '비우기'], ['Esc', '선택 풀기']]
      : [['끌기', '칸 고르기'], ['Ctrl+클릭', '하나씩 고르기'], ['Alt+클릭', '그 칸의 도구 집기'], ['우클릭', '지우기']];
  }
  if (EDGE_TOOLS.has(tool)) return [['칸 사이 선 클릭·끌기', '놓기'], ['우클릭', '지우기']];
  const drag = DRAG_TOOLS.has(tool);
  if (tool === 'eraser') return [['클릭·끌기', '맨 위부터 하나씩 지우기']];
  const actions: [string, string][] = [[drag ? '클릭·끌기' : '클릭', '놓기'], ['우클릭', '지우기'], ['Alt+클릭', '집기']];
  if (TOOL_SETTING[tool]) actions.splice(1, 0, ['다시 클릭', `${TOOL_SETTING[tool]} 바뀜`]);
  return actions;
}

const MOUSE_HELP: [string, string][] = [
  ['클릭', '고른 도구로 놓기'],
  ['끌기', '바닥·벽·버튼은 끄는 동안 계속 놓기'],
  ['우클릭 (끌기)', '맨 위에 있는 것부터 하나씩 지우기'],
  ['Alt+클릭 · 휠 클릭 · I', '그 칸에 있는 것과 같은 도구 집기'],
  ['다시 클릭', '삼각 벽·레이저는 방향, 나무는 높이, 버튼은 질량 바꾸기'],
];
const EDIT_HELP: [string, string][] = [
  ['Ctrl+Z', '되돌리기'],
  ['Ctrl+Shift+Z · Ctrl+Y', '다시 실행'],
  ['Esc', '선택·이동 도구로'],
  ['Delete', '고른 칸 비우기'],
  ['?', '이 창 열기'],
];

/** Everything the mouse and the keyboard do in the editor. */
export function EditorHelp({ options, onClose }: { options: PaintOptions; onClose: () => void }) {
  const groups = [
    { title: '도구', tools: ['select', 'eraser'] as EditorTool[] },
    ...SECTIONS,
    { title: '색 버튼과 벽', tools: [...GROUP_TOOLS.and.tools, ...GROUP_TOOLS.or.tools] },
  ];
  const list = (rows: [string, string][]) => rows.map(([input, effect]) => (
    <div className="help-row" key={input}><kbd>{input}</kbd><span>{effect}</span></div>
  ));
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal editor-help" role="dialog" aria-label="조작법과 단축키" onClick={(event) => event.stopPropagation()}>
        <h3>조작법과 단축키</h3>
        <div className="help-columns">
          <section><h4>마우스</h4>{list(MOUSE_HELP)}</section>
          <section><h4>편집</h4>{list(EDIT_HELP)}</section>
        </div>
        <div className="help-tools">
          {groups.map(({ title, tools }) => (
            <section key={title}>
              <h4>{title}</h4>
              {tools.map((tool) => (
                <div className="help-tool" key={tool}>
                  <ToolPicture tool={tool} options={options} size={24} />
                  <span>{TOOLS[tool].name}</span>
                  <kbd>{hotkeyTitle(TOOLS[tool].hotkey)}</kbd>
                </div>
              ))}
              {title === '바닥' && (['cool', 'warm'] as const).map((ground) => (
                <div className="help-tool" key={`fill-${ground}`}>
                  <ToolPicture tool={ground} options={options} size={24} />
                  <span>맵 전체 {TOOLS[ground].name}</span>
                  <kbd>{hotkeyTitle(FILL_HOTKEYS[ground])}</kbd>
                </div>
              ))}
            </section>
          ))}
        </div>
        <div className="modal-buttons"><button type="button" onClick={onClose}>닫기</button></div>
      </div>
    </div>
  );
}
