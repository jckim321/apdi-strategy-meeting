import { json, requireChair, type Env } from '../../../../../../server/gate.ts'

const statuses = ['pending', 'done', 'parked']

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

  let status = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && 'status' in body && typeof body.status === 'string') {
      status = body.status
    }
  } catch {
    return json(null, 400)
  }
  if (!statuses.includes(status)) return json(null, 400)

  const existing = await context.env.DB.prepare(
    `SELECT id FROM agendas WHERE id = ? AND meeting_id = ?`,
  )
    .bind(agendaId, meetingId)
    .first<{ id: string }>()
  if (!existing) return json(null, 404)

  await context.env.DB.prepare(`UPDATE agendas SET status = ? WHERE id = ? AND meeting_id = ?`)
    .bind(status, agendaId, meetingId)
    .run()

  return json({ ok: true })
}
