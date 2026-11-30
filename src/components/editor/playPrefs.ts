import { DEFAULT_ANIMATION_SPEED, MAX_ANIMATION_SPEED, MIN_ANIMATION_SPEED } from '../../utils/animation';

// 플레이 화면의 이동 애니메이션 설정 — 브라우저에 기억한다(플레이·풀이 녹화가 같이 쓴다).
// 2026-11-30: Baba Is You 같은 조작감을 위해 기본값을 '켜짐'으로 바꿨다(예전엔 꺼짐, 켜야 연출이 보였다).
// 저장소를 못 쓰는 브라우저(비공개 창 등)에서는 기본값으로 돈다.

const KEY = 'snowmen.play.animation.v1';

export interface AnimationPrefs {
  enabled: boolean;
  speed: number;
}

export function loadAnimationPrefs(): AnimationPrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AnimationPrefs>;
      const speed = Number(parsed.speed);
      return {
        enabled: parsed.enabled !== false,
        speed: Number.isFinite(speed) ? Math.min(MAX_ANIMATION_SPEED, Math.max(MIN_ANIMATION_SPEED, speed)) : DEFAULT_ANIMATION_SPEED,
      };
    }
  } catch {
    // 저장소를 못 쓰면 기본값
  }
  return { enabled: true, speed: DEFAULT_ANIMATION_SPEED };
}

export function saveAnimationPrefs(prefs: AnimationPrefs): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // 저장하지 못해도 이번 화면에서는 그대로 쓴다
  }
}
