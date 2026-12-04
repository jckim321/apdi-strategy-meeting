import { json, type Env } from '../../../../server/gate.ts'
import { readFlag, requireStrategy } from '../../../../server/strategyLock.ts'

function eventId(params: { id?: string | string[] }) {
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
  const id = eventId(context.params)
  if (!id) return json(null, 400)
  let shared: number | null = null
  let hidden: number | null = null
  let hasShared = false
  let hasHidden = false
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const record = body as { shared?: unknown; hidden?: unknown }
      hasShared = 'shared' in record
      hasHidden = 'hidden' in record
      shared = hasShared ? readFlag(record.shared) : null
      hidden = hasHidden ? readFlag(record.hidden) : null
    }
  } catch {
    shared = null
    hidden = null
  }
  if ((hasShared && shared == null) || (hasHidden && hidden == null) || (!hasShared && !hasHidden)) return json(null, 400)
  const current = await context.env.DB.prepare(`SELECT id FROM events WHERE id = ?`).bind(id).first<{ id: string }>()
  if (!current) return json(null, 404)
  if (shared != null) {
    await context.env.DB.prepare(`UPDATE events SET shared = ? WHERE id = ?`).bind(String(shared), id).run()
  }
  if (hidden != null) {
    await context.env.DB.prepare(`UPDATE events SET hidden = ? WHERE id = ?`).bind(String(hidden), id).run()
  }
  return json({ ok: true })
}
