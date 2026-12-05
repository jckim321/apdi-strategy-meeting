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

export async function loadMetrics(env: Env, year: number) {
  const rows = await env.DB.prepare(
    `SELECT id, year, perspective, name, unit, target, actual, show_amount, why, auto_key, sort_no, shared
     FROM bsc_metrics
     WHERE year = ?
     ORDER BY sort_no, rowid`,
  )
    .bind(String(year))
    .all<MetricRow>()
  return rows.results ?? []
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
