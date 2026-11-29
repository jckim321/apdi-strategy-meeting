import { json } from '../../../../server/gate.ts'
import { chairMeeting, routeParam, writeSession, type AudioEnv } from './recordings/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: AudioEnv
  params: { id?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)

  let state = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && 'state' in body && typeof body.state === 'string') {
      state = body.state.trim()
    }
  } catch {
    return json(null, 400)
  }
  if (state !== 'recording' && state !== 'paused' && state !== 'idle') return json(null, 400)

  const meeting = await chairMeeting(context.env, context.request, meetingId, state !== 'idle')
  if (meeting instanceof Response) return meeting
  await writeSession(context.env, meetingId, state)
  return json({ ok: true })
}
