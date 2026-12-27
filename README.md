# Snowmen Studio

Snowmen Adventure 팀 내부용 **맵 제작 · 허브** 웹사이트.
기존 눈사람 퍼즐 에디터/시뮬레이터를 그대로 사용하면서, 로그인·맵 저장·공유·피드백·채택 결정 기능을 더했습니다.

## 기능
- **로그인 / 회원가입** — 아이디·비밀번호·이름만. 가입은 `luffy84` 계정의 승인 후 완료. 자동 로그인(세션 유지).
- **맵 제작 탭** — 에디터/시뮬레이터(기존과 동일). 맵을 저장하고 이어서 만들거나, 허브에 올릴 수 있음.
- **맵 허브 탭** — 팀원 맵을 카드로 보고 바로 플레이. 업로드(제작자/맵코드/제목/코멘트/난이도), 피드백 댓글, 채택/보류/반려, 난이도(별 0.5단위) 지정, 채택된 맵만 보기, 전체 백업 내보내기. 내가 올린 맵은 수정/삭제 가능.
- **챕터 음악 탭** — 김정훈 · 황정빈 계정이 챕터(또는 공통 — 타이틀 · 엔딩 등)마다 곡(mp3 등, 한 파일 20MB)을 올리고, 누구나 듣는다. 모든 곡 · 챕터별 보기와 찾기, 각자 만드는 '내 플레이리스트'(담기 · 끌어서 순서 바꾸기 · 빼기). 우측 하단 작은 플레이어는 다른 탭에서도 계속 재생한다: 이전 · 다음, 파형으로 위치 옮기기, 랜덤, 반복(플레이리스트 · 한 곡), 정지, 배속, 소리, 재생 대기열(다음에 재생 · 대기열에 추가).

## 기술 스택
- React 19 + TypeScript + Vite
- Supabase (Postgres DB + Auth) — `@supabase/supabase-js`
- Vercel 배포

## 로컬 실행
```
npm install
cp .env.example .env   # 값 채우기 (Supabase URL / anon key)
npm run dev
```

## 배포
처음 사이트를 띄우는 방법은 **[DEPLOY.md](./DEPLOY.md)** 를 그대로 따라 하세요. (Supabase → GitHub → Vercel)

## 엔진 테스트

엔진 시나리오 테스트는 `npm run test:engine`으로 실행합니다. 새 회귀 테스트 작성 방법과 복사 가능한 템플릿은 **[test/README.md](./test/README.md)**를 참고하세요.
맵 에디터의 칠하기·아치 놓기와 이동 연출은 `npm run test:editor`로 검사합니다.

## URL 경로
- `/` 또는 `/hub` — 맵 허브
- `/editor` — 맵 제작
- `/chapters` — 챕터 구성
- `/music` — 챕터 음악 (모든 곡), `/music?ch=<챕터 id>` — 그 챕터의 곡, `/music?ch=common` — 공통, `/music?pl=<id>` — 내 플레이리스트
- `/maps/:id` — 개별 맵 상세 및 플레이 화면

개별 맵 상세의 **맵 링크 복사** 버튼으로 `/maps/:id` 주소를 복사할 수 있습니다. 비공개 맵은 기존 권한 규칙에 따라 소유자만 열 수 있습니다.

## 구조
```
src/
  engine/            퍼즐 규칙 엔진 (기존 에디터와 동일)
  assets/board/      판 그림 (바닥·벽·버튼·캐릭터)
  utils/             레벨 코드 인코딩/디코딩, 게임 상태
  components/editor/  에디터·시뮬레이터·플레이 뷰
  components/editor/board/  판 그림과 이동 연출 (한 턴 읽기 score.ts → 움직임 perform.ts → 재생 conductor.ts)
  components/studio/  맵 제작 탭
  components/hub/     맵 허브 (카드/상세/업로드/댓글/별점/상태)
  components/music/   챕터 음악 (재생기 · 우측 하단 플레이어 · 곡 표 · 플레이리스트)
  components/auth/    로그인 화면
  api/               Supabase 접근 래퍼
  context/           인증 컨텍스트
supabase/schema.sql  DB 테이블 + 보안 규칙(RLS) + 리뷰 RPC
```

맵의 정본은 **맵 코드(base62 문자열)** 하나로 통일되어 있습니다. 저장·공유·플레이 모두 이 코드를 사용합니다.
