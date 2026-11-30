import { json, requireChair, type Env } from '../../../server/gate.ts'

export const onRequestPut = async (context: { request: Request; env: Env }): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  try {
    const body = await context.request.json()
    const value =
      body && typeof body === 'object' && 'value' in body
        ? (body as { value: unknown }).value
        : undefined
    const number = typeof value === 'number' ? value : Number(value)
    if (!Number.isInteger(number) || number < 1) return json(null, 400)
    await context.env.DB.prepare(
      `INSERT INTO settings (key, value) VALUES ('proposal_threshold', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
      .bind(String(number))
      .run()
    return json({ ok: true })
  } catch {
    return json(null, 400)
  }
}
