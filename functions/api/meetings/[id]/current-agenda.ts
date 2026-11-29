import { json } from '../../../../server/gate.ts'
import { chairMeeting, routeParam, type AudioEnv } from './recordings/index.ts'

export const onRequestPut = async (context: {
  request: Request
  env: AudioEnv
  params: { id?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await chairMeeting(context.env, context.request, meetingId, true)
  if (meeting instanceof Response) return meeting

  let agendaId = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && 'agenda_id' in body && typeof body.agenda_id === 'string') {
      agendaId = body.agenda_id.trim()
    }
  } catch {
    return json(null, 400)
  }
  if (!agendaId) return json(null, 400)
  const agenda = await context.env.DB.prepare(`SELECT id FROM agendas WHERE id = ? AND meeting_id = ?`)
    .bind(agendaId, meetingId)
    .first<{ id: string }>()
  if (!agenda) return json(null, 400)

  await context.env.DB.prepare(`UPDATE meetings SET current_agenda_id = ? WHERE id = ?`)
    .bind(agendaId, meetingId)
    .run()
  return json({ ok: true })
}