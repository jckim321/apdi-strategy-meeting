import { json, type Env } from '../../../server/gate.ts'
import { requireStrategy } from '../../../server/strategyLock.ts'

function readYear(value: unknown) {
  const year = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null
  return year
}

export const onRequestPut = async (context: { request: Request; env: Env }): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  try {
    const body = await context.request.json()
    const year = body && typeof body === 'object' ? readYear((body as { year?: unknown }).year) : null
    if (year == null) return json(null, 400)
    await context.env.DB.prepare(
      `INSERT INTO settings (key, value) VALUES ('bsc_active_year', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
      .bind(String(year))
      .run()
    return json({ ok: true })
  } catch {
    return json(null, 400)
  }
}
