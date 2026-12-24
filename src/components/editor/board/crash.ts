import { ART } from './assets';
import { play, rand, type Shift } from './motion';
import type { Moment } from './perform';
import { ring, type Spray } from './spray';

// 닿는 순간에 튀는 것: 번쩍임, 흩어지는 눈, 맞은 면에 묻은 눈.
//
// 물체의 움직임과 눌림은 악보(perform.ts)가 이미 정했다. 여기서는 그 순간의 자리·빠르기·무게만 받아 그린다.
// 벽·나무·상자·눈사람은 흔들지 않는다(2026-11-30 사용자 피드백). 대신 위에 얹힌 눈이 부스스 떨어진다.

export interface Stage {
  /** 물체 위 층과, 땅 위 물체 아래 층. */
  layer: HTMLElement;
  ground: HTMLElement;
  spray: Spray;
  /** 칸 한 변(px)과 한 틱(ms). */
  cs: number;
  d: number;
}

export function impact(stage: Stage, moment: Moment): void {
  const { spray, cs, d } = stage;
  const { kind, way, surface, mass } = moment;
  const x = moment.x * cs;
  const y = moment.y * cs;
  const back = { dr: -way.dr, dc: -way.dc };
  const power = (0.55 + 0.45 * mass) * Math.sqrt(Math.min(1.6, Math.max(0.5, moment.speed)));

  switch (kind) {
    case 'step':
      spray.scuff(x, y + 0.36 * cs, back, 4);
      break;
    case 'kick':
      // 위로 찰 때 닿는 곳은 플레이어의 등 뒤다.
      if (way.dr >= 0) spray.smash(x, y, back, 0.55);
      break;
    case 'lean':
      if (surface === 'snow' && way.dr >= 0) spray.smash(x, y, back, 0.35);
      break;
    case 'bump':
      spray.smash(x, y, back, 0.45);
      if (surface === 'solid') sift(stage, x, y, way, 3);
      break;
    case 'hit':
      flash(stage, x, y, power, moment.together ? way : null);
      spray.smash(x, y, back, power);
      break;
    case 'crash':
      if (mass >= 1) flash(stage, x, y, power, null); // 쪼개진 반쪽은 톡 부딪히기만 한다
      spray.smash(x, y, back, power);
      if (surface === 'solid') {
        splat(stage, x, y, way, power);
        sift(stage, x, y, way, Math.round(4 * power));
      }
      break;
    case 'splat':
      // 큰 공은 이제부터 금이 간다: 번쩍임이 그것을 가리지 않게.
      if (mass < 2) flash(stage, x, y, 0.8, null);
      spray.smash(x, y, back, mass < 2 ? 0.6 : 0.3);
      if (surface === 'solid') {
        splat(stage, x, y, way, mass < 2 ? 1.45 : 0.8);
        sift(stage, x, y, way, 5);
      }
      break;
    case 'crack':
      break; // 공 위에 그린다(shards.ts)
    case 'burst':
      if (mass >= 2) {
        // 갈라진 금을 따라 속눈이 부스러지고, 눈안개가 가운데 남아 천천히 퍼진다.
        spray.cleave(x, y, way, moment.together);
      } else {
        spray.burst('chunk', x, y, 12, { speed: 1.2, size: 1.05 });
        spray.puffs(x, y, 11, 1.1);
      }
      break;
    case 'join':
      // 두 반쪽이 부딪쳐 뭉쳐 눈사람으로 선다: 눈은 발밑에서 퍼진다. 몸을 가리면 무엇이 생겼는지 보이지 않는다.
      spray.puffs(x, y + 0.36 * cs, 9, 0.9);
      spray.stars(x, y - 0.1 * cs, 6, ['#ffffff', '#bfe3ff'], 0.9);
      ring(stage.ground, x, y + 0.28 * cs, cs * 1.35, 'rgba(255, 255, 255, 0.95)', d * 3);
      break;
    case 'turn':
      spray.smash(x, y, back, 0.6);
      break;
    case 'fall':
      spray.rim(x + way.dc * 0.35 * cs, y + way.dr * 0.35 * cs, 9, d * 0.7);
      break;
    case 'land':
      spray.puffs(x, y + 0.24 * cs, 6, 0.65);
      break;
    case 'merge':
      break; // 눈사람이 서는 연출이 말해 준다(gridFx build)
  }
}

/** The flash at the point where two things meet; it goes along when they go on together. */
function flash({ layer, cs, d }: Stage, x: number, y: number, power: number, along: Shift | null): void {
  const star = document.createElement('img');
  star.src = ART.hit;
  star.alt = '';
  star.className = 'fx-hit';
  const size = cs * (0.34 + 0.18 * power);
  Object.assign(star.style, { width: `${size}px`, height: `${size}px`, left: `${x - size / 2}px`, top: `${y - size / 2}px` });
  layer.appendChild(star);
  const turn = rand(0, 90);
  const life = along ? 0.7 : 0.9;
  const at = (t: number, spun: number, scale: number) => (
    `translate(${(along?.dc ?? 0) * t * life * cs}px, ${(along?.dr ?? 0) * t * life * cs}px) rotate(${turn + spun}deg) scale(${scale})`
  );
  play(star, [
    { transform: at(0, 0, 0.35), opacity: 1 },
    { transform: at(0.3, 6, 1.08), opacity: 1, offset: 0.3 },
    { transform: at(0.6, 10, 0.92), opacity: 1, offset: 0.6 },
    { transform: at(1, 14, 0.3), opacity: 0 },
  ], { duration: d * life, easing: along ? 'linear' : 'ease-out' })!.onfinish = () => star.remove();
}

/** Snow that stays on the face that was hit. */
function splat({ layer, cs }: Stage, x: number, touchY: number, { dr, dc }: Shift, power: number): void {
  const y = touchY + dr * (dr < 0 ? 0.13 : 0.02) * cs;
  const mark = document.createElement('img');
  mark.src = ART.splat;
  mark.alt = '';
  mark.className = 'fx-splat';
  // 위쪽 벽은 앞면에 퍼진 자국. 옆 벽은 옆면이 보이지 않으니 벽에서 볼록 튀어나온 쪽 절반만 보인다.
  const long = cs * (0.32 + 0.16 * power);
  const w = dc !== 0 ? long * 0.6 : long * 1.2;
  const h = dc !== 0 ? long : long * 0.7;
  Object.assign(mark.style, { width: `${w}px`, height: `${h}px`, left: `${x - w / 2}px`, top: `${y - h / 2}px` });
  if (dc !== 0) mark.style.clipPath = dc > 0 ? 'inset(-10% 50% -10% -20%)' : 'inset(-10% -20% -10% 50%)';
  layer.appendChild(mark);
  const down = dr === 0 ? 0.08 * cs : 0;
  play(mark, [
    { transform: 'scale(0.4)', opacity: 1 },
    { transform: 'scale(1.12, 1.08)', opacity: 1, offset: 0.07 },
    { transform: 'scale(1)', opacity: 1, offset: 0.14 },
    { transform: `translateY(${down * 0.5}px) scale(1)`, opacity: 1, offset: 0.68 },
    { transform: `translateY(${down}px) scale(0.92, 1.04)`, opacity: 0 },
  ], { duration: 1150 })!.onfinish = () => mark.remove();
}

/** Snow comes down from the top of what was hit. The top of a wall below is where it was hit. */
function sift({ spray, cs, d }: Stage, x: number, y: number, { dr, dc }: Shift, count: number): void {
  if (dr <= 0) spray.sift(x + dc * 0.3 * cs, y - (dr < 0 ? 0.28 : 0.36) * cs, cs * 0.5, count, d * 0.15);
}
