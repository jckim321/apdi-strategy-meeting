import { activeMember, json, requireChair, type Env } from '../../../server/gate.ts'

type MeetingRow = {
  id: string
  round: number
  title: string
  starts_at: string
  location: string | null
  online_url: string | null
  description: string | null
  status: string
  yes_count: number
}

const meetingSelect = `SELECT id, round, title, starts_at, location, online_url, description, status,
  (SELECT COUNT(*) FROM attendance WHERE meeting_id = meetings.id AND response = 'yes') AS yes_count
  FROM meetings`

export const onRequestGet = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)

  const totalRow = await context.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM members WHERE status = 'active'`,
  ).first<{ total: number }>()
  const rows = await context.env.DB.prepare(
    `${meetingSelect} ORDER BY starts_at`,
  ).all<MeetingRow>()
  const meetings = rows.results ?? []

  return json({
    total: totalRow?.total ?? 0,
    upcoming: meetings.filter((meeting) => meeting.status !== 'ended'),
    past: meetings.filter((meeting) => meeting.status === 'ended').reverse(),
  })
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair

  const input = await readMeeting(context.request)
  if (!input) return json(null, 400)

  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO meetings (id, round, title, starts_at, location, online_url, description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      String(input.round),
      input.title,
      input.starts_at,
      input.location,
      input.online_url,
      input.description,
    )
    .run()

  const created = await context.env.DB.prepare(
    `${meetingSelect} WHERE id = ?`,
  )
    .bind(id)
    .first<MeetingRow>()

  return json(created)
}

async function readMeeting(request: Request): Promise<{
  round: number
  title: string
  starts_at: string
  location: string | null
  online_url: string | null
  description: string | null
} | null> {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object') return null
    const record = body as Record<string, unknown>
    const title = typeof record.title === 'string' ? record.title.trim() : ''
    const starts_at = typeof record.starts_at === 'string' ? record.starts_at.trim() : ''
    const round = typeof record.round === 'number' ? record.round : Number(record.round)
    if (!title || !starts_at || !Number.isInteger(round) || round < 1) return null
    const optional = (key: string) => {
      const value = record[key]
      if (typeof value !== 'string') return null
      const trimmed = value.trim()
      return trimmed ? trimmed : null
    }
    return {
      round,
      title,
      starts_at,
      location: optional('location'),
      online_url: optional('online_url'),
      description: optional('description'),
    }
  } catch {
    return null
  }
}
