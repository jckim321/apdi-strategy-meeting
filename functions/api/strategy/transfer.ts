import { json, type Env } from '../../../server/gate.ts'
import { requireStrategy } from '../../../server/strategyLock.ts'

type MetricRow = {
  id: string
  perspective: string
  name: string
  unit: string
  target: number | null
  show_amount: number
  why: string | null
  sort_no: number
}

function readYear(value: unknown) {
  const year = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null
  return year
}

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  let from: number | null = null
  let to: number | null = null
  let mode = ''
  try {
    const body = await context.request.json()
    if (!body || typeof body !== 'object') return json(null, 400)
    const record = body as { from?: unknown; to?: unknown; mode?: unknown }
    from = readYear(record.from)
    to = readYear(record.to)
    mode = typeof record.mode === 'string' ? record.mode : ''
  } catch {
    return json(null, 400)
  }
  if (from == null || to == null || from === to || (mode !== 'copy' && mode !== 'move')) return json(null, 400)

  const source = await context.env.DB.prepare(
    `SELECT id, perspective, name, unit, target, show_amount, why, sort_no
     FROM bsc_metrics WHERE year = ? ORDER BY sort_no, rowid`,
  )
    .bind(String(from))
    .all<MetricRow>()
  const target = await context.env.DB.prepare(`SELECT name FROM bsc_metrics WHERE year = ?`)
    .bind(String(to))
    .all<{ name: string }>()
  const names = new Set((target.results ?? []).map((row) => row.name))
  let done = 0
  let skipped = 0
  for (const row of source.results ?? []) {
    if (names.has(row.name)) {
      skipped += 1
      continue
    }
    names.add(row.name)
    if (mode === 'copy') {
      await context.env.DB.prepare(
        `INSERT INTO bsc_metrics
           (id, year, perspective, name, unit, target, actual, show_amount, why, auto_key, sort_no)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?)`,
      )
        .bind(
          crypto.randomUUID(),
          String(to),
          row.perspective,
          row.name,
          row.unit,
          row.target == null ? null : String(row.target),
          String(row.show_amount),
          row.why,
          String(row.sort_no),
        )
        .run()
    } else {
      await context.env.DB.prepare(`UPDATE bsc_metrics SET year = ? WHERE id = ?`).bind(String(to), row.id).run()
    }
    done += 1
  }
  return json({ done, skipped })
}
