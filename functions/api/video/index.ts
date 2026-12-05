import { activeMember, json, requireChair, type Env } from '../../../server/gate.ts'

type CallRow = {
  id: string
  title: string
  scheduled_text: string | null
  link: string | null
  status: string
  created_by: string
  created_at: string
}

type MemberRow = {
  email: string
  name: string
  role: string
  has_photo: number | string | null
  response: string | null
}

function textOrNull(value: unknown) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function flag(value: unknown) {
  return Number(value) === 1 ? 1 : 0
}

async function openCall(env: Env) {
  return env.DB.prepare(
    `SELECT id, title, scheduled_text, link, status, created_by, created_at
     FROM video_calls
     WHERE status = 'open'
     ORDER BY created_at DESC, rowid DESC
     LIMIT 1`,
  ).first<CallRow>()
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)

  const call = await openCall(context.env)
  const mine = call
    ? await context.env.DB.prepare(
        `SELECT response FROM video_responses WHERE call_id = ? AND member_id = ?`,
      )
        .bind(call.id, member.email)
        .first<{ response: string }>()
    : null
  const rows = await context.env.DB.prepare(
    `SELECT members.email, members.name, members.role,
            CASE WHEN members.photo_key IS NOT NULL AND members.photo_key != '' THEN 1 ELSE 0 END AS has_photo,
            video_responses.response AS response
     FROM members
     LEFT JOIN video_responses
       ON video_responses.member_id = members.email AND video_responses.call_id = ?
     WHERE members.status = 'active'
     ORDER BY members.name`,
  )
    .bind(call?.id ?? '')
    .all<MemberRow>()
  const members = (rows.results ?? []).map((row) => ({
    email: row.email,
    name: row.name,
    role: row.role,
    has_photo: flag(row.has_photo),
    response: row.response === 'yes' || row.response === 'no' ? row.response : null,
  }))

  if (!call) return json({ call: null, members })

  return json({
    call: {
      ...call,
      my_response: mine?.response === 'yes' || mine?.response === 'no' ? mine.response : null,
    },
    members,
  })
}

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair

  let title = ''
  let scheduled_text: string | null = null
  let link: string | null = null
  try {
    const body = await context.request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json(null, 400)
    const record = body as Record<string, unknown>
    title = typeof record.title === 'string' ? record.title.trim() : ''
    scheduled_text = textOrNull(record.scheduled_text)
    link = textOrNull(record.link)
  } catch {
    return json(null, 400)
  }
  if (!title) return json(null, 400)

  const existing = await openCall(context.env)
  if (existing) return json(null, 400)

  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO video_calls (id, title, scheduled_text, link, created_by)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, title, scheduled_text, link, chair.email)
    .run()

  const created = await context.env.DB.prepare(
    `SELECT id, title, scheduled_text, link, status, created_by, created_at
     FROM video_calls WHERE id = ?`,
  )
    .bind(id)
    .first<CallRow>()
  return json(created)
}
