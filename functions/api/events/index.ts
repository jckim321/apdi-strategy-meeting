import { activeMember, json, requireChair, type Env } from '../../../server/gate.ts'
import { optionalPerspective } from '../../../server/bsc.ts'

const categories = ['association', 'education', 'other']

type EventRow = {
  id: string
  title: string
  category: string
  start_date: string
  end_date: string | null
  location: string | null
  memo: string | null
  repeat_yearly: number
  perspective: string | null
  progress: number | null
  shared: number
  hidden: number
  key_plan: number
  plan_status: string
  created_by: string
  created_at: string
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

function readEvent(record: Record<string, unknown>) {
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
}

async function readBody(request: Request) {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    return readEvent(body as Record<string, unknown>)
  } catch {
    return null
  }
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const rows = await context.env.DB.prepare(
    `SELECT id, title, category, start_date, end_date, location, memo, repeat_yearly, perspective, progress,
            shared, hidden, key_plan, plan_status, created_by, created_at
     FROM events
     ORDER BY start_date, rowid`,
  ).all<EventRow>()
  const chair = member.role === 'chair'
  return json({
    events: (rows.results ?? [])
      .filter((row) => chair || Number(row.hidden) !== 1)
      .map((row) => ({
        id: row.id,
        title: row.title,
        category: row.category,
        start_date: row.start_date,
        end_date: row.end_date,
        location: row.location,
        memo: row.memo,
        repeat_yearly: Number(row.repeat_yearly),
        perspective: row.perspective,
        progress: row.progress == null ? null : Number(row.progress),
        key_plan: Number(row.key_plan) === 1 ? 1 : 0,
        plan_status: row.plan_status === 'proposed' ? 'proposed' : 'confirmed',
        ...(chair
          ? { shared: Number(row.shared) === 1 ? 1 : 0, hidden: Number(row.hidden) === 1 ? 1 : 0 }
          : {}),
        created_by: row.created_by,
        created_at: row.created_at,
      })),
  })
}

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const input = await readBody(context.request)
  if (!input) return json(null, 400)
  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO events
       (id, title, category, start_date, end_date, location, memo, repeat_yearly, perspective, progress, hidden, key_plan, plan_status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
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
      chair.email,
    )
    .run()
  return json({ id })
}
