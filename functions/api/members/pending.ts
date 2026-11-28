import { json, requireChair, type Env } from '../../../server/gate.ts'

export const onRequestGet = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair

  const rows = await context.env.DB.prepare(
    `SELECT email, name, phone FROM members
     WHERE status = 'pending'
     ORDER BY created_at`,
  ).all<{ email: string; name: string; phone: string | null }>()

  return json(rows.results ?? [])
}
