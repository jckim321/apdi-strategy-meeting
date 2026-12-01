import { activeMember, json, type Env } from '../../../../../server/gate.ts'
import { draftFromSource, matchOwner, type AiEnv, type ParsedDraft } from '../../../../../server/ai.ts'
import { chairOfMeeting, dueDate, meetingExists, routeParam } from '../minutes/index.ts'

type AgendaRow = { id: string; title: string }
type SourceRow = { agenda_id: string | null; text: string }
type NoteRow = { agenda_id: string; name: string | null; content: string }
type CommentRow = {
  agenda_id: string
  name: string | null
  kind: string
  content: string
  status: string
  answer: string | null
}
type SpeakRow = { agenda_id: string; name: string | null; started_at: string }
type QuestionRow = {
  agenda_id: string
  name: string | null
  page_no: number
  content: string
  status: string
  answer: string | null
}
type MemberName = { email: string; name: string }
type DraftRow = {
  id: string
  agenda_id: string
  kind: string
  content: string
  owner_email: string | null
  owner_name: string | null
  due_date: string | null
  perspective: string | null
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
            ai_drafts.owner_email, members.name AS owner_name, ai_drafts.due_date, ai_drafts.perspective,
            ai_drafts.state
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
      perspective: row.perspective,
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
     WHERE transcripts.meeting_id = ?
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
  const comments = await context.env.DB.prepare(
    `SELECT pre_comments.agenda_id, members.name AS name, pre_comments.kind, pre_comments.content,
            pre_comments.status, pre_comments.answer
     FROM pre_comments
     LEFT JOIN members ON members.email = pre_comments.author_email
     WHERE pre_comments.meeting_id = ?
     ORDER BY pre_comments.created_at, pre_comments.rowid`,
  )
    .bind(meetingId)
    .all<CommentRow>()
  const speaks = await context.env.DB.prepare(
    `SELECT speak_requests.agenda_id, members.name AS name, speak_requests.started_at
     FROM speak_requests
     LEFT JOIN members ON members.email = speak_requests.member_email
     WHERE speak_requests.meeting_id = ? AND speak_requests.started_at IS NOT NULL
     ORDER BY speak_requests.started_at, speak_requests.rowid`,
  )
    .bind(meetingId)
    .all<SpeakRow>()
  const questions = await context.env.DB.prepare(
    `SELECT slide_questions.agenda_id, members.name AS name, slide_questions.page_no, slide_questions.content,
            slide_questions.status, slide_questions.answer
     FROM slide_questions
     LEFT JOIN members ON members.email = slide_questions.author_email
     WHERE slide_questions.meeting_id = ?
     ORDER BY slide_questions.created_at, slide_questions.rowid`,
  )
    .bind(meetingId)
    .all<QuestionRow>()
  const members = await context.env.DB.prepare(
    `SELECT email, name FROM members WHERE status = 'active' ORDER BY name`,
  ).all<MemberName>()
  const names = members.results ?? []

  const jobs: { agendaId: string; title: string; transcript: string; notes: string; comments: string; speaks: string; questions: string }[] = []
  const kindLabel: Record<string, string> = { opinion: '의견', question: '질문', data_request: '자료 요청' }
  const statusLabel: Record<string, string> = { open: '미답변', answered: '답변함', reflected: '반영함' }
  const questionStatusLabel: Record<string, string> = { open: '미답변', answered: '답변함' }
  for (const agenda of agendas.results ?? []) {
    const transcript = (transcripts.results ?? [])
      .filter((row) => row.agenda_id === agenda.id)
      .map((row) => row.text)
      .join('\n')
    const noteText = (notes.results ?? [])
      .filter((row) => row.agenda_id === agenda.id)
      .map((row) => `${row.name ?? ''}: ${row.content}`)
      .join('\n')
    const commentText = (comments.results ?? [])
      .filter((row) => row.agenda_id === agenda.id)
      .map((row) => {
        const answer = row.answer ? ` / 답변: ${row.answer}` : ''
        return `${row.name ?? ''} · ${kindLabel[row.kind] ?? row.kind} · ${statusLabel[row.status] ?? row.status}: ${row.content}${answer}`
      })
      .join('\n')
    const speakText = (speaks.results ?? [])
      .filter((row) => row.agenda_id === agenda.id)
      .map((row) => `${row.started_at} · ${row.name ?? ''}`)
      .join('\n')
    const questionText = (questions.results ?? [])
      .filter((row) => row.agenda_id === agenda.id)
      .map((row) => {
        const answer = row.answer ? ` / 답변: ${row.answer}` : ''
        return `${row.name ?? ''} · ${row.page_no}쪽 · ${questionStatusLabel[row.status] ?? row.status}: ${row.content}${answer}`
      })
      .join('\n')
    if (!transcript.trim() && !noteText.trim() && !commentText.trim() && !speakText.trim() && !questionText.trim()) continue
    jobs.push({
      agendaId: agenda.id,
      title: agenda.title,
      transcript,
      notes: noteText,
      comments: commentText,
      speaks: speakText,
      questions: questionText,
    })
  }
  const loose = (transcripts.results ?? [])
    .filter((row) => !row.agenda_id)
    .map((row) => row.text)
    .join('\n')
  if (loose.trim()) {
    jobs.push({ agendaId: '', title: '회의 전체', transcript: loose, notes: '', comments: '', speaks: '', questions: '' })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`))
      }
      try {
        if (jobs.length === 0) {
          send({ type: 'empty' })
          return
        }
        send({ type: 'progress', total: jobs.length, done: 0 })
        const batches: { agendaId: string; drafts: ParsedDraft[] }[] = []
        for (let index = 0; index < jobs.length; index += 1) {
          const job = jobs[index]
          const result = await draftFromSource(context.env, {
            title: job.title,
            transcript: job.transcript,
            notes: job.notes,
            comments: job.comments,
            speaks: job.speaks,
            questions: job.questions,
            names: names.map((member) => member.name),
          })
          if (result.quota) {
            send({ type: 'quota' })
            return
          }
          if (!result.ok) {
            send({ type: 'fail', name: job.title, reason: result.reason })
          } else {
            batches.push({ agendaId: job.agendaId, drafts: result.drafts })
          }
          send({ type: 'progress', total: jobs.length, done: index + 1 })
        }
        let created = 0
        if (batches.length > 0) {
          await context.env.DB.prepare(
            `DELETE FROM ai_drafts WHERE meeting_id = ? AND state = 'pending'`,
          )
            .bind(meetingId)
            .run()
        }
        for (const batch of batches) {
          for (const draft of batch.drafts) {
            const due = dueDate(draft.due)
            await context.env.DB.prepare(
              `INSERT INTO ai_drafts (id, meeting_id, agenda_id, kind, content, owner_email, due_date, perspective)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            )
              .bind(
                crypto.randomUUID(),
                meetingId,
                batch.agendaId,
                draft.kind,
                draft.content,
                draft.kind === 'action' ? matchOwner(names, draft.ownerName) : null,
                draft.kind === 'action' && due ? due : null,
                draft.kind === 'decision' ? draft.perspective : null,
              )
              .run()
            created += 1
          }
        }
        send({ type: 'done', created })
      } catch (error) {
        console.log(error instanceof Error ? error.message : error)
        send({
          type: 'fail',
          name: '',
          reason: error instanceof Error && error.message ? error.message : '요청에 실패했습니다',
        })
      } finally {
        controller.close()
      }
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
