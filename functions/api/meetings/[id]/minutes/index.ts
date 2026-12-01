import { activeMember, json, requireChair, type Env, type MemberRecord } from '../../../../../server/gate.ts'

export function routeParam(params: Record<string, string | string[] | undefined>, key: string) {
  const value = params[key]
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

export function trimmed(record: Record<string, unknown>, key: string) {
  const value = record[key]
  return typeof value === 'string' ? value.trim() : ''
}

export function dueDate(value: unknown) {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return undefined
  const text = value.trim()
  const parsed = new Date(`${text}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return undefined
  return text
}

export async function meetingExists(env: Env, meetingId: string) {
  const meeting = await env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string }>()
  return Boolean(meeting)
}

export async function minutesState(env: Env, meetingId: string) {
  const row = await env.DB.prepare(`SELECT status, confirmed_at FROM minutes WHERE meeting_id = ?`)
    .bind(meetingId)
    .first<{ status: string; confirmed_at: string | null }>()
  return {
    status: row?.status === 'confirmed' ? 'confirmed' : 'draft',
    confirmed_at: row?.status === 'confirmed' ? row.confirmed_at : null,
  }
}

export function isLocked(member: MemberRecord, status: string) {
  return status === 'confirmed' && member.role !== 'chair'
}

export async function chairOfMeeting(
  env: Env,
  request: Request,
  meetingId: string,
): Promise<MemberRecord | Response> {
  const chair = await requireChair(env, request)
  if (chair instanceof Response) return chair
  if (!(await meetingExists(env, meetingId))) return json(null, 404)
  return chair
}

export async function openWriter(
  env: Env,
  request: Request,
  meetingId: string,
): Promise<MemberRecord | Response> {
  const member = await activeMember(env, request)
  if (!member) return json(null, 403)
  if (!(await meetingExists(env, meetingId))) return json(null, 404)
  const minutes = await minutesState(env, meetingId)
  if (isLocked(member, minutes.status)) return json(null, 403)
  return member
}

export async function agendaOf(env: Env, meetingId: string, agendaId: string) {
  return env.DB.prepare(`SELECT id FROM agendas WHERE id = ? AND meeting_id = ?`)
    .bind(agendaId, meetingId)
    .first<{ id: string }>()
}

export async function activeOwner(env: Env, email: string) {
  const member = await env.DB.prepare(
    `SELECT email FROM members WHERE email = ? AND status = 'active'`,
  )
    .bind(email)
    .first<{ email: string }>()
  return Boolean(member)
}

type AgendaRow = { id: string; order_no: number; title: string }
type SummaryRow = { agenda_id: string; summary: string }
type DecisionRow = { id: string; agenda_id: string; content: string; created_at: string; perspective: string | null }
type ActionRow = {
  id: string
  agenda_id: string
  task: string
  owner_email: string | null
  owner_name: string | null
  due_date: string | null
  status: string
  volunteered: number
  progress: number
}
type NoteRow = {
  id: string
  agenda_id: string
  author_name: string | null
  author_email: string
  content: string
  created_at: string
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

  const minutes = await minutesState(context.env, meetingId)
  const locked = isLocked(member, minutes.status)
  const agendas = await context.env.DB.prepare(
    `SELECT id, order_no, title FROM agendas WHERE meeting_id = ? ORDER BY order_no`,
  )
    .bind(meetingId)
    .all<AgendaRow>()
  const summaries = await context.env.DB.prepare(
    `SELECT agenda_id, summary FROM agenda_summaries WHERE meeting_id = ?`,
  )
    .bind(meetingId)
    .all<SummaryRow>()
  const decisions = await context.env.DB.prepare(
    `SELECT id, agenda_id, content, created_at, perspective FROM decisions WHERE meeting_id = ? ORDER BY created_at, rowid`,
  )
    .bind(meetingId)
    .all<DecisionRow>()
  const actions = await context.env.DB.prepare(
    `SELECT action_items.id, action_items.agenda_id, action_items.task, action_items.owner_email,
            members.name AS owner_name, action_items.due_date, action_items.status,
            action_items.volunteered, action_items.progress
     FROM action_items
     LEFT JOIN members ON members.email = action_items.owner_email
     WHERE action_items.meeting_id = ?
     ORDER BY action_items.rowid`,
  )
    .bind(meetingId)
    .all<ActionRow>()
  const notes = await context.env.DB.prepare(
    `SELECT notes.id, notes.agenda_id, notes.author_email, members.name AS author_name,
            notes.content, notes.created_at
     FROM notes
     LEFT JOIN members ON members.email = notes.author_email
     WHERE notes.meeting_id = ?
     ORDER BY notes.created_at, notes.rowid`,
  )
    .bind(meetingId)
    .all<NoteRow>()

  const summaryOf = new Map((summaries.results ?? []).map((row) => [row.agenda_id, row.summary]))
  const byAgenda = <T extends { agenda_id: string }>(rows: T[]) => {
    const map = new Map<string, T[]>()
    for (const row of rows) {
      const list = map.get(row.agenda_id) ?? []
      list.push(row)
      map.set(row.agenda_id, list)
    }
    return map
  }
  const decisionOf = byAgenda(decisions.results ?? [])
  const actionOf = byAgenda(actions.results ?? [])
  const noteOf = byAgenda(notes.results ?? [])

  return json({
    status: minutes.status,
    confirmed_at: minutes.confirmed_at,
    agendas: (agendas.results ?? []).map((agenda) => ({
      id: agenda.id,
      order_no: agenda.order_no,
      title: agenda.title,
      summary: summaryOf.get(agenda.id) ?? null,
      decisions: (decisionOf.get(agenda.id) ?? []).map((row) => ({
        id: row.id,
        content: row.content,
        created_at: row.created_at,
        perspective: row.perspective,
      })),
      action_items: (actionOf.get(agenda.id) ?? []).map((row) => ({
        id: row.id,
        task: row.task,
        owner_email: row.owner_email,
        owner_name: row.owner_name,
        due_date: row.due_date,
        status: row.status,
        volunteered: Number(row.volunteered) === 1 ? 1 : 0,
        progress: Number(row.progress) || 0,
        can_status: !locked && (member.role === 'chair' || row.owner_email === member.email),
        can_report: member.role === 'chair' || row.owner_email === member.email,
      })),
      notes: (noteOf.get(agenda.id) ?? []).map((row) => ({
        id: row.id,
        author_name: row.author_name,
        content: row.content,
        created_at: row.created_at,
        can_delete: !locked && row.author_email === member.email,
      })),
    })),
  })
}
