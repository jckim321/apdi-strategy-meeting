import { activeMember, json, type Env } from '../../../../server/gate.ts'

function routeId(params: { id?: string | string[] }): string | null {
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

  let response = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && 'response' in body && typeof body.response === 'string') {
      response = body.response
    }
  } catch {
    return json(null, 400)
  }
  if (response !== 'yes' && response !== 'no') return json(null, 400)

  const meeting = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(id)
    .first<{ id: string }>()
  if (!meeting) return json(null, 404)

  await context.env.DB.prepare(
    `INSERT INTO attendance (meeting_id, member_email, response)
     VALUES (?, ?, ?)
     ON CONFLICT(meeting_id, member_email) DO UPDATE SET response = excluded.response`,
  )
    .bind(id, member.email, response)
    .run()

  return json({ ok: true })
}
