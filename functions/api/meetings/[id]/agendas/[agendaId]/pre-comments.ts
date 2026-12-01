import { json, type Env } from '../../../../../../server/gate.ts'
import { agendaOf, readRecord, routeParam, trimmed } from '../../minutes/index.ts'
import { readKind, scheduledMember } from '../../pre-comments/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const agendaId = routeParam(context.params, 'agendaId')
  if (!meetingId || !agendaId) return json(null, 400)
  const member = await scheduledMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  if (!(await agendaOf(context.env, meetingId, agendaId))) return json(null, 404)
  const record = await readRecord(context.request)
  const kind = record ? readKind(record.kind) : null
  const content = record ? trimmed(record, 'content') : ''
  if (!kind || !content) return json(null, 400)
  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO pre_comments (id, meeting_id, agenda_id, author_email, kind, content)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, meetingId, agendaId, member.email, kind, content)
    .run()
  return json({ id })
}
