import { json } from '../../../../../../server/gate.ts'
import { QUOTA_MESSAGE, transcribeRecording, type AiEnv } from '../../../../../../server/ai.ts'
import { chairOfMeeting, routeParam } from '../../minutes/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: AiEnv
  params: { id?: string | string[]; recordingId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const recordingId = routeParam(context.params, 'recordingId')
  if (!meetingId || !recordingId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair

  const recording = await context.env.DB.prepare(
    `SELECT id FROM recordings WHERE id = ? AND meeting_id = ?`,
  )
    .bind(recordingId, meetingId)
    .first<{ id: string }>()
  if (!recording) return json(null, 404)

  const result = await transcribeRecording(context.env, recordingId)
  if (result.ok) return json({ text: result.text })
  if (result.quota) return json({ message: QUOTA_MESSAGE }, 429)
  if (result.missing) return json(null, 404)
  return json({ message: result.message }, 400)
}
