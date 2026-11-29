import { json, type Env } from '../../../../../server/gate.ts'
import { optionalPerspective } from '../../../../../server/bsc.ts'
import { chairOfMeeting, readRecord, routeParam, trimmed } from '../minutes/index.ts'

async function existing(env: Env, meetingId: string, decisionId: string) {
  return env.DB.prepare(`SELECT id FROM decisions WHERE id = ? AND meeting_id = ?`)
    .bind(decisionId, meetingId)
    .first<{ id: string }>()
}

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; decisionId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const decisionId = routeParam(context.params, 'decisionId')
  if (!meetingId || !decisionId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  if (!(await existing(context.env, meetingId, decisionId))) return json(null, 404)

  const record = await readRecord(context.request)
  const content = record ? trimmed(record, 'content') : ''
  if (!content) return json(null, 400)
  const perspective = optionalPerspective(record?.perspective)
  if (perspective === undefined) return json(null, 400)

  await context.env.DB.prepare(
    `UPDATE decisions SET content = ?, perspective = ? WHERE id = ? AND meeting_id = ?`,
  )
    .bind(content, perspective, decisionId, meetingId)
    .run()
  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; decisionId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const decisionId = routeParam(context.params, 'decisionId')
  if (!meetingId || !decisionId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  if (!(await existing(context.env, meetingId, decisionId))) return json(null, 404)

  await context.env.DB.prepare(`DELETE FROM decisions WHERE id = ? AND meeting_id = ?`)
    .bind(decisionId, meetingId)
    .run()
  return json({ ok: true })
}
