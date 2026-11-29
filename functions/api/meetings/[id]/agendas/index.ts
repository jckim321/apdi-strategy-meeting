import { activeMember, json, requireChair, type Env } from '../../../../../server/gate.ts'

type AgendaRow = {
  id: string
  order_no: number
  title: string
  presenter_email: string | null
  presenter_name: string | null
  minutes: number
  kind: string
  description: string | null
  status: string
}

const agendaSelect = `SELECT agendas.id, agendas.order_no, agendas.title, agendas.presenter_email,
  members.name AS presenter_name, agendas.minutes, agendas.kind, agendas.description, agendas.status
  FROM agendas
  LEFT JOIN members ON members.email = agendas.presenter_email`

function routeId(params: { id?: string | string[] }): string | null {
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  return id?.trim() || null
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeId(context.params)
  if (!meetingId) return json(null, 400)

  const meeting = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string }>()
  if (!meeting) return json(null, 404)

  const rows = await context.env.DB.prepare(
    `${agendaSelect} WHERE agendas.meeting_id = ? ORDER BY agendas.order_no`,
  )
    .bind(meetingId)
    .all<AgendaRow>()

  return json(rows.results ?? [])
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = routeId(context.params)
  const input = await readAgenda(context.request)
  if (!meetingId || !input) return json(null, 400)
  if (!(await meetingExists(context.env, meetingId))) return json(null, 404)
  if (!(await activePresenter(context.env, input.presenter_email))) return json(null, 400)

  const id = crypto.randomUUID()
  const last = await context.env.DB.prepare(
    `SELECT IFNULL(MAX(order_no), 0) AS order_no FROM agendas WHERE meeting_id = ?`,
  )
    .bind(meetingId)
    .first<{ order_no: number }>()

  await context.env.DB.prepare(
    `INSERT INTO agendas (id, meeting_id, order_no, title, presenter_email, minutes, kind, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      meetingId,
      String((last?.order_no ?? 0) + 1),
      input.title,
      input.presenter_email,
      String(input.minutes),
      input.kind,
      input.description,
    )
    .run()

  return json({ id })
}

async function meetingExists(env: Env, meetingId: string) {
  const meeting = await env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string }>()
  return Boolean(meeting)
}

async function activePresenter(env: Env, email: string) {
  const member = await env.DB.prepare(
    `SELECT email FROM members WHERE email = ? AND status = 'active'`,
  )
    .bind(email)
    .first<{ email: string }>()
  return Boolean(member)
}

export async function readAgenda(request: Request): Promise<{
  title: string
  presenter_email: string
  minutes: number
  kind: string
  description: string | null
} | null> {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object') return null
    const record = body as Record<string, unknown>
    const title = typeof record.title === 'string' ? record.title.trim() : ''
    const presenter_email =
      typeof record.presenter_email === 'string' ? record.presenter_email.trim() : ''
    const minutes = typeof record.minutes === 'number' ? record.minutes : Number(record.minutes)
    const kind = typeof record.kind === 'string' ? record.kind : ''
    const description =
      typeof record.description === 'string' && record.description.trim()
        ? record.description.trim()
        : null
    if (!title || !presenter_email || !Number.isInteger(minutes) || minutes < 0) return null
    if (kind !== 'report' && kind !== 'discussion' && kind !== 'decision') return null
    return { title, presenter_email, minutes, kind, description }
  } catch {
    return null
  }
}
