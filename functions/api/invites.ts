import { json, requireChair, type Env } from '../../server/gate.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair

  const code = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO invites (code, created_by, expires_at)
     VALUES (?, ?, datetime('now', '+7 days'))`,
  )
    .bind(code, chair.email)
    .run()

  return json({ code })
}
