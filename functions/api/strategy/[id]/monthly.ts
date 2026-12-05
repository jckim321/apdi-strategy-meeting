import { json, type Env } from '../../../../server/gate.ts'
import { requireStrategy } from '../../../../server/strategyLock.ts'

function metricId(params: { id?: string | string[] }) {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

function readMonth(value: unknown) {
  const month = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(month) || month < 1 || month > 12) return null
  return month
}

function readValue(value: unknown) {
  if (value == null) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return undefined
  return number
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = metricId(context.params)
  if (!id) return json(null, 400)

  let record: Record<string, unknown>
  try {
    const body = await requestBody(context.request)
    if (!body) return json(null, 400)
    record = body
  } catch {
    return json(null, 400)
  }
  const month = readMonth(record.month)
  if (month == null) return json(null, 400)
  const value = readValue(record.value)
  if (value === undefined) return json(null, 400)

  const current = await context.env.DB.prepare(`SELECT id FROM bsc_metrics WHERE id = ?`)
    .bind(id)
    .first<{ id: string }>()
  if (!current) return json(null, 404)

  if (value == null) {
    await context.env.DB.prepare(`DELETE FROM bsc_monthly WHERE metric_id = ? AND month = ?`)
      .bind(id, String(month))
      .run()
    return json({ ok: true })
  }

  await context.env.DB.prepare(
    `INSERT INTO bsc_monthly (metric_id, month, value) VALUES (?, ?, ?)
     ON CONFLICT(metric_id, month) DO UPDATE SET value = excluded.value`,
  )
    .bind(id, String(month), String(value))
    .run()
  return json({ ok: true })
}

async function requestBody(request: Request) {
  const body = await request.json()
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  return body as Record<string, unknown>
}
