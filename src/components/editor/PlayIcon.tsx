import { ART } from './board/assets';

// 플레이 화면 버튼의 그림. 글자 기호(⏸ ▶ …)는 기기마다 이모지로 바뀌어 보인다.
const FILLED = {
  up: 'M12 6.8 18.2 15.6H5.8z',
  down: 'M12 17.2 5.8 8.4h12.4z',
  left: 'M6.8 12 15.6 5.8v12.4z',
  right: 'M17.2 12 8.4 18.2V5.8z',
  pause: 'M7.6 6h2.8v12H7.6zM13.6 6h2.8v12h-2.8z',
  play: 'M8.2 5.8 18 12l-9.8 6.2z',
  prev: 'M16 6v12L7.6 12z',
  next: 'M8 6v12l8.4-6z',
  first: 'M6 6.2h1.6v11.6H6zM18 6.2v11.6L10 12z',
  last: 'M16.4 6.2H18v11.6h-1.6zM6 6.2v11.6l8-5.8z',
};
const STROKED = {
  undo: 'M9 6.5 4.5 11 9 15.5M5 11h8.6a4.4 4.4 0 0 1 0 8.8H10.4',
  reset: 'M19 12.2a7 7 0 1 1-2-5M19.2 3.8v4.4h-4.4',
};

export type PlayIconName = keyof typeof FILLED | keyof typeof STROKED | 'soul';

export default function PlayIcon({ name, size = 18 }: { name: PlayIconName; size?: number }) {
  if (name === 'soul') return <img className="play-icon" src={ART.fairy} alt="" draggable={false} style={{ height: size * 1.25 }} />;
  const filled = name in FILLED;
  return (
    <svg className="play-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={filled ? 1.6 : 2.2} strokeLinejoin="round" strokeLinecap="round">
      <path d={filled ? FILLED[name as keyof typeof FILLED] : STROKED[name as keyof typeof STROKED]} />
    </svg>
  );
}
