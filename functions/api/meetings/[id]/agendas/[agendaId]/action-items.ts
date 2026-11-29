import { json, type Env } from '../../../../../../server/gate.ts'
import {
  activeOwner,
  agendaOf,
  chairOfMeeting,
  dueDate,
  readRecord,
  routeParam,
  trimmed,
} from '../../minutes/index.ts'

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
  if (!record) return json(null, 400)
  const task = trimmed(record, 'task')
  const owner = trimmed(record, 'owner_email')
  const due = dueDate(record.due_date)
  if (!task || !owner || due === undefined) return json(null, 400)
  if (!(await activeOwner(context.env, owner))) return json(null, 400)

  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO action_items (id, meeting_id, agenda_id, task, owner_email, due_date)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, meetingId, agendaId, task, owner, due)
    .run()
  return json({ id })
}
