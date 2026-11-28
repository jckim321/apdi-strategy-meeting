import { json, requireChair, type Env } from '../../../server/gate.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair

  const email = await postedEmail(context.request)
  if (!email || email === chair.email) return json(null, 400)

  const result = await context.env.DB.prepare(
    `UPDATE members SET status = 'blocked'
     WHERE email = ? AND status = 'active' AND role != 'chair'`,
  )
    .bind(email)
    .run()

  if (!result.meta?.changes) return json(null, 400)
  return json({ ok: true })
}

async function postedEmail(request: Request): Promise<string | null> {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || !('email' in body)) return null
    const email = body.email
    return typeof email === 'string' && email.trim() ? email.trim() : null
  } catch {
    return null
  }
}
