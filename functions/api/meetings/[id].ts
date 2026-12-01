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
  const id = routeId(context.params)
  if (!id) return json(null, 400)

  const meeting = await context.env.DB.prepare(
    `SELECT id, round, title, starts_at, location, online_url, description, status,
      (SELECT COUNT(*) FROM attendance WHERE meeting_id = meetings.id AND response = 'yes') AS yes_count
     FROM meetings WHERE id = ?`,
  )
    .bind(id)
    .first<MeetingRow>()
  if (!meeting) return json(null, 404)

  const totalRow = await context.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM members WHERE status = 'active'`,
  ).first<{ total: number }>()
  const mine = await context.env.DB.prepare(
    `SELECT response FROM attendance WHERE meeting_id = ? AND member_email = ?`,
  )
    .bind(id, member.email)
    .first<{ response: string }>()

  return json({
    ...meeting,
    total: totalRow?.total ?? 0,
    mine: mine?.response ?? null,
  })
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = routeId(context.params)
  const input = await readMeeting(context.request)
  if (!id || !input) return json(null, 400)

  const existing = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(id)
    .first<{ id: string }>()
  if (!existing) return json(null, 404)

  await context.env.DB.prepare(
    `UPDATE meetings
     SET round = ?, title = ?, starts_at = ?, location = ?, online_url = ?, description = ?
     WHERE id = ?`,
  )
    .bind(
      String(input.round),
      input.title,
      input.starts_at,
      input.location,
      input.online_url,
      input.description,
      id,
    )
    .run()

  return json({ ok: true })
}

type ObjectList = {
  objects: { key: string }[]
  truncated?: boolean
  cursor?: string
}

type SlideBucket = {
  list(options: { prefix: string; cursor?: string }): Promise<ObjectList>
  delete(key: string): Promise<void>
}

const meetingTables = [
  'slide_questions',
  'slides',
  'transcripts',
  'recordings',
  'ai_drafts',
  'agenda_summaries',
  'decisions',
  'action_items',
  'notes',
  'minutes',
  'evaluations',
  'evaluation_respondents',
  'attendance',
  'agendas',
]

async function deletePrefix(bucket: SlideBucket, prefix: string) {
  let cursor: string | undefined
  do {
    const page = await bucket.list(cursor ? { prefix, cursor } : { prefix })
    for (const object of page.objects ?? []) await bucket.delete(object.key)
    cursor = page.truncated && page.cursor ? page.cursor : undefined
  } while (cursor)
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env & { SLIDES: SlideBucket }
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const id = routeId(context.params)
  if (!id) return json(null, 400)
  const existing = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(id)
    .first<{ id: string }>()
  if (!existing) return json(null, 404)

  await deletePrefix(context.env.SLIDES, `meetings/${id}/`)
  await deletePrefix(context.env.SLIDES, `audio/${id}/`)
  await context.env.DB.prepare(
    `DELETE FROM vote_ballots WHERE vote_id IN (SELECT id FROM votes WHERE meeting_id = ?)`,
  )
    .bind(id)
    .run()
  await context.env.DB.prepare(
    `DELETE FROM vote_voters WHERE vote_id IN (SELECT id FROM votes WHERE meeting_id = ?)`,
  )
    .bind(id)
    .run()
  await context.env.DB.prepare(`DELETE FROM votes WHERE meeting_id = ?`).bind(id).run()
  for (const table of meetingTables) {
    await context.env.DB.prepare(`DELETE FROM ${table} WHERE meeting_id = ?`).bind(id).run()
  }
  await context.env.DB.prepare(`UPDATE proposals SET adopted_meeting_id = NULL WHERE adopted_meeting_id = ?`)
    .bind(id)
    .run()
  const result = await context.env.DB.prepare(`DELETE FROM meetings WHERE id = ?`).bind(id).run()
  if (!result.meta?.changes) return json(null, 404)
  return json({ ok: true })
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
