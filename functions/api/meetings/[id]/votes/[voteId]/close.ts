import { json, type Env } from '../../../../../../server/gate.ts'
import { sealVote, voteOf } from '../../../../../../server/votes.ts'
import { chairOfMeeting, routeParam } from '../../minutes/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; voteId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const voteId = routeParam(context.params, 'voteId')
  if (!meetingId || !voteId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  const vote = await voteOf(context.env, meetingId, voteId)
  if (!vote) return json(null, 404)
  if (vote.status === 'open') await sealVote(context.env, vote.id)
  return json({ ok: true })
}
