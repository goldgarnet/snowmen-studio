import { useState } from 'react';
import { GROUP_COLOR_COUNT, GROUP_COLOR_NAMES, type GroupColors, type GroupKind } from '../../utils/buttonGroups';
import { ButtonIcon } from './GroupIcon';
import { LAMPS } from './board/lamps';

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
  const icon = (color: number, shape: GroupKind | 'swatch') => (shape === 'swatch'
    ? <span className="group-icon swatch" style={{ background: LAMPS.groups[color].face }} aria-hidden="true" />
    : <ButtonIcon kind={shape} color={color} size={19} />
  );
  return (
    <div className="group-picker">
      <div className="group-chips" role="group" aria-label={`${rule} 그룹`}>
        {groups[kind].map((color) => (
          <button key={color} type="button" className={color === active ? 'active' : ''} aria-pressed={color === active}
            aria-label={`${GROUP_COLOR_NAMES[color]} ${rule} 그룹`} title={`${GROUP_COLOR_NAMES[color]} 그룹`}
            onClick={() => onSelect(color)}>{icon(color, kind)}</button>
        ))}
        <button type="button" className="group-add" onClick={onAdd} disabled={full}
          title={full ? `그룹은 AND와 OR을 합쳐 ${GROUP_COLOR_COUNT}개까지입니다` : '새 그룹 (안 쓴 색이 자동으로 정해집니다)'}>+ 그룹</button>
      </div>
      <div className="group-info">
        <span>{GROUP_COLOR_NAMES[active]} · 버튼 {count.buttons} · 벽 {count.walls}</span>
        {count.buttons + count.walls === 0 && groups[kind].length > 1 && (
          <button type="button" onClick={onRemove}>삭제</button>
        )}
        <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}>색 바꾸기</button>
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
                {icon(color, 'swatch')}{other && <span className="group-swap" aria-hidden="true">⇄</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
