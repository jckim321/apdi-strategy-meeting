import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date())
mkdirSync('backups', { recursive: true })
const output = `backups/apdi-strategy-meeting_${day}.sql`
const result = spawnSync(
  'npx',
  ['wrangler', 'd1', 'export', 'apdi-strategy-meeting', '--remote', `--output=${output}`],
  { stdio: 'inherit', shell: true },
)
process.exit(result.status ?? 1)
