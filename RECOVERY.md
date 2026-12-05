# APDI 최고전략회의 복구

값은 이 문서에 적지 않는다. PIN, 키, 토큰, 비밀번호는 Cloudflare에만 둔다.

## 1. 코드

```sh
git clone https://github.com/jckim321/apdi-strategy-meeting.git
cd apdi-strategy-meeting
npm install
```

태그 `v1.0-meeting`이 이 백업 시점이다. 코드만 다시 받으려면 `git checkout v1.0-meeting`을 쓴다.

## 2. D1

D1 데이터베이스 이름 `apdi-strategy-meeting`을 만들고, `wrangler.toml`의 `database_id`를 그 데이터베이스로 맞춘다. 바인딩 이름은 `DB`다.

스키마만 비어 있는 데이터베이스에 만들려면 마이그레이션을 번호 순서로 적용한다.

```sh
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0001_create_members.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0002_create_invites.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0003_create_meetings.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0004_create_agendas.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0005_create_slides.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0006_create_minutes.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0007_create_recordings.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0008_create_transcripts.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0009_create_evaluations.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0010_create_bsc_metrics.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0011_add_decision_perspective.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0012_create_events.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0013_create_votes.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0014_create_proposals.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0015_add_shared.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0016_create_pre_comments.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0017_add_action_tracking.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0018_create_speak_requests.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0019_create_slide_questions.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0020_create_strategy_ideas.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0021_add_event_hidden.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0022_add_event_key_plan.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0023_add_member_photo.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0024_create_video_calls.sql
npx wrangler d1 execute apdi-strategy-meeting --remote --file=migrations/0025_add_bsc_monthly.sql
```

데이터까지 되돌리려면 마이그레이션 대신 내보낸 SQL을 가져온다. 같은 데이터베이스에 둘 다 실행하지 않는다.

```sh
npx wrangler d1 execute apdi-strategy-meeting --remote --file=backup/db-YYYY-MM-DD.sql
```

`backup/`은 git에 없다. 외부 저장소의 같은 날짜 폴더에서 가져온다.

## 3. R2

R2 버킷 이름 `apdi-strategy-meeting`을 만든다. 바인딩 이름은 `SLIDES`다.

`backup/r2/` 안의 파일을 같은 키로 올린다. 예: `backup/r2/meetings/회의id/파일.pdf`는 키 `meetings/회의id/파일.pdf`다.

```sh
npx wrangler r2 object put apdi-strategy-meeting/키 --remote --file=backup/r2/키
```

키는 코드와 데이터베이스에 있는 것만 백업한다.

- `slides.file_key` — `meetings/{회의 id}/{자료 id}.pdf`
- `recordings.file_key` — `audio/{회의 id}/{순번}.webm`
- `members.photo_key` — `members/{id}.jpg`
- `audio/{회의 id}/session.json`
- `audio/{회의 id}/errors/{녹음 id}.json`

## 4. 환경 변수와 Access

이름만 적는다. 값은 적지 않는다.

- `STRATEGY_PIN`
- `DB`
- `SLIDES`
- `AI`
- `Cf-Access-Authenticated-User-Email`

## 5. Pages 배포

```sh
npm run build
npx wrangler pages deploy dist
```

Pages 프로젝트 이름은 `apdi-strategy-meeting`이다.
