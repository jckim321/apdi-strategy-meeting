# APDI 최고전략회의 인수인계

전략회의를 준비하고, 회의 중 자료를 보며, 결정과 실행과제를 남기는 앱이다. 로그인 화면은 없다. Cloudflare Access가 넣어 주는 이메일로 위원을 확인한다.

## 구조

- `src/`: React 19, Vite, TypeScript. 화면은 `src/App.tsx`, 모양은 `src/index.css`.
- `functions/api/`: Cloudflare Pages Functions. 경로가 API 주소가 된다.
- `server/`: 권한, BSC, 전략실 잠금, 평가, 투표, 안건함, AI에서 같이 쓰는 코드.
- `migrations/`: D1 스키마. 번호 순서로 적용한다. 이미 적용한 파일은 다시 실행하지 않는다.
- 화면 글자는 IBM Plex Sans KR, 숫자는 JetBrains Mono. 색은 `:root` 토큰을 쓴다.

## Cloudflare

| 구성 | 이름 | 바인딩 |
| --- | --- | --- |
| Pages | `apdi-strategy-meeting` | 정적 파일 `dist`, Functions `functions/` |
| D1 | `apdi-strategy-meeting` (`635408dc-0e07-4a7f-a4c6-7aa3870f3922`) | `DB` |
| R2 | `apdi-strategy-meeting` | `SLIDES` |
| Workers AI | | `AI` |
| Access | `Cf-Access-Authenticated-User-Email` | 코드 바인딩 없음 |

발표 자료는 `meetings/{회의 id}/`, 녹음과 세션 상태는 `audio/{회의 id}/`에 둔다.

전략실 PIN은 `STRATEGY_PIN` 비밀값이다. 저장소와 문서에 적지 않는다.

## 메뉴

활동 위원에게 보이는 메뉴는 홈, 회의, 일정, 실행, 참여다.

- **홈**: 다음 회의, 지금 할 일, 의장에게는 관점 점수, 실행 요약, 회의 품질. 위원에게는 공유된 전략의 달성률.
- **회의**: 회의 목록, 안건함. 회의 안에서는 워크스페이스(발표 자료, 사전 의견, 회의록, AI 초안), 개요·안건 편집, 평가.
- **일정**: 월 달력, 연간 달력.
- **실행**: 결정과 실행과제 보드. 자원한 과제와 진행률을 본다.
- **참여**: 다음 회의 사전 의견, 전략 제안.

의장만 아바타 메뉴에서 **위원 관리**와 **전략**을 연다. 전략은 PIN을 통과한 뒤에 BSC 지표, 연간 로드맵, 위원 제안을 본다.

## 전략실 PIN

`server/strategyLock.ts`가 검사한다. 전략실 API는 의장이고, 잠금 쿠키가 맞아야 한다.

- 비밀값은 `STRATEGY_PIN`이다. 값은 적지 않는다.
- 맞으면 `strategy_unlock` 쿠키를 12시간 준다.
- 다섯 번 틀리면 10분 동안 다시 열 수 없다.

## 참여

- **사전 의견**: 예정 회의의 안건에 의견, 질문, 자료 요청을 남긴다. 그 안건 발표자와 의장이 답한다. AI 초안에 안건별로 들어간다.
- **실행과제 자원과 진행 보고**: 결정에 자원하거나 담당이 비어 있는 과제를 맡는다. 진행률과 메모를 남긴다.
- **발언 요청**: 진행 중 회의에서 손을 든다. 의장이 대기열 순서대로 발언을 시작하고 끝낸다. AI 초안에 발언 순서가 들어간다.
- **슬라이드 질문 핀**: 발표 자료의 현재 페이지에 질문을 남긴다. 발표자와 의장이 답한다. 종료된 회의는 읽기만 된다.
- **전략 제안함**: 관점, 제목, 내용으로 제안하고 공감한다. 의장이 전략실에서 검토, 채택, 보관한다. 채택은 BSC 지표, 로드맵 활동, 기록만 가운데 고른다.

## 결론 투표

회의 중 투표와 회의 후 투표가 있다. 회의 후 투표는 마감 시각이 지나면 닫힌다. 집계 숫자는 마감 뒤에만 보여 주고, 응답 수는 마감 전에도 보여 준다. 무기명으로 열면 표에 이메일을 저장하지 않고, 서버만 아는 해시로 찾는다.

## 일정과 연간 로드맵

일정 메뉴는 월 달력과 연간 달력이다. 전략실의 연간 로드맵은 협회 행사, 교육·심사, 기타 활동을 관점과 함께 보여 준다. 공유를 켠 활동만 위원 홈에 나온다.

## BSC

기준 연도는 설정 `bsc_active_year`다. 없으면 서울 기준 올해다. 의장은 보고 있는 연도를 기준 연도로 지정하고, 지표를 다른 연도로 복사하거나 이동한다. 같은 이름이 있으면 건너뛴다.

채택된 전략 제안으로 만드는 지표는 그 관점, 기준 연도, 제안 제목을 이름으로 하고 목표는 비운다. 공유는 꺼 둔다.

## 권한

`server/gate.ts`가 검사한다.

- 이메일이 없거나 활동 위원이 아니면 API는 403이다.
- 회의 만들기와 삭제, 안건 구성, 회의록 확정, 투표 시작과 마감과 처리, 일정 메뉴의 활동 쓰기, 위원 관리, 안건 상정과 반려와 상정 기준은 의장만 한다.
- BSC 수정, 기준 연도, 연도 복사와 이동, 공유 스위치, 전략 제안 처리는 의장과 PIN 쿠키가 같이 있어야 한다.
- 위원은 참석 응답, 투표, 평가, 안건 제안과 공감, 자기 제안의 수정과 삭제, 자기 실행과제 상태 변경, 참여 기능의 작성을 할 수 있다.
- 회의록이 확정되면 위원은 회의록을 고치지 못한다. 의장은 확정할 수 있다.
- 재무처럼 금액을 숨긴 지표는 위원에게 목표와 실적을 내려주지 않는다. 홈 점수는 금액이 없다. 전략 제안 응답에도 연결된 지표의 목표와 실적을 넣지 않는다.
- 평가 결과는 응답이 3명 이상이 되고, 의장이 공개했거나 회의 시작 72시간이 지난 뒤에 보인다.

## 마이그레이션

| 파일 | 용도 |
| --- | --- |
| `0001_create_members.sql` | 위원. 의장과 활동, 대기, 차단. |
| `0002_create_invites.sql` | 가입 초대 코드. |
| `0003_create_meetings.sql` | 회의와 참석 응답. |
| `0004_create_agendas.sql` | 안건. |
| `0005_create_slides.sql` | 발표 자료 PDF. |
| `0006_create_minutes.sql` | 회의록, 안건 요약, 결정, 실행과제, 공동 메모. |
| `0007_create_recordings.sql` | 현재 안건과 녹음. |
| `0008_create_transcripts.sql` | 받아쓰기와 AI 초안. |
| `0009_create_evaluations.sql` | 무기명 회의 평가. |
| `0010_create_bsc_metrics.sql` | BSC 지표. |
| `0011_add_decision_perspective.sql` | 결정과 AI 초안의 관점. |
| `0012_create_events.sql` | 일정과 로드맵 활동. |
| `0013_create_votes.sql` | 결론 투표. |
| `0014_create_proposals.sql` | 안건함과 설정. |
| `0015_add_shared.sql` | 지표와 활동의 공유 스위치. |
| `0016_create_pre_comments.sql` | 사전 의견. |
| `0017_add_action_tracking.sql` | 실행과제 자원, 진행률, 진행 보고. |
| `0018_create_speak_requests.sql` | 발언 요청과 1인당 발언 시간. |
| `0019_create_slide_questions.sql` | 슬라이드 질문 핀. |
| `0020_create_strategy_ideas.sql` | 전략 제안과 공감. |
| `0021_add_event_hidden.sql` | 로드맵 활동을 위원에게 숨김. |
| `0022_add_event_key_plan.sql` | 연간 주요활동과 확정·제안 상태. |
| `0023_add_member_photo.sql` | 위원 프로필 사진 키. |
| `0024_create_video_calls.sql` | 화상 회의와 참석 응답. |
| `0025_add_bsc_monthly.sql` | BSC 월별 실적과 집계 방식. |

## 배포

1. `npm run build`
2. `npx wrangler pages deploy dist`

D1 변경은 해당 마이그레이션만 원격에 적용한다.

```sh
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/파일.sql
```

로컬 확인은 `npx wrangler pages dev dist --ip 127.0.0.1`이다. Access 이메일은 요청 헤더 `Cf-Access-Authenticated-User-Email`로 전달된다.

## 백업

원격 D1을 `backups/`에 받는다. 이 폴더는 git에 올리지 않는다.

```sh
npm run backup
```

이 명령은 `npx wrangler d1 export apdi-strategy-meeting --remote`로 받는다. 파일 이름은 `backups/apdi-strategy-meeting_YYYY-MM-DD.sql`이고, 날짜는 서울 기준이다. 같은 날 다시 받으면 그 파일을 덮어 쓴다.
