import { memo, useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { SunDirection, TriangleCorner } from '../../types';
import type { GroupKind } from '../../utils/buttonGroups';
import type { EditorTool, PaintOptions } from '../../utils/editorPaint';
import { FILL_HOTKEYS, GROUP_TOOLS, SECTIONS, TOOLS, TOOL_SETTING, hotkeyLabel, hotkeyTitle } from './toolCatalog';
import { ToolPicture } from './ToolPicture';

export type ToolSettingsPatch = Partial<Pick<PaintOptions, 'treeHeight' | 'laserDirection' | 'mass' | 'corner'>>;

interface ToolPaletteProps {
  tool: EditorTool;
  options: PaintOptions;
  onSelect: (tool: EditorTool) => void;
  onSettings: (patch: ToolSettingsPatch) => void;
  onFill: (ground: 'warm' | 'cool') => void;
  /** The color groups of the AND or the OR rule. */
  renderGroups: (kind: GroupKind) => ReactNode;
}

const COLUMNS = 4;
const PICTURE = 36;
const TIP_DELAY_MS = 260;

/** The editor's left side: every tool as a picture of what it paints. */
export const ToolPalette = memo(function ToolPalette({ tool, options, onSelect, onSettings, onFill, renderGroups }: ToolPaletteProps) {
  const sideRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [tip, setTip] = useState<{ tool: EditorTool; y: number } | null>(null);

  const hideTip = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setTip(null);
  }, []);
  useEffect(() => hideTip, [hideTip]);

  // Explain the tool under the mouse next to the palette. Once one explanation is open, the
  // next tool's opens at once.
  const showTip = (id: EditorTool, event: ReactPointerEvent<HTMLElement>) => {
    const side = sideRef.current;
    if (event.pointerType === 'touch' || !side) return;
    const box = side.getBoundingClientRect();
    const tile = event.currentTarget.getBoundingClientRect();
    const zoom = box.height / side.offsetHeight || 1; // the page is zoomed (index.css)
    const middle = (tile.top + tile.height / 2 - box.top) / zoom;
    const next = { tool: id, y: Math.max(52, Math.min(side.offsetHeight - 52, middle)) };
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setTip(next), tip ? 0 : TIP_DELAY_MS);
  };

  const tile = (id: EditorTool, name = TOOLS[id].name) => (
    <button key={id} type="button" className={`tool-tile ${tool === id ? 'active' : ''}`}
      aria-pressed={tool === id} aria-label={TOOLS[id].name} aria-keyshortcuts={hotkeyTitle(TOOLS[id].hotkey)}
      onClick={() => { hideTip(); onSelect(id); }}
      onPointerEnter={(event) => showTip(id, event)} onPointerLeave={hideTip}>
      <ToolPicture tool={id} options={options} size={PICTURE} />
      <span className="tool-name">{name}</span>
      <kbd className="tool-key" aria-hidden="true">{hotkeyLabel(TOOLS[id].hotkey)}</kbd>
    </button>
  );

  // The selected tool's own settings open right under the row that holds it.
  const rows = (tools: EditorTool[]) => {
    const tiles = tools.map((id) => tile(id));
    const at = TOOL_SETTING[tool] ? tools.indexOf(tool) : -1;
    if (at < 0) return tiles;
    const rowEnd = Math.min(tools.length, (Math.floor(at / COLUMNS) + 1) * COLUMNS);
    return [...tiles.slice(0, rowEnd), <ToolSettings key="settings" tool={tool} options={options} onChange={onSettings} />, ...tiles.slice(rowEnd)];
  };

  return (
    <div className="editor-side" ref={sideRef}>
      <div className="editor-sidebar" onScroll={tip ? hideTip : undefined}>
        <div className="tool-modes">
          {(['select', 'eraser'] as const).map((id) => (
            <button key={id} type="button" className={`tool-mode is-${id} ${tool === id ? 'active' : ''}`}
              aria-pressed={tool === id} aria-keyshortcuts={hotkeyTitle(TOOLS[id].hotkey)}
              onClick={() => { hideTip(); onSelect(id); }}
              onPointerEnter={(event) => showTip(id, event)} onPointerLeave={hideTip}>
              <ToolPicture tool={id} options={options} size={20} />
              <span className="tool-name">{TOOLS[id].name}</span>
              <kbd className="tool-key" aria-hidden="true">{hotkeyLabel(TOOLS[id].hotkey)}</kbd>
            </button>
          ))}
        </div>

        {SECTIONS.map((section, index) => (
          <section className="tool-section" key={section.title}>
            <h3>
              {section.title}
              {index === 0 && (
                <span className="fill-all">
                  맵 전체
                  {(['cool', 'warm'] as const).map((ground) => (
                    <button key={ground} type="button" onClick={() => onFill(ground)}
                      title={`맵 전체를 ${TOOLS[ground].name}으로 채우기 (${hotkeyTitle(FILL_HOTKEYS[ground])}) · 지우개도 이 바닥으로 되돌립니다`}
                      aria-label={`맵 전체를 ${TOOLS[ground].name}으로 채우기`} aria-pressed={options.baseGround === ground}>
                      <ToolPicture tool={ground} options={options} size={18} />채우기
                    </button>
                  ))}
                </span>
              )}
            </h3>
            <div className="tool-grid">{rows(section.tools)}</div>
          </section>
        ))}

        <section className="tool-section">
          <h3>색 버튼과 벽</h3>
          {(['and', 'or'] as const).map((kind) => (
            <div className={`group-card is-${kind}`} key={kind}>
              <div className="group-rule"><b>{kind === 'and' ? 'AND' : 'OR'}</b>{GROUP_TOOLS[kind].rule}</div>
              <div className="tool-grid">
                {GROUP_TOOLS[kind].tools.map((id, index) => tile(id, index === 0 ? '버튼' : '벽'))}
                {renderGroups(kind)}
                {GROUP_TOOLS[kind].tools.includes(tool) && TOOL_SETTING[tool] && (
                  <ToolSettings tool={tool} options={options} onChange={onSettings} />
                )}
              </div>
            </div>
          ))}
        </section>
      </div>

      {tip && (
        <div className="tool-tip" role="tooltip" style={{ top: tip.y }}>
          <ToolPicture tool={tip.tool} options={options} size={tip.tool === 'select' || tip.tool === 'eraser' ? 34 : 56} />
          <div>
            <strong>{TOOLS[tip.tool].name}<kbd>{hotkeyTitle(TOOLS[tip.tool].hotkey)}</kbd></strong>
            <p>{TOOLS[tip.tool].about}</p>
          </div>
        </div>
      )}
    </div>
  );
});

const CORNERS: [TriangleCorner, string][] = [['tl', '왼쪽 위'], ['tr', '오른쪽 위'], ['bl', '왼쪽 아래'], ['br', '오른쪽 아래']];
const DIRECTIONS: [SunDirection, string][] = [['left', '왼쪽으로'], ['right', '오른쪽으로'], ['up', '위로'], ['down', '아래로']];

function ToolSettings({ tool, options, onChange }: {
  tool: EditorTool; options: PaintOptions; onChange: (patch: ToolSettingsPatch) => void;
}) {
  // Each choice is the picture of what it would paint.
  const choice = (patch: ToolSettingsPatch, label: string, active: boolean) => (
    <button key={label} type="button" className={active ? 'active' : ''} aria-pressed={active} aria-label={label} title={label}
      onClick={() => onChange(patch)}>
      <ToolPicture tool={tool} options={{ ...options, ...patch }} size={32} />
    </button>
  );
  const again = `놓은 것을 다시 클릭해도 ${TOOL_SETTING[tool]} 바뀝니다`;
  return (
    <div className="tool-settings">
      {tool === 'triangle' && (
        <div className="tool-choices">{CORNERS.map(([corner, name]) => choice({ corner }, `${name} 모서리`, options.corner === corner))}</div>
      )}
      {tool === 'laser' && (
        <div className="tool-choices">
          {DIRECTIONS.map(([laserDirection, name]) => choice({ laserDirection }, `${name} 쏘기`, options.laserDirection === laserDirection))}
        </div>
      )}
      {(tool === 'keyTile' || tool === 'yellowButton' || tool === 'redButton') && (
        <div className="tool-choices">
          {[1, 2, 3].map((mass) => choice({ mass }, mass === 1 ? '무엇이든 올라가면 눌림' : `크기 ${mass} 이상이 올라가야 눌림`, options.mass === mass))}
          <span className="tool-choice-note">{options.mass === 1 ? '무엇이든 올라가면 눌림' : `크기 ${options.mass} 이상이면 눌림`}</span>
        </div>
      )}
      {tool === 'tree' && (
        <div className="tool-choices">
          <Stepper value={options.treeHeight} min={1} max={31} label="나무 높이" onChange={(treeHeight) => onChange({ treeHeight })} />
          <span className="tool-choice-note">그림자 {Math.floor(options.treeHeight)}칸</span>
        </div>
      )}
      <p>{again}</p>
    </div>
  );
}

/** `− 2 ＋`, with the number itself editable. */
export function Stepper({ value, min, max, label, onChange }: {
  value: number; min: number; max: number; label: string; onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const step = (by: number) => onChange(Math.min(max, Math.max(min, Math.round(value + by))));
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => step(-1)} disabled={value <= min} aria-label={`${label} 줄이기`}>−</button>
      <input type="number" inputMode="numeric" min={min} max={max} aria-label={label} value={draft ?? String(value)}
        onChange={(event) => {
          setDraft(event.target.value);
          const typed = Math.round(Number(event.target.value));
          if (event.target.value !== '' && typed >= min && typed <= max) onChange(typed);
        }}
        onBlur={() => setDraft(null)} />
      <button type="button" onClick={() => step(1)} disabled={value >= max} aria-label={`${label} 늘리기`}>+</button>
    </span>
  );
}
