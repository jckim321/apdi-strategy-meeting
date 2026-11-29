import { json, requireChair, type Env } from '../../../../../../server/gate.ts'

function param(params: Record<string, string | string[] | undefined>, key: string) {
  const value = params[key]
  const id = Array.isArray(value) ? value[0] : value
  return id?.trim() || null
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = param(context.params, 'id')
  const agendaId = param(context.params, 'agendaId')
  if (!meetingId || !agendaId) return json(null, 400)

  const source = await context.env.DB.prepare(
    `SELECT id FROM agendas WHERE id = ? AND meeting_id = ? AND status = 'parked'`,
  )
    .bind(agendaId, meetingId)
    .first<{ id: string }>()
  if (!source) return json(null, 400)

  const next = await context.env.DB.prepare(
    `SELECT id FROM meetings
     WHERE status = 'scheduled' AND id != ? AND starts_at > (SELECT starts_at FROM meetings WHERE id = ?)
     ORDER BY starts_at
     LIMIT 1`,
  )
    .bind(meetingId, meetingId)
    .first<{ id: string }>()
  if (!next) return json(null, 400)

  const id = crypto.randomUUID()
  const result = await context.env.DB.prepare(
    `INSERT INTO agendas (id, meeting_id, order_no, title, presenter_email, minutes, kind, description, status)
     SELECT ?, ?, (SELECT IFNULL(MAX(order_no), 0) + 1 FROM agendas WHERE meeting_id = ?),
       title, presenter_email, minutes, kind, description, 'pending'
     FROM agendas
     WHERE id = ? AND meeting_id = ? AND status = 'parked'`,
  )
    .bind(id, next.id, next.id, agendaId, meetingId)
    .run()

  if (!result.meta?.changes) return json(null, 400)
  return json({ id })
}
