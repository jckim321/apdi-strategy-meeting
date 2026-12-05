import { activeMember, json, type Env } from '../../../server/gate.ts'

type HistoryRow = {
  id: string
  title: string
  scheduled_text: string | null
  link: string | null
  status: string
  created_by: string
  created_at: string
  yes_count: number | string | null
  no_count: number | string | null
}

function countOf(value: unknown) {
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)

  const rows = await context.env.DB.prepare(
    `SELECT id, title, scheduled_text, link, status, created_by, created_at,
            (SELECT COUNT(*) FROM video_responses WHERE call_id = video_calls.id AND response = 'yes') AS yes_count,
            (SELECT COUNT(*) FROM video_responses WHERE call_id = video_calls.id AND response = 'no') AS no_count
     FROM video_calls
     WHERE status = 'closed'
     ORDER BY created_at DESC, rowid DESC`,
  ).all<HistoryRow>()

  return json({
    calls: (rows.results ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      scheduled_text: row.scheduled_text,
      link: row.link,
      status: row.status,
      created_by: row.created_by,
      created_at: row.created_at,
      yes_count: countOf(row.yes_count),
      no_count: countOf(row.no_count),
    })),
  })
}
