import { json, type Env } from '../../../../server/gate.ts'
import { requireStrategy } from '../../../../server/strategyLock.ts'

function param(params: Record<string, string | string[] | undefined>, key: string) {
  const value = params[key]
  const id = Array.isArray(value) ? value[0] : value
  return id?.trim() || null
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = param(context.params, 'id')
  if (!id) return json(null, 400)

  let direction = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && 'direction' in body && typeof body.direction === 'string') {
      direction = body.direction
    }
  } catch {
    return json(null, 400)
  }
  if (direction !== 'up' && direction !== 'down') return json(null, 400)

  const current = await context.env.DB.prepare(
    `SELECT id, year, perspective, sort_no FROM bsc_metrics WHERE id = ?`,
  )
    .bind(id)
    .first<{ id: string; year: number; perspective: string; sort_no: number }>()
  if (!current) return json(null, 404)

  const rows = await context.env.DB.prepare(
    `SELECT id, sort_no FROM bsc_metrics WHERE year = ? AND perspective = ? ORDER BY sort_no, rowid`,
  )
    .bind(String(current.year), current.perspective)
    .all<{ id: string; sort_no: number }>()
  const list = rows.results ?? []
  const index = list.findIndex((item) => item.id === id)
  const neighbor = direction === 'up' ? index - 1 : index + 1
  if (index < 0 || neighbor < 0 || neighbor >= list.length) return json(null, 400)

  const other = list[neighbor]
  const here = list[index]
  await context.env.DB.prepare(`UPDATE bsc_metrics SET sort_no = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(String(other.sort_no), here.id)
    .run()
  await context.env.DB.prepare(`UPDATE bsc_metrics SET sort_no = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(String(here.sort_no), other.id)
    .run()
  return json({ ok: true })
}
