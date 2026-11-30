# Snowmen Studio — 작업 규칙 (CLAUDE.md)

> Claude Code 가 자동으로 읽는 파일이다. 룰·엔진 결정은 `ENGINE_ALGORITHMS.md`·`bugs/`·`HANDOFF.md` 를 따른다.
> 로컬 `AGENTS.md` 는 `.gitignore` 대상이라 공유되지 않으므로, 팀 전체가 지켜야 할 규칙은 여기에 둔다.

## 푸시 전 확인 (필수 — 2026-11-30 사용자 지시)

"푸시 즉시 하지 말고 에러 다 확인하고 올려야 해." 고친 뒤 바로 푸시하지 않는다. `main` 직접 푸시도 포함해,
푸시 전에 아래를 모두 돌려 **에러가 0** 인지 확인한다(`package.json` 스크립트 그대로).

0. 최신 받기: 작업을 시작하기 전과 푸시 직전에 **반드시 `git fetch origin main` 후 최신 `main` 을 내 브랜치에 받는다**(`git pull`/`git merge origin/main`). 받은 뒤에 아래 확인을 다시 돌린다 — 받은 코드까지 포함해 에러가 0 이어야 한다.
1. 의존성: `npm ci`
2. 타입 검사: `npx tsc -b`
3. 린트: `npm run lint` (에러 0. 경고는 새로 늘리지 않는다)
4. 빌드: `npm run build`
5. 전체 테스트: `npm run test:engine` · `npm run test:nav` · `npm run test:design` · `npm run test:clears` · `npm run test:music`
6. 동작 확인: 화면·연출·플레이·에디터를 바꿨으면 `npm run dev`(또는 `npm run preview`)로 실제로 띄워 바뀐 화면을 직접 확인한다.

하나라도 실패했거나 확인하지 못한 항목(화면 확인을 못 함, 도구가 없음 등)이 있으면 **푸시하지 말고 사용자에게 먼저 알린다.**
내 변경 전부터 `main` 에 있던 에러도 숨기지 말고 함께 보고한다.

엔진(`src/engine/`) 룰을 바꿨다면 snowmen_adventure 의 JS·GDScript 포트와 골든도 같은 규칙으로 확인한다
(그쪽 `AGENTS.md` 'Before Every Push').
