import { json, type Env } from '../../../server/gate.ts'
import { requireStrategy } from '../../../server/strategyLock.ts'
import { isPerspective } from '../../../server/bsc.ts'

function metricId(params: { id?: string | string[] }) {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

function readText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function readOptionalNumber(value: unknown) {
  if (value == null || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return undefined
  return number
}

function readShow(value: unknown) {
  if (value === 1 || value === '1' || value === true) return 1
  if (value === 0 || value === '0' || value === false) return 0
  return null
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
  const current = await context.env.DB.prepare(
    `SELECT id, auto_key, agg FROM bsc_metrics WHERE id = ?`,
  )
    .bind(id)
    .first<{ id: string; auto_key: string | null; agg: string | null }>()
  if (!current) return json(null, 404)

  let record: Record<string, unknown>
  try {
    const body = await context.request.json()
    if (!body || typeof body !== 'object') return json(null, 400)
    record = body as Record<string, unknown>
  } catch {
    return json(null, 400)
  }
  const name = readText(record.name)
  const unit = readText(record.unit)
  const why = readText(record.why) || null
  const target = readOptionalNumber(record.target)
  const actual = readOptionalNumber(record.actual)
  const show = readShow(record.show_amount)
  if (!name || !unit || show == null || target === undefined || actual === undefined) return json(null, 400)
  if (typeof record.perspective === 'string' && !isPerspective(record.perspective)) return json(null, 400)
  const sentAgg = record.agg
  const agg =
    sentAgg == null || sentAgg === ''
      ? current.agg === 'sum'
        ? 'sum'
        : 'last'
      : sentAgg === 'sum' || sentAgg === 'last'
        ? sentAgg
        : null
  if (agg == null) return json(null, 400)

  await context.env.DB.prepare(
    `UPDATE bsc_metrics
     SET name = ?, unit = ?, target = ?, actual = ?, show_amount = ?, why = ?, agg = ?, updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(
      name,
      unit,
      target == null ? null : String(target),
      current.auto_key === 'decision_rate' ? null : actual == null ? null : String(actual),
      String(show),
      why,
      agg,
      id,
    )
    .run()
  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = metricId(context.params)
  if (!id) return json(null, 400)
  const current = await context.env.DB.prepare(`SELECT id FROM bsc_metrics WHERE id = ?`)
    .bind(id)
    .first<{ id: string }>()
  if (!current) return json(null, 404)
  await context.env.DB.prepare(`DELETE FROM bsc_metrics WHERE id = ?`).bind(id).run()
  return json({ ok: true })
}
