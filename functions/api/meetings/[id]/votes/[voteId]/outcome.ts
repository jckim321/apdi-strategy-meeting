import { json, type Env } from '../../../../../../server/gate.ts'
import { optionalPerspective } from '../../../../../../server/bsc.ts'
import { voteOf } from '../../../../../../server/votes.ts'
import { chairOfMeeting, readRecord, routeParam, trimmed } from '../../minutes/index.ts'

const outcomes = ['passed', 'rejected', 'parked']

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
  if (vote.status !== 'closed' || vote.outcome) return json(null, 400)
  const record = await readRecord(context.request)
  const outcome = record ? trimmed(record, 'outcome') : ''
  if (!outcomes.includes(outcome)) return json(null, 400)
  if (outcome === 'passed') {
    const perspective = optionalPerspective(record?.perspective)
    if (perspective === undefined) return json(null, 400)
    const yes = Number(vote.yes) || 0
    const abstain = Number(vote.abstain) || 0
    const no = Number(vote.no) || 0
    const content = `${vote.statement} (찬성 ${yes}·보류 ${abstain}·반대 ${no})`
    const decisionId = crypto.randomUUID()
    await context.env.DB.prepare(
      `INSERT INTO decisions (id, meeting_id, agenda_id, content, perspective) VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(decisionId, meetingId, vote.agenda_id, content, perspective)
      .run()
    await context.env.DB.prepare(`UPDATE votes SET outcome = 'passed', decision_id = ? WHERE id = ?`)
      .bind(decisionId, vote.id)
      .run()
    return json({ ok: true })
  }
  if (outcome === 'parked') {
    await context.env.DB.prepare(`UPDATE agendas SET status = 'parked' WHERE id = ? AND meeting_id = ?`)
      .bind(vote.agenda_id, meetingId)
      .run()
  }
  await context.env.DB.prepare(`UPDATE votes SET outcome = ? WHERE id = ?`).bind(outcome, vote.id).run()
  return json({ ok: true })
}
