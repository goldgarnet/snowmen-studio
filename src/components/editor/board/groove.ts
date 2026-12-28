// 네모 테두리를 따라 도는 홈: 버튼(Plate.tsx)과 색 벽(ColorWall.tsx)의 등은 모두 이 길을 길이가 똑같은 조각으로 나눈 것이다.

const at = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;

/** The border of a rounded rectangle, against the clock from the middle of its upper side, as `count` pieces of one length. */
export function groove(x0: number, y0: number, x1: number, y1: number, bend: number, count: number, gap: number): string[] {
  const half = (x1 - x0) / 2 - bend;
  const tall = y1 - y0 - 2 * bend;
  const curve = (Math.PI / 2) * bend;
  const mid = (x0 + x1) / 2;
  const way: { long: number; from: [number, number]; go?: [number, number]; turn?: number }[] = [
    { long: half, from: [mid, y0], go: [-1, 0] },
    { long: curve, from: [x0 + bend, y0 + bend], turn: 90 },
    { long: tall, from: [x0, y0 + bend], go: [0, 1] },
    { long: curve, from: [x0 + bend, y1 - bend], turn: 180 },
    { long: 2 * half, from: [x0 + bend, y1], go: [1, 0] },
    { long: curve, from: [x1 - bend, y1 - bend], turn: 270 },
    { long: tall, from: [x1, y1 - bend], go: [0, -1] },
    { long: curve, from: [x1 - bend, y0 + bend], turn: 0 },
    { long: half, from: [x1 - bend, y0], go: [-1, 0] },
  ];
  const share = way.reduce((sum, { long }) => sum + long, 0) / count;
  return Array.from({ length: count }, (_, i) => {
    const [start, end] = count === 1 ? [0, share] : [i * share + gap / 2, (i + 1) * share - gap / 2];
    let path = '';
    let passed = 0;
    for (const { long, from: [x, y], go, turn = 0 } of way) {
      const a = Math.max(0, start - passed);
      const b = Math.min(long, end - passed);
      passed += long;
      if (b <= a) continue;
      const point = (d: number) => {
        if (go) return at(x + go[0] * d, y + go[1] * d);
        const angle = ((turn + (d / curve) * 90) * Math.PI) / 180;
        return at(x + bend * Math.cos(angle), y - bend * Math.sin(angle));
      };
      if (!path) path = `M${point(a)}`;
      path += go ? `L${point(b)}` : `A${bend} ${bend} 0 0 0 ${point(b)}`;
    }
    return count === 1 ? `${path}Z` : path;
  });
}
