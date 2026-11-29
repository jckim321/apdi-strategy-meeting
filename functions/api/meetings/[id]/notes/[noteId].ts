import { activeMember, json, type Env } from '../../../../../server/gate.ts'
import { isLocked, meetingExists, minutesState, routeParam } from '../minutes/index.ts'

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; noteId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const noteId = routeParam(context.params, 'noteId')
  if (!meetingId || !noteId) return json(null, 400)
  if (!(await meetingExists(context.env, meetingId))) return json(null, 404)

  const note = await context.env.DB.prepare(
    `SELECT author_email FROM notes WHERE id = ? AND meeting_id = ?`,
  )
    .bind(noteId, meetingId)
    .first<{ author_email: string }>()
  if (!note) return json(null, 404)
  if (note.author_email !== member.email) return json(null, 403)

  const minutes = await minutesState(context.env, meetingId)
  if (isLocked(member, minutes.status)) return json(null, 403)

  await context.env.DB.prepare(`DELETE FROM notes WHERE id = ? AND meeting_id = ?`)
    .bind(noteId, meetingId)
    .run()
  return json({ ok: true })
}
