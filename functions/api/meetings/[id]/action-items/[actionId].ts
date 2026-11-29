import { json, type Env } from '../../../../../server/gate.ts'
import {
  activeOwner,
  chairOfMeeting,
  dueDate,
  readRecord,
  routeParam,
  trimmed,
} from '../minutes/index.ts'

async function existing(env: Env, meetingId: string, actionId: string) {
  return env.DB.prepare(`SELECT id FROM action_items WHERE id = ? AND meeting_id = ?`)
    .bind(actionId, meetingId)
    .first<{ id: string }>()
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; actionId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const actionId = routeParam(context.params, 'actionId')
  if (!meetingId || !actionId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  if (!(await existing(context.env, meetingId, actionId))) return json(null, 404)

  const record = await readRecord(context.request)
  if (!record) return json(null, 400)
  const task = trimmed(record, 'task')
  const owner = trimmed(record, 'owner_email')
  const due = dueDate(record.due_date)
  if (!task || !owner || due === undefined) return json(null, 400)
  if (!(await activeOwner(context.env, owner))) return json(null, 400)

  await context.env.DB.prepare(
    `UPDATE action_items SET task = ?, owner_email = ?, due_date = ? WHERE id = ? AND meeting_id = ?`,
  )
    .bind(task, owner, due, actionId, meetingId)
    .run()
  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; actionId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const actionId = routeParam(context.params, 'actionId')
  if (!meetingId || !actionId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  if (!(await existing(context.env, meetingId, actionId))) return json(null, 404)

  await context.env.DB.prepare(`DELETE FROM action_items WHERE id = ? AND meeting_id = ?`)
    .bind(actionId, meetingId)
    .run()
  return json({ ok: true })
}
