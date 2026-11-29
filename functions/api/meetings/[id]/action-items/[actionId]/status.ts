import { activeMember, json, type Env } from '../../../../../../server/gate.ts'
import { isLocked, meetingExists, minutesState, routeParam } from '../../minutes/index.ts'

const statuses = ['todo', 'doing', 'done', 'delayed']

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

  const minutes = await minutesState(context.env, meetingId)
  if (isLocked(member, minutes.status)) return json(null, 403)

  let status = ''
  try {
    const body = await context.request.json()
    if (body && typeof body === 'object' && 'status' in body && typeof body.status === 'string') {
      status = body.status.trim()
    }
  } catch {
    return json(null, 400)
  }
  if (!statuses.includes(status)) return json(null, 400)

  const action = await context.env.DB.prepare(
    `SELECT owner_email FROM action_items WHERE id = ? AND meeting_id = ?`,
  )
    .bind(actionId, meetingId)
    .first<{ owner_email: string | null }>()
  if (!action) return json(null, 404)
  if (member.role !== 'chair' && action.owner_email !== member.email) return json(null, 403)

  await context.env.DB.prepare(`UPDATE action_items SET status = ? WHERE id = ? AND meeting_id = ?`)
    .bind(status, actionId, meetingId)
    .run()
  return json({ ok: true })
}
