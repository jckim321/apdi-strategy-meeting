import { json, requireChair, type Env } from '../../../server/gate.ts'
import { optionalPerspective } from '../../../server/bsc.ts'

const categories = ['association', 'education', 'other']

function routeId(params: { id?: string | string[] }) {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

function readText(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function readDate(value: unknown) {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined
  return value
}

function readRepeat(value: unknown) {
  if (value === 1 || value === '1' || value === true) return 1
  if (value == null || value === '' || value === 0 || value === '0' || value === false) return 0
  return undefined
}

function readHidden(value: unknown) {
  if (value === 1 || value === '1' || value === true) return 1
  if (value == null || value === '' || value === 0 || value === '0' || value === false) return 0
  return undefined
}

function readKeyPlan(value: unknown) {
  if (value === 1 || value === '1' || value === true) return 1
  if (value == null || value === '' || value === 0 || value === '0' || value === false) return 0
  return undefined
}

function readPlanStatus(value: unknown) {
  if (value == null || value === '' || value === 'confirmed') return 'confirmed'
  if (value === 'proposed') return 'proposed'
  return undefined
}

function readProgress(value: unknown) {
  if (value == null || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(number) || number < 0 || number > 100) return undefined
  return number
}

async function readBody(request: Request) {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    const title = readText(record.title)
    const category = readText(record.category)
    const start = readDate(record.start_date)
    const end = readDate(record.end_date)
    const repeat = readRepeat(record.repeat_yearly)
    const perspective = optionalPerspective(record.perspective)
    const progress = readProgress(record.progress)
    const hidden = readHidden(record.hidden)
    const keyPlan = readKeyPlan(record.key_plan)
    const planStatus = readPlanStatus(record.plan_status)
    if (!title || !categories.includes(category) || !start || end === undefined || repeat === undefined) return null
    if (perspective === undefined || progress === undefined || hidden === undefined) return null
    if (keyPlan === undefined || planStatus === undefined) return null
    if (end && end < start) return null
    const optional = (key: string) => {
      const value = readText(record[key])
      return value || null
    }
    return {
      title,
      category,
      start_date: start,
      end_date: end,
      location: optional('location'),
      memo: optional('memo'),
      repeat_yearly: repeat,
      perspective,
      progress,
      hidden,
      key_plan: keyPlan,
      plan_status: planStatus,
    }
  } catch {
    return null
  }
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = routeId(context.params)
  if (!id) return json(null, 400)
  const current = await context.env.DB.prepare(`SELECT id FROM events WHERE id = ?`).bind(id).first<{ id: string }>()
  if (!current) return json(null, 404)
  const input = await readBody(context.request)
  if (!input) return json(null, 400)
  await context.env.DB.prepare(
    `UPDATE events
     SET title = ?, category = ?, start_date = ?, end_date = ?, location = ?, memo = ?,
         repeat_yearly = ?, perspective = ?, progress = ?, hidden = ?, key_plan = ?, plan_status = ?
     WHERE id = ?`,
  )
    .bind(
      input.title,
      input.category,
      input.start_date,
      input.end_date,
      input.location,
      input.memo,
      String(input.repeat_yearly),
      input.perspective,
      input.progress == null ? null : String(input.progress),
      String(input.hidden),
      String(input.key_plan),
      input.plan_status,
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
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = routeId(context.params)
  if (!id) return json(null, 400)
  const current = await context.env.DB.prepare(`SELECT id FROM events WHERE id = ?`).bind(id).first<{ id: string }>()
  if (!current) return json(null, 404)
  await context.env.DB.prepare(`DELETE FROM events WHERE id = ?`).bind(id).run()
  return json({ ok: true })
}
