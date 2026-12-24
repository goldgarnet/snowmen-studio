import { useState } from 'react';
import { GROUP_COLOR_COUNT, GROUP_COLOR_NAMES, type GroupColors, type GroupKind } from '../../utils/buttonGroups';
import { GROUP_PALETTES } from './groupPalette';

interface GroupPickerProps {
  kind: GroupKind;
  groups: GroupColors;
  active: number;
  count: { buttons: number; walls: number };
  onSelect: (color: number) => void;
  onAdd: () => void;
  onRecolor: (color: number) => void;
  onRemove: () => void;
}

/** The AND or OR groups of a map: pick one to paint, add one, or change its color. */
export default function GroupPicker({ kind, groups, active, count, onSelect, onAdd, onRecolor, onRemove }: GroupPickerProps) {
  const [picking, setPicking] = useState(false);
  const taken = [...groups.and, ...groups.or];
  const full = taken.length >= GROUP_COLOR_COUNT;
  const rule = kind === 'and' ? 'AND' : 'OR';
  const swatch = (color: number) => {
    const { fill, edge } = GROUP_PALETTES[color].wall;
    return (
      <svg className="group-swatch" viewBox="0 0 24 24" aria-hidden="true">
        {kind === 'and'
          ? <circle cx="12" cy="12" r="9.5" fill={fill} stroke={edge} strokeWidth="2" />
          : <path d="M7 3h10l5 9-5 9H7l-5-9Z" fill={fill} stroke={edge} strokeWidth="2" strokeLinejoin="round" />}
      </svg>
    );
  };
  return (
    <>
      <div className="group-picker">
        <div className="group-chips" role="group" aria-label={`${rule} 그룹`}>
          {groups[kind].map((color) => (
            <button key={color} type="button" className={color === active ? 'active' : ''} aria-pressed={color === active}
              aria-label={`${GROUP_COLOR_NAMES[color]} ${rule} 그룹`} title={`${GROUP_COLOR_NAMES[color]} 그룹`}
              onClick={() => onSelect(color)}>{swatch(color)}</button>
          ))}
          <button type="button" className="group-add" onClick={onAdd} disabled={full} aria-label="새 그룹"
            title={full ? `그룹은 AND와 OR을 합쳐 ${GROUP_COLOR_COUNT}개까지입니다` : '새 색 그룹 추가'}>+</button>
        </div>
        <div className="group-info">
          <span>{GROUP_COLOR_NAMES[active]} · 버튼 {count.buttons} 벽 {count.walls}</span>
          <span className="group-actions">
            <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}>색 바꾸기</button>
            {count.buttons + count.walls === 0 && groups[kind].length > 1 && (
              <button type="button" onClick={onRemove}>삭제</button>
            )}
          </span>
        </div>
      </div>
      {picking && (
        <div className="group-colors" role="group" aria-label={`${GROUP_COLOR_NAMES[active]} ${rule} 그룹의 색`}>
          {GROUP_COLOR_NAMES.map((name, color) => {
            const other = color !== active && taken.includes(color);
            return (
              <button key={name} type="button" className={color === active ? 'active' : ''} aria-pressed={color === active}
                aria-label={other ? `${name} (다른 그룹과 색을 맞바꿈)` : name}
                title={other ? `${name} — 쓰고 있는 그룹과 색을 맞바꿉니다` : name}
                onClick={() => { onRecolor(color); setPicking(false); }}>
                {swatch(color)}{other && <span className="group-swap" aria-hidden="true">⇄</span>}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
