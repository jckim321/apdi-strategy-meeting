import type { Env } from './gate.ts'

export type ScoreName = 'prep' | 'discussion' | 'time_mgmt' | 'clarity'

export type EndedMeeting = {
  id: string
  round: number
  title: string
  starts_at: string
  eval_published: number
  status: string
}

export type VoteRow = {
  agenda_id: string
  title: string | null
  votes: number
}

export type AverageRow = {
  count: number
  prep: number | null
  discussion: number | null
  time_mgmt: number | null
  clarity: number | null
}

export const publishMinimum = 3

const visibleWhere = `status = 'ended' AND (
  SELECT COUNT(*) FROM evaluation_respondents WHERE meeting_id = meetings.id
) >= ${publishMinimum} AND (
  eval_published = 1
  OR datetime(replace(starts_at, 'T', ' ')) <= datetime('now', '-72 hours')
)`

export async function endedMeetings(env: Env) {
  const rows = await env.DB.prepare(
    `SELECT id, round, title, starts_at, eval_published, status
     FROM meetings
     WHERE status = 'ended'
     ORDER BY starts_at DESC, round DESC`,
  ).all<EndedMeeting>()
  return rows.results ?? []
}

export async function publishedMeetings(env: Env) {
  const rows = await env.DB.prepare(
    `SELECT id, round, title, starts_at, eval_published, status
     FROM meetings
     WHERE ${visibleWhere}
     ORDER BY starts_at DESC, round DESC`,
  ).all<EndedMeeting>()
  return rows.results ?? []
}

export async function meetingForEval(env: Env, meetingId: string) {
  return env.DB.prepare(
    `SELECT id, round, title, starts_at, eval_published, status
     FROM meetings WHERE id = ?`,
  )
    .bind(meetingId)
    .first<EndedMeeting>()
}

export async function isPublished(env: Env, meetingId: string) {
  const row = await env.DB.prepare(`SELECT id FROM meetings WHERE id = ? AND ${visibleWhere}`)
    .bind(meetingId)
    .first<{ id: string }>()
  return Boolean(row)
}

export function oneDecimal(value: number) {
  return (Math.round(value * 10) / 10).toFixed(1)
}

export async function loadResults(env: Env, meetingId: string) {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count, AVG(prep) AS prep, AVG(discussion) AS discussion,
            AVG(time_mgmt) AS time_mgmt, AVG(clarity) AS clarity
     FROM evaluations WHERE meeting_id = ?`,
  )
    .bind(meetingId)
    .first<AverageRow>()
  if (!row || row.count === 0 || row.prep == null || row.discussion == null || row.time_mgmt == null || row.clarity == null) {
    return null
  }
  const votes = await env.DB.prepare(
    `SELECT evaluations.best_agenda_id AS agenda_id, agendas.title AS title, COUNT(*) AS votes
     FROM evaluations
     LEFT JOIN agendas
       ON agendas.id = evaluations.best_agenda_id AND agendas.meeting_id = evaluations.meeting_id
     WHERE evaluations.meeting_id = ? AND evaluations.best_agenda_id IS NOT NULL
     GROUP BY evaluations.best_agenda_id
     ORDER BY votes DESC, agendas.title`,
  )
    .bind(meetingId)
    .all<VoteRow>()
  const wishes = await env.DB.prepare(
    `SELECT wish FROM evaluations
     WHERE meeting_id = ? AND wish IS NOT NULL AND trim(wish) != ''
     ORDER BY created_at`,
  )
    .bind(meetingId)
    .all<{ wish: string }>()
  const overall = (row.prep + row.discussion + row.time_mgmt + row.clarity) / 4
  return {
    prep: oneDecimal(row.prep),
    discussion: oneDecimal(row.discussion),
    time_mgmt: oneDecimal(row.time_mgmt),
    clarity: oneDecimal(row.clarity),
    overall: oneDecimal(overall),
    votes: (votes.results ?? []).map((vote) => ({
      agenda_id: vote.agenda_id,
      title: vote.title,
      votes: vote.votes,
    })),
    wishes: (wishes.results ?? []).map((item) => item.wish),
  }
}

export async function responseCount(env: Env, meetingId: string) {
  const responded = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM evaluation_respondents WHERE meeting_id = ?`,
  )
    .bind(meetingId)
    .first<{ count: number }>()
  const total = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM members WHERE status = 'active'`,
  ).first<{ count: number }>()
  return { count: responded?.count ?? 0, total: total?.count ?? 0 }
}

export async function hasResponded(env: Env, meetingId: string, email: string) {
  const row = await env.DB.prepare(
    `SELECT member_email FROM evaluation_respondents WHERE meeting_id = ? AND member_email = ?`,
  )
    .bind(meetingId, email)
    .first<{ member_email: string }>()
  return Boolean(row)
}
