import { json, requireChair, type Env } from '../../../../server/gate.ts'
import { routeParam } from './minutes/index.ts'

type LogRow = { name: string | null; count: number; seconds: number | null }

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string }>()
  if (!meeting) return json(null, 404)

  const rows = await context.env.DB.prepare(
    `SELECT members.name AS name, COUNT(*) AS count,
            SUM(CAST(strftime('%s', ended_at) AS INTEGER) - CAST(strftime('%s', started_at) AS INTEGER)) AS seconds
     FROM speak_requests
     LEFT JOIN members ON members.email = speak_requests.member_email
     WHERE speak_requests.meeting_id = ?
       AND speak_requests.started_at IS NOT NULL
       AND speak_requests.ended_at IS NOT NULL
       AND speak_requests.status IN ('done', 'skipped')
     GROUP BY speak_requests.member_email
     ORDER BY members.name`,
  )
    .bind(meetingId)
    .all<LogRow>()

  return json({
    members: (rows.results ?? []).map((row) => ({
      name: row.name,
      count: Number(row.count) || 0,
      seconds: Math.max(0, Number(row.seconds) || 0),
    })),
  })
}
