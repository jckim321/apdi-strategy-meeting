import { json } from '../../../../../server/gate.ts'
import { chairMeeting, routeParam, type AudioEnv } from './index.ts'

export const onRequestGet = async (context: {
  request: Request
  env: AudioEnv
  params: { id?: string | string[]; recordingId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const recordingId = routeParam(context.params, 'recordingId')
  if (!meetingId || !recordingId) return json(null, 400)
  const meeting = await chairMeeting(context.env, context.request, meetingId)
  if (meeting instanceof Response) return meeting

  const row = await context.env.DB.prepare(
    `SELECT file_key, seq FROM recordings WHERE id = ? AND meeting_id = ?`,
  )
    .bind(recordingId, meetingId)
    .first<{ file_key: string; seq: number }>()
  if (!row) return json(null, 404)

  const object = await context.env.SLIDES.get(row.file_key)
  if (!object?.body) return json(null, 404)

  const download = new URL(context.request.url).searchParams.get('download') === '1'
  const headers = new Headers({
    'Content-Type': 'audio/webm',
    'Cache-Control': 'no-store',
    'Content-Disposition': download ? `attachment; filename="${row.seq}.webm"` : 'inline',
  })
  return new Response(object.body, { headers })
}
