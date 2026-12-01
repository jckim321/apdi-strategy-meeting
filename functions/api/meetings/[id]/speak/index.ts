import { activeMember, json, type Env, type MemberRecord } from '../../../../../server/gate.ts'
import { routeParam } from '../minutes/index.ts'

type MeetingRow = { id: string; status: string; current_agenda_id: string | null }
type QueueRow = { id: string; member_email: string; name: string | null; created_at: string }
type SpeakerRow = { id: string; name: string | null; started_at: string }

export async function liveMeeting(env: Env, meetingId: string) {
  return env.DB.prepare(`SELECT id, status, current_agenda_id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<MeetingRow>()
}

export async function openRequest(env: Env, meetingId: string, email: string) {
  return env.DB.prepare(
    `SELECT id, status FROM speak_requests
     WHERE meeting_id = ? AND member_email = ? AND status IN ('waiting', 'speaking')`,
  )
    .bind(meetingId, email)
    .first<{ id: string; status: string }>()
}

async function limitSec(env: Env) {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'speak_limit_sec'`).first<{
    value: string | null
  }>()
  const number = Number(row?.value)
  return Number.isInteger(number) && number > 0 ? number : null
}

function view(member: MemberRecord, queue: QueueRow[], speaker: SpeakerRow | null, limit: number | null) {
  const mine = queue.find((row) => row.member_email === member.email)
  return {
    limit_sec: limit,
    can_request: 0,
    speaking: speaker
      ? { id: speaker.id, name: speaker.name, started_at: speaker.started_at }
      : null,
    queue: queue.map((row) => ({
      id: row.id,
      name: row.name,
      created_at: row.created_at,
      mine: row.member_email === member.email ? 1 : 0,
    })),
    mine: mine ? { id: mine.id, place: queue.findIndex((row) => row.id === mine.id) + 1 } : null,
  }
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await liveMeeting(context.env, meetingId)
  if (!meeting) return json(null, 404)

  const queue = await context.env.DB.prepare(
    `SELECT speak_requests.id, speak_requests.member_email, members.name AS name, speak_requests.created_at
     FROM speak_requests
     LEFT JOIN members ON members.email = speak_requests.member_email
     WHERE speak_requests.meeting_id = ? AND speak_requests.status = 'waiting'
     ORDER BY speak_requests.created_at, speak_requests.rowid`,
  )
    .bind(meetingId)
    .all<QueueRow>()
  const speaker = await context.env.DB.prepare(
    `SELECT speak_requests.id, members.name AS name, speak_requests.started_at
     FROM speak_requests
     LEFT JOIN members ON members.email = speak_requests.member_email
     WHERE speak_requests.meeting_id = ? AND speak_requests.status = 'speaking'
     ORDER BY speak_requests.started_at DESC, speak_requests.rowid DESC
     LIMIT 1`,
  )
    .bind(meetingId)
    .first<SpeakerRow>()
  const open = await openRequest(context.env, meetingId, member.email)
  const rows = queue.results ?? []
  const body = view(member, rows, speaker, await limitSec(context.env))
  body.can_request =
    meeting.status === 'live' && member.role !== 'chair' && meeting.current_agenda_id && !open ? 1 : 0
  return json(body)
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member || member.role === 'chair') return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await liveMeeting(context.env, meetingId)
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'live' || !meeting.current_agenda_id) return json(null, 403)
  if (await openRequest(context.env, meetingId, member.email)) return json(null, 403)

  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO speak_requests (id, meeting_id, agenda_id, member_email) VALUES (?, ?, ?, ?)`,
  )
    .bind(id, meetingId, meeting.current_agenda_id, member.email)
    .run()
  return json({ id })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member || member.role === 'chair') return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await liveMeeting(context.env, meetingId)
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'live') return json(null, 403)

  const result = await context.env.DB.prepare(
    `UPDATE speak_requests
     SET status = 'cancelled', ended_at = datetime('now')
     WHERE meeting_id = ? AND member_email = ? AND status = 'waiting'`,
  )
    .bind(meetingId, member.email)
    .run()
  if (!result.meta?.changes) return json(null, 404)
  return json({ ok: true })
}
