import { json, requireChair, type Env } from '../../../../server/gate.ts'

const statuses = ['scheduled', 'live', 'ended']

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

  const existing = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(id)
    .first<{ id: string }>()
  if (!existing) return json(null, 404)

  await context.env.DB.prepare(`UPDATE meetings SET status = ? WHERE id = ?`)
    .bind(status, id)
    .run()
  return json({ ok: true })
}
