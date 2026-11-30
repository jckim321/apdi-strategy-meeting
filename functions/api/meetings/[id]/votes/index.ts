import { activeMember, json, type Env, type MemberRecord } from '../../../../../server/gate.ts'
import { ballotKey, closeExpired, plusHours, readDeadline, seoulStamp, type VoteRow } from '../../../../../server/votes.ts'
import { agendaOf, chairOfMeeting, readRecord, routeParam, trimmed } from '../minutes/index.ts'

type CountRow = { count: number }
type MineRow = { choice: string }
type NameRow = { name: string | null; choice: string }

function countOf(value: unknown) {
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}

function flag(value: unknown) {
  if (value === 1 || value === '1' || value === true) return 1
  if (value === 0 || value === '0' || value === false) return 0
  return undefined
}

async function present(env: Env, vote: VoteRow, member: MemberRecord, total: number, chair: boolean) {
  const closed = vote.status === 'closed'
  const voters = await env.DB.prepare(`SELECT COUNT(*) AS count FROM vote_voters WHERE vote_id = ?`)
    .bind(vote.id)
    .first<CountRow>()
  const key = await ballotKey(vote.id, member.email)
  const mine = await env.DB.prepare(`SELECT choice FROM vote_ballots WHERE vote_id = ? AND ballot_key = ?`)
    .bind(vote.id, key)
    .first<MineRow>()
  const body: Record<string, unknown> = {
    id: vote.id,
    agenda_id: vote.agenda_id,
    statement: vote.statement,
    mode: vote.mode,
    anonymous: Number(vote.anonymous) === 1 ? 1 : 0,
    status: vote.status,
    deadline: vote.deadline,
    outcome: vote.outcome,
    responded: countOf(voters?.count),
    total,
    mine: mine?.choice === 'yes' || mine?.choice === 'abstain' || mine?.choice === 'no' ? mine.choice : null,
  }
  if (closed) {
    body.yes = countOf(vote.yes)
    body.abstain = countOf(vote.abstain)
    body.no = countOf(vote.no)
  }
  if (closed && chair && Number(vote.anonymous) !== 1) {
    const named = await env.DB.prepare(
      `SELECT members.name AS name, vote_ballots.choice AS choice
       FROM vote_ballots
       LEFT JOIN members ON members.email = vote_ballots.member_email
       WHERE vote_ballots.vote_id = ?
       ORDER BY members.name`,
    )
      .bind(vote.id)
      .all<NameRow>()
    body.ballots = (named.results ?? []).map((row) => ({ name: row.name || '—', choice: row.choice }))
  }
  return body
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  await closeExpired(context.env, seoulStamp(), meetingId)
  const rows = await context.env.DB.prepare(
    `SELECT id, meeting_id, agenda_id, statement, mode, anonymous, status, deadline, outcome, decision_id,
            yes, abstain, no
     FROM votes WHERE meeting_id = ? ORDER BY created_at, rowid`,
  )
    .bind(meetingId)
    .all<VoteRow>()
  const members = await context.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM members WHERE status = 'active'`,
  ).first<CountRow>()
  const total = countOf(members?.count)
  const chair = member.role === 'chair'
  const votes = []
  for (const vote of rows.results ?? []) votes.push(await present(context.env, vote, member, total, chair))
  return json({ votes })
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  const record = await readRecord(context.request)
  if (!record) return json(null, 400)
  const statement = trimmed(record, 'statement')
  const agendaId = trimmed(record, 'agenda_id')
  const mode = trimmed(record, 'mode')
  const anonymous = flag(record.anonymous)
  if (!statement || !agendaId || (mode !== 'live' && mode !== 'post') || anonymous === undefined) return json(null, 400)
  if (!(await agendaOf(context.env, meetingId, agendaId))) return json(null, 404)
  let deadline: string | null = null
  if (mode === 'post') {
    if (record.deadline == null || record.deadline === '') deadline = plusHours(seoulStamp(), 72)
    else {
      const parsed = readDeadline(record.deadline)
      if (!parsed) return json(null, 400)
      deadline = parsed
    }
  }
  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO votes
       (id, meeting_id, agenda_id, statement, mode, anonymous, status, deadline, yes, abstain, no)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?, '0', '0', '0')`,
  )
    .bind(id, meetingId, agendaId, statement, mode, String(anonymous), deadline)
    .run()
  return json({ id })
}
