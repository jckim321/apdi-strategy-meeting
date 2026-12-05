import { json, requireChair, type Env } from '../../../../server/gate.ts'

function routeId(params: { id?: string | string[] }): string | null {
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

  const existing = await context.env.DB.prepare(`SELECT id FROM video_calls WHERE id = ?`)
    .bind(id)
    .first<{ id: string }>()
  if (!existing) return json(null, 404)

  await context.env.DB.prepare(`UPDATE video_calls SET status = 'closed' WHERE id = ?`).bind(id).run()
  return json({ ok: true })
}
