import { activeMember, json, type Env } from '../../../../../server/gate.ts'
import {
  QUOTA_MESSAGE,
  draftFromSource,
  matchOwner,
  type AiEnv,
  type ParsedDraft,
} from '../../../../../server/ai.ts'
import { chairOfMeeting, dueDate, meetingExists, routeParam } from '../minutes/index.ts'

type AgendaRow = { id: string; title: string }
type SourceRow = { agenda_id: string; text: string }
type NoteRow = { agenda_id: string; name: string | null; content: string }
type MemberName = { email: string; name: string }
type DraftRow = {
  id: string
  agenda_id: string
  kind: string
  content: string
  owner_email: string | null
  owner_name: string | null
  due_date: string | null
  state: string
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
    `SELECT ai_drafts.id, ai_drafts.agenda_id, ai_drafts.kind, ai_drafts.content,
            ai_drafts.owner_email, members.name AS owner_name, ai_drafts.due_date, ai_drafts.state
     FROM ai_drafts
     LEFT JOIN members ON members.email = ai_drafts.owner_email
     WHERE ai_drafts.meeting_id = ? AND ai_drafts.state = 'pending'
     ORDER BY ai_drafts.created_at, ai_drafts.rowid`,
  )
    .bind(meetingId)
    .all<DraftRow>()

  return json({
    drafts: (rows.results ?? []).map((row) => ({
      id: row.id,
      agenda_id: row.agenda_id,
      kind: row.kind,
      content: row.content,
      owner_email: row.owner_email,
      owner_name: row.owner_name,
      due_date: row.due_date,
      state: row.state,
    })),
  })
}

export const onRequestPost = async (context: {
  request: Request
  env: AiEnv
  params: { id?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair

  const agendas = await context.env.DB.prepare(
    `SELECT id, title FROM agendas WHERE meeting_id = ? ORDER BY order_no`,
  )
    .bind(meetingId)
    .all<AgendaRow>()
  const transcripts = await context.env.DB.prepare(
    `SELECT transcripts.agenda_id AS agenda_id, transcripts.text AS text
     FROM transcripts
     JOIN recordings ON recordings.id = transcripts.recording_id
     WHERE transcripts.meeting_id = ? AND transcripts.agenda_id IS NOT NULL
     ORDER BY recordings.seq`,
  )
    .bind(meetingId)
    .all<SourceRow>()
  const notes = await context.env.DB.prepare(
    `SELECT notes.agenda_id, members.name AS name, notes.content
     FROM notes
     LEFT JOIN members ON members.email = notes.author_email
     WHERE notes.meeting_id = ?
     ORDER BY notes.created_at, notes.rowid`,
  )
    .bind(meetingId)
    .all<NoteRow>()
  const members = await context.env.DB.prepare(
    `SELECT email, name FROM members WHERE status = 'active' ORDER BY name`,
  ).all<MemberName>()
  const names = members.results ?? []

  const batches: { agendaId: string; drafts: ParsedDraft[] }[] = []
  let hadSource = false
  for (const agenda of agendas.results ?? []) {
    const transcript = (transcripts.results ?? [])
      .filter((row) => row.agenda_id === agenda.id)
      .map((row) => row.text)
      .join('\n')
    const noteText = (notes.results ?? [])
      .filter((row) => row.agenda_id === agenda.id)
      .map((row) => `${row.name ?? ''}: ${row.content}`)
      .join('\n')
    if (!transcript.trim() && !noteText.trim()) continue
    hadSource = true
    const result = await draftFromSource(context.env, {
      title: agenda.title,
      transcript,
      notes: noteText,
      names: names.map((member) => member.name),
    })
    if (result.quota) return json({ message: QUOTA_MESSAGE }, 429)
    if (!result.ok) continue
    batches.push({ agendaId: agenda.id, drafts: result.drafts })
  }
  if (hadSource && batches.length === 0) return json(null, 400)

  for (const batch of batches) {
    await context.env.DB.prepare(
      `UPDATE ai_drafts SET state = 'discarded'
       WHERE meeting_id = ? AND agenda_id = ? AND state = 'pending'`,
    )
      .bind(meetingId, batch.agendaId)
      .run()
    for (const draft of batch.drafts) {
      const due = dueDate(draft.due)
      await context.env.DB.prepare(
        `INSERT INTO ai_drafts (id, meeting_id, agenda_id, kind, content, owner_email, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          crypto.randomUUID(),
          meetingId,
          batch.agendaId,
          draft.kind,
          draft.content,
          draft.kind === 'action' ? matchOwner(names, draft.ownerName) : null,
          draft.kind === 'action' && due ? due : null,
        )
        .run()
    }
  }
  return json({ ok: true })
}
