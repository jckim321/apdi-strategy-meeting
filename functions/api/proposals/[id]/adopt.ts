import { json, requireChair, type Env } from '../../../../server/gate.ts'

function routeId(params: { id?: string | string[] }) {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = routeId(context.params)
  if (!id) return json(null, 400)
  const proposal = await context.env.DB.prepare(
    `SELECT id, title, description, kind, minutes_est, proposer_email, status FROM proposals WHERE id = ?`,
  )
    .bind(id)
    .first<{
      id: string
      title: string
      description: string | null
      kind: string
      minutes_est: number
      proposer_email: string
      status: string
    }>()
  if (!proposal) return json(null, 404)
  if (proposal.status !== 'open') return json(null, 400)
  const meeting = await context.env.DB.prepare(
    `SELECT id FROM meetings WHERE status = 'scheduled' ORDER BY starts_at, round LIMIT 1`,
  ).first<{ id: string }>()
  if (!meeting) return json({ error: '예정된 회의가 없습니다' }, 400)
  const presenter = await context.env.DB.prepare(
    `SELECT email FROM members WHERE email = ? AND status = 'active'`,
  )
    .bind(proposal.proposer_email)
    .first<{ email: string }>()
  if (!presenter) return json(null, 400)
  const agendaId = crypto.randomUUID()
  const last = await context.env.DB.prepare(
    `SELECT IFNULL(MAX(order_no), 0) AS order_no FROM agendas WHERE meeting_id = ?`,
  )
    .bind(meeting.id)
    .first<{ order_no: number }>()
  await context.env.DB.prepare(
    `INSERT INTO agendas (id, meeting_id, order_no, title, presenter_email, minutes, kind, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      agendaId,
      meeting.id,
      String((Number(last?.order_no) || 0) + 1),
      proposal.title,
      proposal.proposer_email,
      String(Number(proposal.minutes_est) || 0),
      proposal.kind,
      proposal.description,
    )
    .run()
  const saved = await context.env.DB.prepare(
    `UPDATE proposals SET status = 'adopted', adopted_meeting_id = ? WHERE id = ? AND status = 'open'`,
  )
    .bind(meeting.id, id)
    .run()
  if (!saved.meta?.changes) {
    await context.env.DB.prepare(`DELETE FROM agendas WHERE id = ? AND meeting_id = ?`).bind(agendaId, meeting.id).run()
    return json(null, 400)
  }
  return json({ id: agendaId })
}
