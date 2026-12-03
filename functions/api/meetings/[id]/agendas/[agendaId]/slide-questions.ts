import { activeMember, json, type Env, type MemberRecord } from '../../../../../../server/gate.ts'
import { agendaOf, meetingExists, readRecord, routeParam, trimmed } from '../../minutes/index.ts'

type QuestionRow = {
  id: string
  slide_id: string
  page_no: number
  author_email: string
  author_name: string | null
  content: string
  status: string
  answer: string | null
  answered_by: string | null
  answered_name: string | null
  created_at: string
  presenter_email: string | null
}

export function canAnswer(member: MemberRecord, presenter: string | null) {
  return member.role === 'chair' || (presenter != null && presenter === member.email)
}

export async function openMember(env: Env, request: Request, meetingId: string) {
  const member = await activeMember(env, request)
  if (!member) return json(null, 403)
  const meeting = await env.DB.prepare(`SELECT id, status FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string; status: string }>()
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'scheduled' && meeting.status !== 'live') return json(null, 403)
  return member
}

export async function questionOf(env: Env, meetingId: string, id: string) {
  return env.DB.prepare(
    `SELECT slide_questions.id, slide_questions.author_email, slide_questions.agenda_id, agendas.presenter_email
     FROM slide_questions
     LEFT JOIN agendas ON agendas.id = slide_questions.agenda_id
     WHERE slide_questions.id = ? AND slide_questions.meeting_id = ?`,
  )
    .bind(id, meetingId)
    .first<{ id: string; author_email: string; agenda_id: string; presenter_email: string | null }>()
}

export function readStatus(value: unknown) {
  if (value === 'open' || value === 'answered') return value
  return null
}

function readPage(value: unknown) {
  const page = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(page) || page < 1) return null
  return page
}

function storedAgendaId(agendaId: string) {
  return agendaId === 'all' ? '' : agendaId
}

function view(row: QuestionRow, member: MemberRecord, writable: boolean) {
  return {
    id: row.id,
    slide_id: row.slide_id,
    page_no: row.page_no,
    author_name: row.author_name,
    content: row.content,
    status: row.status,
    answer: row.answer,
    answered_name: row.answered_name,
    created_at: row.created_at,
    mine: row.author_email === member.email ? 1 : 0,
    can_answer: writable && canAnswer(member, row.presenter_email) ? 1 : 0,
  }
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const routeAgenda = routeParam(context.params, 'agendaId')
  if (!meetingId || !routeAgenda) return json(null, 400)
  const agendaId = storedAgendaId(routeAgenda)
  if (!(await meetingExists(context.env, meetingId))) return json(null, 404)
  if (agendaId !== '' && !(await agendaOf(context.env, meetingId, agendaId))) return json(null, 404)
  const meeting = await context.env.DB.prepare(`SELECT status FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ status: string }>()
  const writable = meeting?.status === 'scheduled' || meeting?.status === 'live'
  const rows = await context.env.DB.prepare(
    `SELECT slide_questions.id, slide_questions.slide_id, slide_questions.page_no, slide_questions.author_email,
            authors.name AS author_name, slide_questions.content, slide_questions.status, slide_questions.answer,
            slide_questions.answered_by, responders.name AS answered_name, slide_questions.created_at,
            agendas.presenter_email
     FROM slide_questions
     LEFT JOIN members authors ON authors.email = slide_questions.author_email
     LEFT JOIN members responders ON responders.email = slide_questions.answered_by
     LEFT JOIN agendas ON agendas.id = slide_questions.agenda_id
     WHERE slide_questions.meeting_id = ? AND slide_questions.agenda_id = ?
     ORDER BY slide_questions.created_at, slide_questions.rowid`,
  )
    .bind(meetingId, agendaId)
    .all<QuestionRow>()
  return json({
    can_write: writable ? 1 : 0,
    questions: (rows.results ?? []).map((row) => view(row, member, writable)),
  })
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const routeAgenda = routeParam(context.params, 'agendaId')
  if (!meetingId || !routeAgenda) return json(null, 400)
  const agendaId = storedAgendaId(routeAgenda)
  const member = await openMember(context.env, context.request, meetingId)
  if (member instanceof Response) return member
  if (agendaId !== '' && !(await agendaOf(context.env, meetingId, agendaId))) return json(null, 404)
  const record = await readRecord(context.request)
  const content = record ? trimmed(record, 'content') : ''
  const slideId = record ? trimmed(record, 'slide_id') : ''
  const page = record ? readPage(record.page_no) : null
  if (!content || !slideId || !page) return json(null, 400)
  const slide = await context.env.DB.prepare(
    `SELECT id FROM slides WHERE id = ? AND meeting_id = ? AND agenda_id = ?`,
  )
    .bind(slideId, meetingId, agendaId)
    .first<{ id: string }>()
  if (!slide) return json(null, 404)
  const id = crypto.randomUUID()
  await context.env.DB.prepare(
    `INSERT INTO slide_questions (id, meeting_id, agenda_id, slide_id, page_no, author_email, content)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, meetingId, agendaId, slideId, String(page), member.email, content)
    .run()
  return json({ id })
}
