import { json, type Env } from '../../../../../../server/gate.ts'
import { optionalPerspective } from '../../../../../../server/bsc.ts'
import { agendaOf, chairOfMeeting, readRecord, routeParam, trimmed } from '../../minutes/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const agendaId = routeParam(context.params, 'agendaId')
  if (!meetingId || !agendaId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  if (!(await agendaOf(context.env, meetingId, agendaId))) return json(null, 404)

  const record = await readRecord(context.request)
  const content = record ? trimmed(record, 'content') : ''
  if (!content) return json(null, 400)
  const perspective = optionalPerspective(record?.perspective)
  if (perspective === undefined) return json(null, 400)

  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO decisions (id, meeting_id, agenda_id, content, perspective) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, meetingId, agendaId, content, perspective)
    .run()
  return json({ id })
}
