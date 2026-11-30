import type { Env } from './gate.ts'

const pepper = 'apdi-vote-ballot'

export type VoteRow = {
  id: string
  meeting_id: string
  agenda_id: string
  statement: string
  mode: string
  anonymous: number
  status: string
  deadline: string | null
  outcome: string | null
  decision_id: string | null
  yes: number
  abstain: number
  no: number
}

export function seoulStamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${pick('year')}-${pick('month')}-${pick('day')}T${pick('hour')}:${pick('minute')}`
}

export function plusHours(stamp: string, hours: number) {
  const [date, time] = stamp.split('T')
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  return seoulStamp(new Date(Date.UTC(year, month - 1, day, hour - 9, minute) + hours * 3600000))
}

export function readDeadline(value: unknown) {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return undefined
  const [date, time] = text.split('T')
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return undefined
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    return undefined
  }
  return text
}

export async function ballotKey(voteId: string, email: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${voteId}\0${email}\0${pepper}`),
  )
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function recount(env: Env, voteId: string) {
  const rows = await env.DB.prepare(
    `SELECT choice, COUNT(*) AS count FROM vote_ballots WHERE vote_id = ? GROUP BY choice`,
  )
    .bind(voteId)
    .all<{ choice: string; count: number }>()
  const tally = { yes: 0, abstain: 0, no: 0 }
  for (const row of rows.results ?? []) {
    const count = Number(row.count)
    if (!Number.isFinite(count)) continue
    if (row.choice === 'yes' || row.choice === 'abstain' || row.choice === 'no') tally[row.choice] = count
  }
  await env.DB.prepare(`UPDATE votes SET yes = ?, abstain = ?, no = ? WHERE id = ?`)
    .bind(String(tally.yes), String(tally.abstain), String(tally.no), voteId)
    .run()
  return tally
}

export async function sealVote(env: Env, voteId: string) {
  const tally = await recount(env, voteId)
  await env.DB.prepare(`UPDATE votes SET status = 'closed' WHERE id = ? AND status = 'open'`).bind(voteId).run()
  return tally
}

export async function closeExpired(env: Env, now: string, meetingId?: string) {
  const query = meetingId
    ? `SELECT id FROM votes
       WHERE meeting_id = ? AND mode = 'post' AND status = 'open' AND deadline IS NOT NULL AND deadline <= ?`
    : `SELECT id FROM votes
       WHERE mode = 'post' AND status = 'open' AND deadline IS NOT NULL AND deadline <= ?`
  const prepared = env.DB.prepare(query)
  const rows = await (meetingId ? prepared.bind(meetingId, now) : prepared.bind(now)).all<{ id: string }>()
  for (const row of rows.results ?? []) await sealVote(env, row.id)
}

export async function voteOf(env: Env, meetingId: string, voteId: string) {
  return env.DB.prepare(
    `SELECT id, meeting_id, agenda_id, statement, mode, anonymous, status, deadline, outcome, decision_id,
            yes, abstain, no
     FROM votes WHERE id = ? AND meeting_id = ?`,
  )
    .bind(voteId, meetingId)
    .first<VoteRow>()
}
