import type { Env } from './gate.ts'

export const perspectiveOrder = ['financial', 'customer', 'process', 'growth'] as const

export type Perspective = (typeof perspectiveOrder)[number]

export type MetricRow = {
  id: string
  year: number
  perspective: string
  name: string
  unit: string
  target: number | null
  actual: number | null
  show_amount: number
  why: string | null
  auto_key: string | null
  sort_no: number
  shared?: number
  agg: string
  months: (number | null)[]
}

export function seoulYear(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric' }).format(now))
}

export function asNumber(value: unknown) {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function achievement(actual: number | null, target: number | null) {
  if (actual == null || target == null || target <= 0) return null
  return Math.round((actual / target) * 100)
}

export function isPerspective(value: string): value is Perspective {
  return (perspectiveOrder as readonly string[]).includes(value)
}

export function optionalPerspective(value: unknown) {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !isPerspective(value)) return undefined
  return value
}

export async function decisionActual(env: Env) {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done
     FROM action_items`,
  ).first<{ total: number; done: number }>()
  const total = Number(row?.total ?? 0)
  if (!Number.isFinite(total) || total <= 0) return null
  return Math.round((Number(row?.done ?? 0) / total) * 100)
}

function emptyMonths() {
  return Array.from({ length: 12 }, () => null) as (number | null)[]
}

function rolledActual(agg: string, months: (number | null)[], stored: number | null) {
  let latest = 0
  let latestValue: number | null = null
  let sum = 0
  let count = 0
  for (let index = 0; index < months.length; index += 1) {
    const value = months[index]
    if (value == null) continue
    count += 1
    sum += value
    if (index + 1 >= latest) {
      latest = index + 1
      latestValue = value
    }
  }
  if (count === 0) return stored
  return agg === 'sum' ? sum : latestValue
}

export async function loadMetrics(env: Env, year: number) {
  const rows = await env.DB.prepare(
    `SELECT id, year, perspective, name, unit, target, actual, show_amount, why, auto_key, sort_no, shared, agg
     FROM bsc_metrics
     WHERE year = ?
     ORDER BY sort_no, rowid`,
  )
    .bind(String(year))
    .all<MetricRow>()
  const list = rows.results ?? []
  const monthly = await env.DB.prepare(
    `SELECT bsc_monthly.metric_id AS metric_id, bsc_monthly.month AS month, bsc_monthly.value AS value
     FROM bsc_monthly
     JOIN bsc_metrics ON bsc_metrics.id = bsc_monthly.metric_id
     WHERE bsc_metrics.year = ?`,
  )
    .bind(String(year))
    .all<{ metric_id: string; month: number; value: number }>()
  const byMetric = new Map<string, (number | null)[]>()
  for (const row of monthly.results ?? []) {
    const month = Number(row.month)
    if (!Number.isInteger(month) || month < 1 || month > 12) continue
    const months = byMetric.get(row.metric_id) ?? emptyMonths()
    months[month - 1] = asNumber(row.value)
    byMetric.set(row.metric_id, months)
  }
  return list.map((row) => {
    const months = byMetric.get(row.id) ?? emptyMonths()
    const agg = row.agg === 'sum' ? 'sum' : 'last'
    return { ...row, agg, months, actual: rolledActual(agg, months, asNumber(row.actual)) }
  })
}

export function yearWindow(now = new Date()) {
  const year = seoulYear(now)
  return [year - 1, year, year + 1, year + 2]
}

export async function loadYears(env: Env) {
  const rows = await env.DB.prepare(`SELECT DISTINCT year FROM bsc_metrics ORDER BY year`).all<{ year: number }>()
  const years = new Set(
    (rows.results ?? []).map((row) => Number(row.year)).filter((year) => Number.isFinite(year)),
  )
  for (const year of yearWindow()) years.add(year)
  return [...years].sort((a, b) => a - b)
}

export async function activeBscYear(env: Env) {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'bsc_active_year'`).first<{
    value: string | null
  }>()
  const text = row?.value?.trim() ?? ''
  if (text) {
    const year = Number(text)
    if (Number.isInteger(year) && year >= 2000 && year <= 2100) return year
  }
  return seoulYear()
}

export function viewMetric(row: MetricRow, chair: boolean, autoActual: number | null) {
  const actual = row.auto_key === 'decision_rate' ? autoActual : asNumber(row.actual)
  const target = asNumber(row.target)
  const shown = Number(row.show_amount) === 1
  const base = {
    id: row.id,
    perspective: row.perspective,
    name: row.name,
    unit: row.unit,
    why: row.why,
    auto_key: row.auto_key,
    sort_no: Number(row.sort_no),
    rate: achievement(actual, target),
    waiting: target != null && actual == null ? 1 : 0,
    shared: Number(row.shared) === 1 ? 1 : 0,
    agg: row.agg === 'sum' ? 'sum' : 'last',
    months: Array.isArray(row.months) ? row.months : emptyMonths(),
  }
  if (!chair && !shown) return base
  return {
    ...base,
    show_amount: shown ? 1 : 0,
    target,
    actual,
  }
}

export function homeBsc(rows: MetricRow[], autoActual: number | null) {
  return perspectiveOrder.map((perspective) => {
    const scored = rows
      .filter((row) => row.perspective === perspective)
      .map((row) => {
        const actual = row.auto_key === 'decision_rate' ? autoActual : asNumber(row.actual)
        const target = asNumber(row.target)
        return {
          name: row.name,
          unit: row.unit,
          target,
          rate: achievement(actual, target),
          waiting: target != null && actual == null,
        }
      })
    const usable = scored.filter((item) => item.rate != null)
    const score =
      usable.length > 0
        ? Math.round(usable.reduce((sum, item) => sum + Math.min(100, item.rate ?? 0), 0) / usable.length)
        : null
    return {
      perspective,
      score,
      waiting: scored.some((item) => item.waiting),
      metrics: scored.slice(0, 2).map((item) => ({
        name: item.name,
        unit: item.unit,
        target: item.target,
        rate: item.rate,
        waiting: item.waiting,
      })),
    }
  })
}
