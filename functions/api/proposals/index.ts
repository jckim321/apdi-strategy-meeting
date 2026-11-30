import { activeMember, json, type Env } from '../../../server/gate.ts'
import { proposalThreshold } from '../../../server/proposals.ts'

const kinds = ['report', 'discussion', 'decision']
const statuses = ['open', 'adopted', 'rejected']

type ProposalRow = {
  id: string
  title: string
  description: string | null
  kind: string
  minutes_est: number
  proposer_email: string
  proposer_name: string | null
  status: string
  adopted_meeting_id: string | null
  created_at: string
  likes: number
  liked: number
}

function countOf(value: unknown) {
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}

async function readBody(request: Request) {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const record = body as Record<string, unknown>
    const title = typeof record.title === 'string' ? record.title.trim() : ''
    const description =
      typeof record.description === 'string' && record.description.trim() ? record.description.trim() : null
    const kind = typeof record.kind === 'string' ? record.kind : ''
    const minutes = typeof record.minutes_est === 'number' ? record.minutes_est : Number(record.minutes_est)
    if (!title || !kinds.includes(kind) || !Number.isInteger(minutes) || minutes < 0) return null
    return { title, description, kind, minutes }
  } catch {
    return null
  }
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const status = new URL(context.request.url).searchParams.get('status') || 'open'
  if (!statuses.includes(status)) return json(null, 400)
  const rows = await context.env.DB.prepare(
    `SELECT proposals.id, proposals.title, proposals.description, proposals.kind, proposals.minutes_est,
            proposals.proposer_email, members.name AS proposer_name, proposals.status,
            proposals.adopted_meeting_id, proposals.created_at,
            (SELECT COUNT(*) FROM proposal_likes WHERE proposal_id = proposals.id) AS likes,
            EXISTS(
              SELECT 1 FROM proposal_likes WHERE proposal_id = proposals.id AND member_email = ?
            ) AS liked
     FROM proposals
     LEFT JOIN members ON members.email = proposals.proposer_email
     WHERE proposals.status = ?
     ORDER BY likes DESC, proposals.created_at DESC, proposals.rowid DESC`,
  )
    .bind(member.email, status)
    .all<ProposalRow>()
  const threshold = await proposalThreshold(context.env)
  const proposals = (rows.results ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    kind: row.kind,
    minutes_est: countOf(row.minutes_est),
    proposer_email: row.proposer_email,
    proposer_name: row.proposer_name,
    status: row.status,
    adopted_meeting_id: row.adopted_meeting_id,
    likes: countOf(row.likes),
    liked: Number(row.liked) === 1 ? 1 : 0,
    mine: row.proposer_email === member.email ? 1 : 0,
  }))
  return json({ threshold, proposals })
}

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const input = await readBody(context.request)
  if (!input) return json(null, 400)
  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO proposals (id, title, description, kind, minutes_est, proposer_email, status)
     VALUES (?, ?, ?, ?, ?, ?, 'open')`,
  )
    .bind(id, input.title, input.description, input.kind, String(input.minutes), member.email)
    .run()
  return json({ id })
}
