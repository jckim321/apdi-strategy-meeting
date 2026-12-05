import { activeMember, json, type Env } from '../../../server/gate.ts'

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)

  let response = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && !Array.isArray(body) && typeof (body as { response?: unknown }).response === 'string') {
      response = (body as { response: string }).response
    }
  } catch {
    return json(null, 400)
  }
  if (response !== 'yes' && response !== 'no') return json(null, 400)

  const call = await context.env.DB.prepare(
    `SELECT id FROM video_calls WHERE status = 'open' ORDER BY created_at DESC, rowid DESC LIMIT 1`,
  ).first<{ id: string }>()
  if (!call) return json(null, 404)

  await context.env.DB.prepare(
    `INSERT INTO video_responses (call_id, member_id, response)
     VALUES (?, ?, ?)
     ON CONFLICT(call_id, member_id) DO UPDATE SET
       response = excluded.response,
       responded_at = datetime('now')`,
  )
    .bind(call.id, member.email, response)
    .run()

  return json({ ok: true })
}
