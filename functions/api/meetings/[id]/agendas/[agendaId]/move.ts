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

  let direction = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && 'direction' in body && typeof body.direction === 'string') {
      direction = body.direction
    }
  } catch {
    return json(null, 400)
  }
  if (direction !== 'up' && direction !== 'down') return json(null, 400)

  const rows = await context.env.DB.prepare(
    `SELECT id, order_no FROM agendas WHERE meeting_id = ? ORDER BY order_no`,
  )
    .bind(meetingId)
    .all<{ id: string; order_no: number }>()
  const list = rows.results ?? []
  const index = list.findIndex((item) => item.id === agendaId)
  const neighbor = direction === 'up' ? index - 1 : index + 1
  if (index < 0 || neighbor < 0 || neighbor >= list.length) return json(null, 400)

  const current = list[index]
  const other = list[neighbor]
  await context.env.DB.prepare(`UPDATE agendas SET order_no = ? WHERE id = ?`)
    .bind(String(other.order_no), current.id)
    .run()
  await context.env.DB.prepare(`UPDATE agendas SET order_no = ? WHERE id = ?`)
    .bind(String(current.order_no), other.id)
    .run()

  return json({ ok: true })
}
