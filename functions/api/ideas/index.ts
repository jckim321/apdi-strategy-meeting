import { activeMember, json, type Env, type MemberRecord } from '../../../server/gate.ts'
import { isPerspective } from '../../../server/bsc.ts'

const perspectives = ['financial', 'customer', 'process', 'growth']

type IdeaRow = {
  id: string
  perspective: string
  title: string
  content: string
  author_email: string
  author_name: string | null
  status: string
  chair_note: string | null
  created_at: string
  likes: number
  liked: number
}

export function ideaId(params: Record<string, string | string[] | undefined>) {
  const value = params.id
  const id = Array.isArray(value) ? value[0] : value
  return id?.trim() || null
}

export async function readRecord(request: Request) {
  try {
    const body = await request.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    return body as Record<string, unknown>
  } catch {
    return null
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

export function readIdeaInput(record: Record<string, unknown> | null) {
  if (!record) return null
  const perspective = typeof record.perspective === 'string' ? record.perspective : ''
  const title = text(record.title)
  const content = text(record.content)
  if (!perspectives.includes(perspective) || !isPerspective(perspective) || !title || !content) return null
  return { perspective, title, content }
}

export async function ideaOf(env: Env, id: string) {
  return env.DB.prepare(
    `SELECT id, author_email, status FROM strategy_ideas WHERE id = ?`,
  )
    .bind(id)
    .first<{ id: string; author_email: string; status: string }>()
}

function view(row: IdeaRow, member: MemberRecord) {
  return {
    id: row.id,
    perspective: row.perspective,
    title: row.title,
    content: row.content,
    author_name: row.author_name,
    likes: Number(row.likes) || 0,
    status: row.status,
    chair_note: row.chair_note,
    created_at: row.created_at,
    mine: row.author_email === member.email ? 1 : 0,
    liked: Number(row.liked) === 1 ? 1 : 0,
  }
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const rows = await context.env.DB.prepare(
    `SELECT strategy_ideas.id, strategy_ideas.perspective, strategy_ideas.title, strategy_ideas.content,
            strategy_ideas.author_email, authors.name AS author_name, strategy_ideas.status,
            strategy_ideas.chair_note, strategy_ideas.created_at,
            (SELECT COUNT(*) FROM idea_likes WHERE idea_id = strategy_ideas.id) AS likes,
            (SELECT COUNT(*) FROM idea_likes WHERE idea_id = strategy_ideas.id AND member_email = ?) AS liked
     FROM strategy_ideas
     LEFT JOIN members authors ON authors.email = strategy_ideas.author_email
     ORDER BY strategy_ideas.created_at DESC, strategy_ideas.rowid DESC`,
  )
    .bind(member.email)
    .all<IdeaRow>()
  return json({ ideas: (rows.results ?? []).map((row) => view(row, member)) })
}

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const input = readIdeaInput(await readRecord(context.request))
  if (!input) return json(null, 400)
  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO strategy_ideas (id, perspective, title, content, author_email)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, input.perspective, input.title, input.content, member.email)
    .run()
  return json({ id })
}
