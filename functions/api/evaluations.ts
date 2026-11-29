import { activeMember, json, type Env } from '../../server/gate.ts'
import { endedMeetings, hasResponded, loadResults, publishedMeetings } from '../../server/evaluations.ts'

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)

  const ended = await endedMeetings(context.env)
  const pending = []
  for (const meeting of ended) {
    pending.push({
      id: meeting.id,
      round: meeting.round,
      title: meeting.title,
      submitted: await hasResponded(context.env, meeting.id, member.email),
    })
  }

  let latest: { round: number; title: string; average: string } | null = null
  for (const meeting of await publishedMeetings(context.env)) {
    const results = await loadResults(context.env, meeting.id)
    if (!results) continue
    latest = { round: meeting.round, title: meeting.title, average: results.overall }
    break
  }

  return json({ pending, latest })
}
