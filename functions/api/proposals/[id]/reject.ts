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
  const row = await context.env.DB.prepare(`SELECT status FROM proposals WHERE id = ?`)
    .bind(id)
    .first<{ status: string }>()
  if (!row) return json(null, 404)
  if (row.status !== 'open') return json(null, 400)
  await context.env.DB.prepare(`UPDATE proposals SET status = 'rejected' WHERE id = ? AND status = 'open'`)
    .bind(id)
    .run()
  return json({ ok: true })
}
