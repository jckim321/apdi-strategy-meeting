import { activeMember, json, type Env } from '../../../../../../server/gate.ts'
import { ballotKey, closeExpired, recount, seoulStamp, voteOf } from '../../../../../../server/votes.ts'
import { routeParam, readRecord, trimmed } from '../../minutes/index.ts'

const choices = ['yes', 'abstain', 'no']

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; voteId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const voteId = routeParam(context.params, 'voteId')
  if (!meetingId || !voteId) return json(null, 400)
  const record = await readRecord(context.request)
  const choice = record ? trimmed(record, 'choice') : ''
  if (!choices.includes(choice)) return json(null, 400)
  await closeExpired(context.env, seoulStamp(), meetingId)
  const vote = await voteOf(context.env, meetingId, voteId)
  if (!vote) return json(null, 404)
  if (vote.status !== 'open') return json(null, 400)
  const key = await ballotKey(vote.id, member.email)
  const existing = await context.env.DB.prepare(
    `SELECT choice FROM vote_ballots WHERE vote_id = ? AND ballot_key = ?`,
  )
    .bind(vote.id, key)
    .first<{ choice: string }>()
  if (!existing) {
    await context.env.DB.prepare(
      `INSERT INTO vote_ballots (vote_id, ballot_key, member_email, choice) VALUES (?, ?, ?, ?)`,
    )
      .bind(vote.id, key, Number(vote.anonymous) === 1 ? null : member.email, choice)
      .run()
  } else if (existing.choice !== choice) {
    await context.env.DB.prepare(`UPDATE vote_ballots SET choice = ? WHERE vote_id = ? AND ballot_key = ?`)
      .bind(choice, vote.id, key)
      .run()
  }
  await context.env.DB.prepare(`INSERT OR IGNORE INTO vote_voters (vote_id, member_email) VALUES (?, ?)`)
    .bind(vote.id, member.email)
    .run()
  await recount(context.env, vote.id)
  return json({ ok: true })
}
