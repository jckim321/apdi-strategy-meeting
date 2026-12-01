import { json, type Env } from '../../../../server/gate.ts'
import { activeBscYear, isPerspective } from '../../../../server/bsc.ts'
import { requireStrategy } from '../../../../server/strategyLock.ts'
import { ideaId } from '../../ideas/index.ts'

const statuses = ['reviewing', 'adopted', 'archived']

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function readDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return value
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = ideaId(context.params)
  if (!id) return json(null, 400)
  const current = await context.env.DB.prepare(
    `SELECT id, perspective, title, status, linked_metric_id, linked_event_id FROM strategy_ideas WHERE id = ?`,
  )
    .bind(id)
    .first<{
      id: string
      perspective: string
      title: string
      status: string
      linked_metric_id: string | null
      linked_event_id: string | null
    }>()
  if (!current) return json(null, 404)
  let record: Record<string, unknown> | null = null
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && !Array.isArray(body)) record = body as Record<string, unknown>
  } catch {
    record = null
  }
  const status = record && typeof record.status === 'string' ? record.status : ''
  if (!statuses.includes(status)) return json(null, 400)
  const note = text(record?.chair_note) || null
  let metricId = current.linked_metric_id
  let eventId = current.linked_event_id
  if (status === 'adopted') {
    const mode = record && typeof record.mode === 'string' ? record.mode : ''
    if (mode !== 'metric' && mode !== 'event' && mode !== 'record') return json(null, 400)
    if (mode === 'metric' && !metricId) {
      if (!isPerspective(current.perspective)) return json(null, 400)
      const year = await activeBscYear(context.env)
      const last = await context.env.DB.prepare(
        `SELECT IFNULL(MAX(sort_no), 0) AS sort_no FROM bsc_metrics WHERE year = ? AND perspective = ?`,
      )
        .bind(String(year), current.perspective)
        .first<{ sort_no: number }>()
      metricId = crypto.randomUUID()
      await context.env.DB.prepare(
        `INSERT INTO bsc_metrics
           (id, year, perspective, name, unit, target, actual, show_amount, why, auto_key, sort_no, shared, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, ?, ?, datetime('now'))`,
      )
        .bind(
          metricId,
          String(year),
          current.perspective,
          current.title,
          '',
          '1',
          String(Number(last?.sort_no ?? 0) + 1),
          '0',
        )
        .run()
    }
    if (mode === 'event' && !eventId) {
      const start = readDate(record?.start_date)
      if (!start || !isPerspective(current.perspective)) return json(null, 400)
      eventId = crypto.randomUUID()
      await context.env.DB.prepare(
        `INSERT INTO events
           (id, title, category, start_date, end_date, location, memo, repeat_yearly, perspective, progress, created_by)
         VALUES (?, ?, 'association', ?, NULL, NULL, NULL, ?, ?, NULL, ?)`,
      )
        .bind(eventId, current.title, start, '0', current.perspective, chair.email)
        .run()
    }
  }
  await context.env.DB.prepare(
    `UPDATE strategy_ideas
     SET status = ?, chair_note = ?, linked_metric_id = ?, linked_event_id = ?, updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(status, note, metricId, eventId, id)
    .run()
  return json({ ok: true })
}
