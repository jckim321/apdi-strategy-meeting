# APDI 최고전략회의 인수인계

전략회의를 준비하고, 회의 중 자료를 보며, 결정과 실행과제를 남기는 앱이다. 로그인 화면은 없다. Cloudflare Access가 넣어 주는 이메일로 위원을 확인한다.

## 구조

- `src/`: React 19, Vite, TypeScript. 화면은 `src/App.tsx`, 모양은 `src/index.css`.
- `functions/api/`: Cloudflare Pages Functions. 경로가 API 주소가 된다.
- `server/`: 권한, BSC, 평가, 투표, 안건함, AI에서 같이 쓰는 코드.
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

## 메뉴

- **홈**: 다음 회의, 지금 할 일, 관점 점수, 실행 요약, 회의 품질.
- **일정**: 월 달력, 연간 달력, 회의 목록, 안건함. 화면 키는 `회의`이고 보이는 이름은 일정이다.
- **실행**: 결정과 실행과제 보드. 상태 값은 저장값을 바꾸지 않고 보여 준다.
- **전략**: BSC 지표와 연간 로드맵.
- **위원**: 의장만. 초대와 가입 승인.

회의 화면에서는 발표 자료, 회의록, AI 초안, 녹음, 결론 투표를 다룬다.

## 권한

`server/gate.ts`가 검사한다.

- 이메일이 없거나 활동 위원이 아니면 API는 403이다.
- 회의 만들기와 삭제, 안건 구성, 회의록 확정, 투표 시작과 마감과 처리, 일정 쓰기, BSC 수정, 위원 관리, 안건 상정과 반려와 상정 기준은 의장만 한다.
- 위원은 참석 응답, 투표, 평가, 안건 제안과 공감, 자기 제안의 수정과 삭제, 자기 실행과제 상태 변경을 할 수 있다.
- 회의록이 확정되면 위원은 회의록을 고치지 못한다. 의장은 확정할 수 있다.
- 재무처럼 금액을 숨긴 지표는 위원에게 목표와 실적을 내려주지 않는다. 홈 점수는 금액이 없다.
- 평가 결과는 응답이 3명 이상이 되고, 의장이 공개했거나 회의 시작 72시간이 지난 뒤에 보인다.
- 무기명 투표의 표는 서버만 아는 해시로 찾고, 표에 이메일을 저장하지 않는다.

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

파일 이름은 `backups/apdi-strategy-meeting_YYYY-MM-DD.sql`이고, 날짜는 서울 기준이다. 같은 날 다시 받으면 그 파일을 덮어 쓴다.
