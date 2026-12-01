import { activeMember, json, type Env } from '../../../../../../server/gate.ts'
import { dueDate, meetingExists, readRecord, routeParam, trimmed } from '../../minutes/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; decisionId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const decisionId = routeParam(context.params, 'decisionId')
  if (!meetingId || !decisionId) return json(null, 400)
  if (!(await meetingExists(context.env, meetingId))) return json(null, 404)

  const decision = await context.env.DB.prepare(
    `SELECT id, agenda_id FROM decisions WHERE id = ? AND meeting_id = ?`,
  )
    .bind(decisionId, meetingId)
    .first<{ id: string; agenda_id: string }>()
  if (!decision) return json(null, 404)

  const record = await readRecord(context.request)
  if (!record) return json(null, 400)
  const task = trimmed(record, 'task')
  const due = dueDate(record.due_date)
  if (!task || !due) return json(null, 400)

  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO action_items
       (id, meeting_id, agenda_id, task, owner_email, due_date, decision_id, volunteered, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
  )
    .bind(id, meetingId, decision.agenda_id, task, member.email, due, decision.id, '1')
    .run()
  return json({ id })
}
