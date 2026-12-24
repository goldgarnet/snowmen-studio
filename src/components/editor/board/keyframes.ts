/**
 * Which samples are enough to draw a movement with straight lines between them. No sample in between is
 * further than `slack` from its line, in any of the channels. One pass over the samples.
 */
export function corners(channels: readonly (readonly number[])[], slack: readonly number[]): number[] {
  const last = channels[0].length - 1;
  const kept = [0];
  while (kept[kept.length - 1] < last) {
    const from = kept[kept.length - 1];
    // 지금까지의 표본을 모두 `slack` 안에 두는 기울기의 범위. 비면 더는 한 선으로 갈 수 없다.
    const low = channels.map(() => -Infinity);
    const high = channels.map(() => Infinity);
    let reached = from + 1;
    for (let k = from + 1; k <= last; k++) {
      let fits = true;
      let open = true;
      for (let c = 0; c < channels.length; c++) {
        const rise = channels[c][k] - channels[c][from];
        const slope = rise / (k - from);
        if (slope < low[c] || slope > high[c]) fits = false;
        low[c] = Math.max(low[c], (rise - slack[c]) / (k - from));
        high[c] = Math.min(high[c], (rise + slack[c]) / (k - from));
        if (low[c] > high[c]) open = false;
      }
      if (fits) reached = k;
      if (!open) break;
    }
    kept.push(reached);
  }
  return kept;
}
