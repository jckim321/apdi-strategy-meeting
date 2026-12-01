import { json, type Env } from '../../../../../server/gate.ts'
import { readRecord, routeParam, trimmed } from '../minutes/index.ts'
import { canAnswer, commentId, commentOf, readAnswerStatus, readKind, scheduledMember } from './index.ts'

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; commentId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const id = commentId(context.params)
  if (!meetingId || !id) return json(null, 400)
  const member = await scheduledMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  const current = await commentOf(context.env, meetingId, id)
  if (!current) return json(null, 404)
  if (current.author_email !== member.email) return json(null, 403)
  const record = await readRecord(context.request)
  const kind = record ? readKind(record.kind) : null
  const content = record ? trimmed(record, 'content') : ''
  if (!kind || !content) return json(null, 400)
  await context.env.DB.prepare(
    `UPDATE pre_comments SET kind = ?, content = ? WHERE id = ? AND meeting_id = ?`,
  )
    .bind(kind, content, id, meetingId)
    .run()
  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; commentId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const id = commentId(context.params)
  if (!meetingId || !id) return json(null, 400)
  const member = await scheduledMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  const current = await commentOf(context.env, meetingId, id)
  if (!current) return json(null, 404)
  if (current.author_email !== member.email) return json(null, 403)
  await context.env.DB.prepare(`DELETE FROM pre_comments WHERE id = ? AND meeting_id = ?`).bind(id, meetingId).run()
  return json({ ok: true })
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; commentId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const id = commentId(context.params)
  if (!meetingId || !id) return json(null, 400)
  const member = await scheduledMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  const current = await commentOf(context.env, meetingId, id)
  if (!current) return json(null, 404)
  if (!canAnswer(member, current.presenter_email)) return json(null, 403)
  const record = await readRecord(context.request)
  const status = record ? readAnswerStatus(record.status) : null
  if (!status) return json(null, 400)
  const answer = record ? trimmed(record, 'answer') : ''
  await context.env.DB.prepare(
    `UPDATE pre_comments SET status = ?, answer = ?, answered_by = ? WHERE id = ? AND meeting_id = ?`,
  )
    .bind(status, answer || null, member.email, id, meetingId)
    .run()
  return json({ ok: true })
}
