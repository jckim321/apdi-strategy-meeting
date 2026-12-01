import { activeMember, json, type Env } from '../../../../server/gate.ts'
import { routeParam } from './minutes/index.ts'

type MeetingRow = { id: string; starts_at: string }
type ActionRow = {
  id: string
  meeting_id: string
  task: string
  owner_name: string | null
  due_date: string | null
  status: string
  progress: number
  round: number
  meeting_title: string
  agenda_title: string | null
  last_at: string | null
  last_note: string | null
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
  const meeting = await context.env.DB.prepare(`SELECT id, starts_at FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<MeetingRow>()
  if (!meeting) return json(null, 404)

  const today = seoulDay()
  const rows = await context.env.DB.prepare(
    `SELECT action_items.id, action_items.meeting_id, action_items.task, members.name AS owner_name,
            action_items.due_date, action_items.status, action_items.progress,
            meetings.round, meetings.title AS meeting_title, agendas.title AS agenda_title,
            (SELECT created_at FROM action_updates
             WHERE action_id = action_items.id
             ORDER BY created_at DESC, rowid DESC LIMIT 1) AS last_at,
            (SELECT note FROM action_updates
             WHERE action_id = action_items.id
             ORDER BY created_at DESC, rowid DESC LIMIT 1) AS last_note
     FROM action_items
     JOIN meetings ON meetings.id = action_items.meeting_id
     LEFT JOIN agendas ON agendas.id = action_items.agenda_id
     LEFT JOIN members ON members.email = action_items.owner_email
     WHERE meetings.id != ?
       AND meetings.starts_at < ?
       AND (
         action_items.status != 'done'
         OR date((SELECT MAX(created_at) FROM action_updates WHERE action_id = action_items.id)) >= date(?, '-30 days')
       )
     ORDER BY CASE
       WHEN action_items.status != 'done' AND action_items.due_date IS NOT NULL AND action_items.due_date < ? THEN 0
       WHEN action_items.status != 'done' THEN 1
       ELSE 2
     END, meetings.starts_at, action_items.rowid`,
  )
    .bind(meetingId, meeting.starts_at, today, today)
    .all<ActionRow>()

  return json({
    actions: (rows.results ?? []).map((row) => ({
      id: row.id,
      meeting_id: row.meeting_id,
      task: row.task,
      owner_name: row.owner_name,
      due_date: row.due_date,
      status: row.status,
      progress: Number(row.progress) || 0,
      round: Number(row.round),
      meeting_title: row.meeting_title,
      agenda_title: row.agenda_title,
      last_at: row.last_at,
      last_note: row.last_note,
      delayed: row.status !== 'done' && row.due_date != null && row.due_date.slice(0, 10) < today ? 1 : 0,
    })),
  })
}

function seoulDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}
