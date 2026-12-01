import { activeMember, json, type Env } from '../../../../../../server/gate.ts'
import { meetingExists, readRecord, routeParam, trimmed } from '../../minutes/index.ts'

function wholeProgress(value: unknown) {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN
  if (!Number.isInteger(number) || number < 0 || number > 100) return null
  return number
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; actionId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const actionId = routeParam(context.params, 'actionId')
  if (!meetingId || !actionId) return json(null, 400)
  if (!(await meetingExists(context.env, meetingId))) return json(null, 404)

  const action = await context.env.DB.prepare(
    `SELECT id FROM action_items WHERE id = ? AND meeting_id = ?`,
  )
    .bind(actionId, meetingId)
    .first<{ id: string }>()
  if (!action) return json(null, 404)

  const rows = await context.env.DB.prepare(
    `SELECT action_updates.id, members.name AS author_name, action_updates.progress,
            action_updates.note, action_updates.created_at
     FROM action_updates
     LEFT JOIN members ON members.email = action_updates.author_email
     WHERE action_updates.action_id = ?
     ORDER BY action_updates.created_at, action_updates.rowid`,
  )
    .bind(actionId)
    .all<{ id: string; author_name: string | null; progress: number; note: string; created_at: string }>()

  return json({
    updates: (rows.results ?? []).map((row) => ({
      id: row.id,
      author_name: row.author_name,
      progress: Number(row.progress),
      note: row.note,
      created_at: row.created_at,
    })),
  })
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; actionId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const actionId = routeParam(context.params, 'actionId')
  if (!meetingId || !actionId) return json(null, 400)
  if (!(await meetingExists(context.env, meetingId))) return json(null, 404)

  const action = await context.env.DB.prepare(
    `SELECT owner_email FROM action_items WHERE id = ? AND meeting_id = ?`,
  )
    .bind(actionId, meetingId)
    .first<{ owner_email: string | null }>()
  if (!action) return json(null, 404)
  if (member.role !== 'chair' && action.owner_email !== member.email) return json(null, 403)

  const record = await readRecord(context.request)
  if (!record) return json(null, 400)
  const progress = wholeProgress(record.progress)
  const note = trimmed(record, 'note')
  if (progress == null || !note) return json(null, 400)
  const complete = progress === 100 && record.complete === true

  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO action_updates (id, action_id, author_email, progress, note) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, actionId, member.email, String(progress), note)
    .run()
  await context.env.DB.prepare(
    `UPDATE action_items
     SET progress = ?, status = CASE WHEN ? = '1' THEN 'done' ELSE status END
     WHERE id = ? AND meeting_id = ?`,
  )
    .bind(String(progress), complete ? '1' : '0', actionId, meetingId)
    .run()
  return json({ id })
}
