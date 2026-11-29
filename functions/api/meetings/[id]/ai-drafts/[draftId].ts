import { json, type Env } from '../../../../../server/gate.ts'
import { optionalPerspective } from '../../../../../server/bsc.ts'
import {
  activeOwner,
  agendaOf,
  chairOfMeeting,
  dueDate,
  readRecord,
  routeParam,
  trimmed,
} from '../minutes/index.ts'

type DraftRow = {
  id: string
  meeting_id: string
  agenda_id: string
  kind: string
  content: string
  owner_email: string | null
  due_date: string | null
  perspective: string | null
  state: string
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; draftId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const draftId = routeParam(context.params, 'draftId')
  if (!meetingId || !draftId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair

  const draft = await context.env.DB.prepare(
    `SELECT id, meeting_id, agenda_id, kind, content, owner_email, due_date, perspective, state
     FROM ai_drafts WHERE id = ? AND meeting_id = ?`,
  )
    .bind(draftId, meetingId)
    .first<DraftRow>()
  if (!draft) return json(null, 404)
  if (draft.state !== 'pending') return json(null, 400)

  const record = await readRecord(context.request)
  const action = record ? trimmed(record, 'action') : ''
  if (action === 'discard') {
    await context.env.DB.prepare(`UPDATE ai_drafts SET state = 'discarded' WHERE id = ? AND state = 'pending'`)
      .bind(draftId)
      .run()
    return json({ ok: true })
  }
  if (action !== 'apply') return json(null, 400)
  const agendaId = draft.agenda_id || (record ? trimmed(record, 'agenda_id') : '')
  if (!(await agendaOf(context.env, meetingId, agendaId))) return json(null, 404)

  const edit = record?.edit === true
  const content = edit ? trimmed(record ?? {}, 'content') : draft.content
  if (!content) return json(null, 400)

  let owner = draft.owner_email
  let due = draft.due_date
  if (edit && draft.kind === 'action') {
    const given = trimmed(record ?? {}, 'owner_email')
    if (!given) owner = null
    else if (!(await activeOwner(context.env, given))) return json(null, 400)
    else owner = given
    const parsedDue = dueDate(record?.due_date)
    if (parsedDue === undefined) return json(null, 400)
    due = parsedDue
  }

  if (draft.kind === 'summary') {
    await context.env.DB.prepare(
      `INSERT INTO agenda_summaries (meeting_id, agenda_id, summary)
       VALUES (?, ?, ?)
       ON CONFLICT(meeting_id, agenda_id) DO UPDATE SET
         summary = agenda_summaries.summary || char(10) || excluded.summary`,
    )
      .bind(meetingId, agendaId, content)
      .run()
  } else if (draft.kind === 'decision') {
    const chosen = record && 'perspective' in record ? optionalPerspective(record.perspective) : optionalPerspective(draft.perspective)
    if (chosen === undefined) return json(null, 400)
    await context.env.DB.prepare(
      `INSERT INTO decisions (id, meeting_id, agenda_id, content, perspective) VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), meetingId, agendaId, content, chosen)
      .run()
  } else if (draft.kind === 'action') {
    await context.env.DB.prepare(
      `INSERT INTO action_items (id, meeting_id, agenda_id, task, owner_email, due_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), meetingId, agendaId, content, owner, due)
      .run()
  } else if (draft.kind === 'unresolved') {
    await context.env.DB.prepare(`UPDATE agendas SET status = 'parked' WHERE id = ? AND meeting_id = ?`)
      .bind(agendaId, meetingId)
      .run()
  } else {
    return json(null, 400)
  }

  await context.env.DB.prepare(
    `UPDATE ai_drafts
     SET state = 'applied', content = ?, owner_email = ?, due_date = ?
     WHERE id = ? AND state = 'pending'`,
  )
    .bind(content, draft.kind === 'action' ? owner : null, draft.kind === 'action' ? due : null, draftId)
    .run()
  return json({ ok: true })
}
