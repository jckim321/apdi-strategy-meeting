import { json, requireChair, type Env } from '../../../server/gate.ts'

export const onRequestGet = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair

  const rows = await context.env.DB.prepare(
    `SELECT email, name, role, status FROM members
     WHERE status IN ('active', 'blocked')
     ORDER BY name`,
  ).all<{ email: string; name: string; role: string; status: string }>()

  return json(rows.results ?? [])
}
