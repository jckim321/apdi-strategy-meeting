import { json, type Env } from '../../../../../../server/gate.ts'
import { agendaOf, chairOfMeeting, readRecord, routeParam, trimmed } from '../../minutes/index.ts'

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  const agendaId = routeParam(context.params, 'agendaId')
  if (!meetingId || !agendaId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair
  if (!(await agendaOf(context.env, meetingId, agendaId))) return json(null, 404)

  const record = await readRecord(context.request)
  if (!record) return json(null, 400)
  const summary = trimmed(record, 'summary')
  if (!summary) {
    await context.env.DB.prepare(
      `DELETE FROM agenda_summaries WHERE meeting_id = ? AND agenda_id = ?`,
    )
      .bind(meetingId, agendaId)
      .run()
    return json({ ok: true })
  }

  await context.env.DB.prepare(
    `INSERT INTO agenda_summaries (meeting_id, agenda_id, summary)
     VALUES (?, ?, ?)
     ON CONFLICT(meeting_id, agenda_id) DO UPDATE SET summary = excluded.summary`,
  )
    .bind(meetingId, agendaId, summary)
    .run()
  return json({ ok: true })
}
