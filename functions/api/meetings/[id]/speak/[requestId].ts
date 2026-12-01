import { json, requireChair, type Env } from '../../../../../server/gate.ts'
import { readRecord, routeParam } from '../minutes/index.ts'
import { liveMeeting } from './index.ts'

const actions = ['start', 'done', 'skip']

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; requestId?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = routeParam(context.params, 'id')
  const requestId = routeParam(context.params, 'requestId')
  if (!meetingId || !requestId) return json(null, 400)
  const meeting = await liveMeeting(context.env, meetingId)
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'live') return json(null, 403)

  const record = await readRecord(context.request)
  const action = record ? record.action : ''
  if (typeof action !== 'string' || !actions.includes(action)) return json(null, 400)

  const row = await context.env.DB.prepare(
    `SELECT id, status FROM speak_requests WHERE id = ? AND meeting_id = ?`,
  )
    .bind(requestId, meetingId)
    .first<{ id: string; status: string }>()
  if (!row) return json(null, 404)
  if (action === 'start' && row.status !== 'waiting') return json(null, 403)
  if (action === 'done' && row.status !== 'speaking') return json(null, 403)
  if (action === 'skip' && row.status !== 'waiting' && row.status !== 'speaking') return json(null, 403)

  if (action === 'start') {
    await context.env.DB.prepare(
      `UPDATE speak_requests
       SET status = 'done', ended_at = datetime('now')
       WHERE meeting_id = ? AND status = 'speaking'`,
    )
      .bind(meetingId)
      .run()
    const started = await context.env.DB.prepare(
      `UPDATE speak_requests
       SET status = 'speaking',
           started_at = datetime('now'),
           agenda_id = COALESCE((SELECT current_agenda_id FROM meetings WHERE id = ?), agenda_id)
       WHERE id = ? AND meeting_id = ? AND status = 'waiting'`,
    )
      .bind(meetingId, requestId, meetingId)
      .run()
    if (!started.meta?.changes) return json(null, 403)
    return json({ ok: true })
  }

  const next = action === 'done' ? 'done' : 'skipped'
  const updated = await context.env.DB.prepare(
    `UPDATE speak_requests SET status = ?, ended_at = datetime('now') WHERE id = ? AND meeting_id = ?`,
  )
    .bind(next, requestId, meetingId)
    .run()
  if (!updated.meta?.changes) return json(null, 404)
  return json({ ok: true })
}
