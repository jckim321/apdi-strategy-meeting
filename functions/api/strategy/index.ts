import { json, type Env } from '../../../server/gate.ts'
import { requireStrategy } from '../../../server/strategyLock.ts'
import {
  activeBscYear,
  decisionActual,
  isPerspective,
  loadMetrics,
  loadYears,
  seoulYear,
  viewMetric,
} from '../../../server/bsc.ts'

function readYear(url: string) {
  const value = new URL(url).searchParams.get('year')
  if (!value) return seoulYear()
  const year = Number(value)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null
  return year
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

async function readMetric(request: Request) {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object') return null
    const record = body as Record<string, unknown>
    const perspective = typeof record.perspective === 'string' ? record.perspective : ''
    const name = readText(record.name)
    const unit = readText(record.unit)
    const why = readText(record.why) || null
    const target = readOptionalNumber(record.target)
    const actual = readOptionalNumber(record.actual)
    const show = readShow(record.show_amount)
    const year = typeof record.year === 'number' ? record.year : Number(record.year)
    if (!isPerspective(perspective) || !name || !unit || show == null) return null
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return null
    if (target === undefined || actual === undefined) return null
    return { year, perspective, name, unit, why, target, actual, show }
  } catch {
    return null
  }
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await requireStrategy(context.env, context.request)
  if (member instanceof Response) return member
  const year = readYear(context.request.url)
  if (year == null) return json(null, 400)
  const chair = true
  const autoActual = await decisionActual(context.env)
  const rows = await loadMetrics(context.env, year)
  return json({
    year,
    years: await loadYears(context.env),
    active_year: await activeBscYear(context.env),
    chair,
    metrics: rows.map((row) => viewMetric(row, chair, autoActual)),
  })
}

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  const input = await readMetric(context.request)
  if (!input) return json(null, 400)

  const last = await context.env.DB.prepare(
    `SELECT IFNULL(MAX(sort_no), 0) AS sort_no FROM bsc_metrics WHERE year = ? AND perspective = ?`,
  )
    .bind(String(input.year), input.perspective)
    .first<{ sort_no: number }>()
  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO bsc_metrics
       (id, year, perspective, name, unit, target, actual, show_amount, why, auto_key, sort_no, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, datetime('now'))`,
  )
    .bind(
      id,
      String(input.year),
      input.perspective,
      input.name,
      input.unit,
      input.target == null ? null : String(input.target),
      input.actual == null ? null : String(input.actual),
      String(input.show),
      input.why,
      String(Number(last?.sort_no ?? 0) + 1),
    )
    .run()
  return json({ id })
}
