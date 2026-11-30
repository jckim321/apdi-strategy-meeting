import { activeMember, json, type Env } from '../../../../server/gate.ts'

function routeId(params: { id?: string | string[] }) {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const id = routeId(context.params)
  if (!id) return json(null, 400)
  const row = await context.env.DB.prepare(`SELECT proposer_email, status FROM proposals WHERE id = ?`)
    .bind(id)
    .first<{ proposer_email: string; status: string }>()
  if (!row) return json(null, 404)
  if (row.proposer_email === member.email) return json(null, 403)
  if (row.status !== 'open') return json(null, 400)
  const existing = await context.env.DB.prepare(
    `SELECT proposal_id FROM proposal_likes WHERE proposal_id = ? AND member_email = ?`,
  )
    .bind(id, member.email)
    .first<{ proposal_id: string }>()
  if (existing) {
    await context.env.DB.prepare(`DELETE FROM proposal_likes WHERE proposal_id = ? AND member_email = ?`)
      .bind(id, member.email)
      .run()
  } else {
    await context.env.DB.prepare(`INSERT INTO proposal_likes (proposal_id, member_email) VALUES (?, ?)`)
      .bind(id, member.email)
      .run()
  }
  return json({ ok: true })
}
