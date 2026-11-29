import { json, type Env } from '../../../../../server/gate.ts'
import { chairOfMeeting, readRecord, routeParam } from './index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair

  const record = await readRecord(context.request)
  const status = record && typeof record.status === 'string' ? record.status.trim() : ''
  if (status !== 'draft' && status !== 'confirmed') return json(null, 400)

  if (status === 'confirmed') {
    await context.env.DB.prepare(
      `INSERT INTO minutes (meeting_id, status, confirmed_at)
       VALUES (?, 'confirmed', datetime('now'))
       ON CONFLICT(meeting_id) DO UPDATE SET status = 'confirmed', confirmed_at = datetime('now')`,
    )
      .bind(meetingId)
      .run()
  } else {
    await context.env.DB.prepare(
      `INSERT INTO minutes (meeting_id, status, confirmed_at)
       VALUES (?, 'draft', NULL)
       ON CONFLICT(meeting_id) DO UPDATE SET status = 'draft', confirmed_at = NULL`,
    )
      .bind(meetingId)
      .run()
  }
  return json({ ok: true })
}
