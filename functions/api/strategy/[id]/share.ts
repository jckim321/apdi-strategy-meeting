import { json, type Env } from '../../../../server/gate.ts'
import { readFlag, requireStrategy } from '../../../../server/strategyLock.ts'

function metricId(params: { id?: string | string[] }) {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = metricId(context.params)
  if (!id) return json(null, 400)
  let shared: number | null = null
  try {
    const body = await context.request.json()
    shared = body && typeof body === 'object' ? readFlag((body as { shared?: unknown }).shared) : null
  } catch {
    shared = null
  }
  if (shared == null) return json(null, 400)
  const current = await context.env.DB.prepare(`SELECT id FROM bsc_metrics WHERE id = ?`).bind(id).first<{ id: string }>()
  if (!current) return json(null, 404)
  await context.env.DB.prepare(`UPDATE bsc_metrics SET shared = ? WHERE id = ?`).bind(String(shared), id).run()
  return json({ ok: true })
}
