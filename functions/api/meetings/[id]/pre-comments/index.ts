import { activeMember, json, type Env, type MemberRecord } from '../../../../../server/gate.ts'
import { meetingExists, routeParam } from '../minutes/index.ts'

const kinds = ['opinion', 'question', 'data_request']

type CommentRow = {
  id: string
  agenda_id: string
  author_email: string
  author_name: string | null
  kind: string
  content: string
  status: string
  answer: string | null
  answered_by: string | null
  answered_name: string | null
  created_at: string
  presenter_email: string | null
}

export function commentId(params: Record<string, string | string[] | undefined>) {
  return routeParam(params, 'commentId')
}

export async function meetingStatus(env: Env, meetingId: string) {
  return env.DB.prepare(`SELECT id, status FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string; status: string }>()
}

export async function scheduledMember(env: Env, request: Request, meetingId: string) {
  const member = await activeMember(env, request)
  if (!member) return json(null, 403)
  const meeting = await meetingStatus(env, meetingId)
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'scheduled') return json(null, 403)
  return member
}

export function readKind(value: unknown) {
  return typeof value === 'string' && kinds.includes(value) ? value : null
}

export function readAnswerStatus(value: unknown) {
  if (value === 'answered' || value === 'reflected') return value
  return null
}

export async function commentOf(env: Env, meetingId: string, id: string) {
  return env.DB.prepare(
    `SELECT pre_comments.id, pre_comments.agenda_id, pre_comments.author_email, agendas.presenter_email
     FROM pre_comments
     LEFT JOIN agendas ON agendas.id = pre_comments.agenda_id
     WHERE pre_comments.id = ? AND pre_comments.meeting_id = ?`,
  )
    .bind(id, meetingId)
    .first<{ id: string; agenda_id: string; author_email: string; presenter_email: string | null }>()
}

export function canAnswer(member: MemberRecord, presenter: string | null) {
  return member.role === 'chair' || (presenter != null && presenter === member.email)
}

function view(row: CommentRow, member: MemberRecord) {
  return {
    id: row.id,
    agenda_id: row.agenda_id,
    author_name: row.author_name,
    kind: row.kind,
    content: row.content,
    status: row.status,
    answer: row.answer,
    answered_name: row.answered_name,
    created_at: row.created_at,
    mine: row.author_email === member.email ? 1 : 0,
    can_answer: canAnswer(member, row.presenter_email) ? 1 : 0,
  }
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
  if (!(await meetingExists(context.env, meetingId))) return json(null, 404)
  const rows = await context.env.DB.prepare(
    `SELECT pre_comments.id, pre_comments.agenda_id, pre_comments.author_email,
            authors.name AS author_name, pre_comments.kind, pre_comments.content, pre_comments.status,
            pre_comments.answer, pre_comments.answered_by, responders.name AS answered_name,
            pre_comments.created_at, agendas.presenter_email
     FROM pre_comments
     LEFT JOIN members authors ON authors.email = pre_comments.author_email
     LEFT JOIN members responders ON responders.email = pre_comments.answered_by
     LEFT JOIN agendas ON agendas.id = pre_comments.agenda_id
     WHERE pre_comments.meeting_id = ?
     ORDER BY pre_comments.created_at, pre_comments.rowid`,
  )
    .bind(meetingId)
    .all<CommentRow>()
  return json({ comments: (rows.results ?? []).map((row) => view(row, member)) })
}
