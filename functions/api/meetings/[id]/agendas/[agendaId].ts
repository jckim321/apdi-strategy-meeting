import { json, requireChair, type Env } from '../../../../../server/gate.ts'
import { readAgenda } from './index.ts'

function param(params: Record<string, string | string[] | undefined>, key: string) {
  const value = params[key]
  const id = Array.isArray(value) ? value[0] : value
  return id?.trim() || null
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = param(context.params, 'id')
  const agendaId = param(context.params, 'agendaId')
  const input = await readAgenda(context.request)
  if (!meetingId || !agendaId || !input) return json(null, 400)

  const presenter = await context.env.DB.prepare(
    `SELECT email FROM members WHERE email = ? AND status = 'active'`,
  )
    .bind(input.presenter_email)
    .first<{ email: string }>()
  if (!presenter) return json(null, 400)

  const existing = await context.env.DB.prepare(
    `SELECT id FROM agendas WHERE id = ? AND meeting_id = ?`,
  )
    .bind(agendaId, meetingId)
    .first<{ id: string }>()
  if (!existing) return json(null, 404)

  await context.env.DB.prepare(
    `UPDATE agendas
     SET title = ?, presenter_email = ?, minutes = ?, kind = ?, description = ?
     WHERE id = ? AND meeting_id = ?`,
  )
    .bind(
      input.title,
      input.presenter_email,
      String(input.minutes),
      input.kind,
      input.description,
      agendaId,
      meetingId,
    )
    .run()

  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = param(context.params, 'id')
  const agendaId = param(context.params, 'agendaId')
  if (!meetingId || !agendaId) return json(null, 400)

  const result = await context.env.DB.prepare(
    `DELETE FROM agendas WHERE id = ? AND meeting_id = ?`,
  )
    .bind(agendaId, meetingId)
    .run()
  if (!result.meta?.changes) return json(null, 404)
  return json({ ok: true })
}
