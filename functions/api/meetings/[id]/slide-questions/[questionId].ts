import { json, type Env } from '../../../../../server/gate.ts'
import { readRecord, routeParam, trimmed } from '../minutes/index.ts'
import { canAnswer, openMember, questionOf, readStatus } from '../agendas/[agendaId]/slide-questions.ts'

function questionParam(params: Record<string, string | string[] | undefined>) {
  return routeParam(params, 'questionId')
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; questionId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const id = questionParam(context.params)
  if (!meetingId || !id) return json(null, 400)
  const member = await openMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  const current = await questionOf(context.env, meetingId, id)
  if (!current) return json(null, 404)
  if (current.author_email !== member.email) return json(null, 403)
  const record = await readRecord(context.request)
  const content = record ? trimmed(record, 'content') : ''
  if (!content) return json(null, 400)
  await context.env.DB.prepare(`UPDATE slide_questions SET content = ? WHERE id = ? AND meeting_id = ?`)
    .bind(content, id, meetingId)
    .run()
  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; questionId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const id = questionParam(context.params)
  if (!meetingId || !id) return json(null, 400)
  const member = await openMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  const current = await questionOf(context.env, meetingId, id)
  if (!current) return json(null, 404)
  if (current.author_email !== member.email) return json(null, 403)
  await context.env.DB.prepare(`DELETE FROM slide_questions WHERE id = ? AND meeting_id = ?`).bind(id, meetingId).run()
  return json({ ok: true })
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; questionId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const id = questionParam(context.params)
  if (!meetingId || !id) return json(null, 400)
  const member = await openMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  const current = await questionOf(context.env, meetingId, id)
  if (!current) return json(null, 404)
  if (!canAnswer(member, current.presenter_email)) return json(null, 403)
  const record = await readRecord(context.request)
  const status = record ? readStatus(record.status) : null
  if (!status) return json(null, 400)
  const answer = record ? trimmed(record, 'answer') : ''
  await context.env.DB.prepare(
    `UPDATE slide_questions SET status = ?, answer = ?, answered_by = ? WHERE id = ? AND meeting_id = ?`,
  )
    .bind(status, answer || null, member.email, id, meetingId)
    .run()
  return json({ ok: true })
}
