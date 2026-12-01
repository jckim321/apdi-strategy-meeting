import { activeMember, json, type Env } from '../../../../../../server/gate.ts'
import { meetingExists, routeParam } from '../../minutes/index.ts'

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

  const result = await context.env.DB.prepare(
    `UPDATE action_items SET owner_email = ?, volunteered = 1
     WHERE id = ? AND meeting_id = ? AND (owner_email IS NULL OR owner_email = '')`,
  )
    .bind(member.email, actionId, meetingId)
    .run()
  if (!result.meta?.changes) {
    const row = await context.env.DB.prepare(
      `SELECT id FROM action_items WHERE id = ? AND meeting_id = ?`,
    )
      .bind(actionId, meetingId)
      .first<{ id: string }>()
    return json(null, row ? 403 : 404)
  }
  return json({ ok: true })
}
