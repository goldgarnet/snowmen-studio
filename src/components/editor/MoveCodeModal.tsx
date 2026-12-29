import { useState } from 'react';
import { copyText } from '../../lib/copyText';
import { useEscapeKey } from '../../lib/useEscapeKey';
import { encodeSolution, parseMoveCode, type SolutionMove } from '../../utils/solution';

interface MoveCodeModalProps {
  /** 지금까지 둔 수. */
  moves: SolutionMove[];
  soulEnabled: boolean;
  /** 처음 판부터 이 수들을 차례로 둔다. */
  onPlay: (moves: SolutionMove[]) => void;
  onClose: () => void;
}

/** 지금까지의 움직임을 글자로 복사하고, 붙여넣은 글자를 처음 판부터 재생한다. */
export default function MoveCodeModal({ moves, soulEnabled, onPlay, onClose }: MoveCodeModalProps) {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);
  useEscapeKey(onClose);

  const code = encodeSolution(moves);
  const parsed = parseMoveCode(text);
  const problem = parsed.bad
    ? `${parsed.bad.at}번째 글자 ‘${parsed.bad.char}’는 움직임이 아니에요.`
    : !soulEnabled && parsed.moves.includes('soul')
      ? '이 맵에서는 영혼 이동(M)을 쓸 수 없어요.'
      : null;

  const copy = async () => {
    try {
      await copyText(code);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal move-code" role="dialog" aria-label="움직임 코드" onClick={(event) => event.stopPropagation()}>
        <h3 className="modal-title">움직임 코드</h3>
        <p className="move-code-key">U 위 · D 아래 · L 왼쪽 · R 오른쪽 · W 대기{soulEnabled && ' · M 영혼 이동'}</p>

        <div className="move-code-head">
          <span className="field-label">지금까지 둔 움직임 ({moves.length})</span>
          <button className="btn btn-sm" onClick={copy} disabled={!code}>
            {copied === 'done' ? '복사했어요' : copied === 'failed' ? '복사하지 못했어요' : '복사'}
          </button>
        </div>
        <div className="move-code-now">{code || '아직 움직이지 않았어요.'}</div>

        <label className="field-label" htmlFor="move-code-input">붙여넣어 재생하기</label>
        <textarea
          id="move-code-input"
          className="field-textarea code-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="예: RRULLD"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <p className={`move-code-note ${problem ? 'is-bad' : ''}`} role={problem ? 'alert' : undefined}>
          {problem ?? `처음 판부터 재생해요.${moves.length > 0 ? ' 지금까지 둔 움직임은 지워져요.' : ''}`}
        </p>

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>닫기</button>
          <button className="btn btn-primary" onClick={() => onPlay(parsed.moves)} disabled={!!problem || parsed.moves.length === 0}>
            {parsed.moves.length > 0 && !problem ? `${parsed.moves.length}개 재생` : '재생'}
          </button>
        </div>
      </div>
    </div>
  );
}
