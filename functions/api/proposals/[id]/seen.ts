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
  const row = await context.env.DB.prepare(`SELECT id FROM proposals WHERE id = ?`).bind(id).first<{ id: string }>()
  if (!row) return json(null, 404)
  await context.env.DB.prepare(`INSERT OR IGNORE INTO proposal_seen (proposal_id, member_email) VALUES (?, ?)`)
    .bind(id, member.email)
    .run()
  return json({ ok: true })
}
