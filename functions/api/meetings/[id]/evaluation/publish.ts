import { json, requireChair, type Env } from '../../../../../server/gate.ts'
import { meetingForEval, publishMinimum, responseCount } from '../../../../../server/evaluations.ts'
import { routeParam } from '../minutes/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await meetingForEval(context.env, meetingId)
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'ended') return json(null, 400)
  const count = await responseCount(context.env, meetingId)
  if (count.count < publishMinimum) return json(null, 400)

  await context.env.DB.prepare(`UPDATE meetings SET eval_published = 1 WHERE id = ?`).bind(meetingId).run()
  return json({ ok: true })
}
