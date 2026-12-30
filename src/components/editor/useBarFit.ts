import { useCallback, useLayoutEffect, useRef } from 'react';

// 판 위의 바는 한 줄이다(2026-12-31 사용자 요청). 브라우저를 확대하거나 맵 이름·스텝 수가 길어 다 들어가지 않으면, 자리를 재서
// 덜 쓰는 것부터 차례로 줄인다. 무엇이 어떻게 줄어드는지는 Simulator.css 의 같은 이름이 정한다. 휴대폰 폭은 CSS 의 @media 가 맡는다.
//   data-tuck   애니메이션 설정은 ⋯ 안으로
//   data-short  단추의 글자를 줄인다(그림만, 또는 단축키 표시 없이)
//   data-tight  간격을 좁히고 마지막 움직임을 뺀다
//   data-spare  판 옆에 똑같은 단추가 있는 것을 뺀다
const STEPS = ['data-tuck', 'data-short', 'data-tight', 'data-spare'];

/** A long title may be cut off, but this much of it stays, and at the last step at least so much. */
const TITLE = 140;
const TITLE_LEAST = 56;
/** The place of the slider for the animation speed, which is only there while the animation is on. */
const SLIDER = 266;

/** The things that stand in a row in the bar. */
function inRow(bar: HTMLElement): HTMLElement[] {
  const all = [...bar.children].flatMap((child) => (child.classList.contains('sim-options') ? [...child.children] : [child]));
  // 폭으로 가리면 안 된다: 자리가 없어 0 으로 눌린 이름도 세어야 한다.
  return all.filter((child): child is HTMLElement => child instanceof HTMLElement && getComputedStyle(child).display !== 'none');
}

export function fitBar(bar: HTMLElement): void {
  bar.removeAttribute('data-wrap');
  const title = bar.querySelector<HTMLElement>('.sim-title');
  for (let step = 0; step <= STEPS.length; step++) {
    STEPS.forEach((name, i) => bar.toggleAttribute(name, i < step));
    const style = getComputedStyle(bar);
    const px = (value: string) => parseFloat(value) || 0;
    const things = inRow(bar);
    let need = px(style.paddingLeft) + px(style.paddingRight) + px(style.columnGap) * (things.length - 1) + 2;
    for (const thing of things) {
      need += thing === title ? Math.min(title.scrollWidth, step < STEPS.length ? TITLE : TITLE_LEAST) : thing.offsetWidth;
    }
    // 애니메이션을 켜면 속도 슬라이더가 생긴다. 그때 설정이 누르던 손 밑에서 ⋯ 안으로 옮겨 가지 않게, 꺼져 있어도 그 자리를 친다.
    if (step === 0 && !bar.querySelector('.sim-animation-speed')) need += SLIDER;
    if (need <= bar.clientWidth) return;
  }
  bar.setAttribute('data-wrap', ''); // 그래도 안 되면 잘리는 것보다 두 줄이 낫다
}

/** Keeps the bar in one row. `content` names everything in it that can change its length. */
export function useBarFit(content: string): (bar: HTMLElement | null) => (() => void) | undefined {
  const barRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => { if (barRef.current) fitBar(barRef.current); }, [content]);
  return useCallback((bar) => {
    barRef.current = bar;
    if (!bar) return undefined;
    const fit = () => fitBar(bar);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(bar);
    document.fonts?.addEventListener('loadingdone', fit); // 글꼴이 늦게 오면 글자 폭이 달라진다
    return () => {
      watch.disconnect();
      document.fonts?.removeEventListener('loadingdone', fit);
      barRef.current = null;
    };
  }, []);
}
