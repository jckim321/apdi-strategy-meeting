import { activeMember, json, type Env } from '../../../server/gate.ts'

const kinds = ['report', 'discussion', 'decision']

function routeId(params: { id?: string | string[] }) {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

async function ownedOpen(env: Env, request: Request, id: string) {
  const member = await activeMember(env, request)
  if (!member) return json(null, 403)
  const row = await env.DB.prepare(`SELECT proposer_email, status FROM proposals WHERE id = ?`)
    .bind(id)
    .first<{ proposer_email: string; status: string }>()
  if (!row) return json(null, 404)
  if (row.proposer_email !== member.email) return json(null, 403)
  if (row.status !== 'open') return json(null, 400)
  return member
}

async function readBody(request: Request) {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    const title = typeof record.title === 'string' ? record.title.trim() : ''
    const description =
      typeof record.description === 'string' && record.description.trim() ? record.description.trim() : null
    const kind = typeof record.kind === 'string' ? record.kind : ''
    const minutes = typeof record.minutes_est === 'number' ? record.minutes_est : Number(record.minutes_est)
    if (!title || !kinds.includes(kind) || !Number.isInteger(minutes) || minutes < 0) return null
    return { title, description, kind, minutes }
  } catch {
    return null
  }
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const id = routeId(context.params)
  if (!id) return json(null, 400)
  const owner = await ownedOpen(context.env, context.request, id)
  if (owner instanceof Response) return owner
  const input = await readBody(context.request)
  if (!input) return json(null, 400)
  await context.env.DB.prepare(
    `UPDATE proposals SET title = ?, description = ?, kind = ?, minutes_est = ? WHERE id = ? AND status = 'open'`,
  )
    .bind(input.title, input.description, input.kind, String(input.minutes), id)
    .run()
  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const id = routeId(context.params)
  if (!id) return json(null, 400)
  const owner = await ownedOpen(context.env, context.request, id)
  if (owner instanceof Response) return owner
  await context.env.DB.prepare(`DELETE FROM proposal_likes WHERE proposal_id = ?`).bind(id).run()
  await context.env.DB.prepare(`DELETE FROM proposal_seen WHERE proposal_id = ?`).bind(id).run()
  await context.env.DB.prepare(`DELETE FROM proposals WHERE id = ? AND status = 'open'`).bind(id).run()
  return json({ ok: true })
}
