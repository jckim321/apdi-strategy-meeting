import { json } from '../../../../server/gate.ts'
import { chairOfMeeting, routeParam, type Env } from './minutes/index.ts'

type TranscriptRow = {
  recording_id: string
  seq: number
  agenda_id: string | null
  agenda_title: string | null
  text: string | null
  retry: number
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const chair = await chairOfMeeting(context.env, context.request, meetingId)
  if (chair instanceof Response) return chair

  const rows = await context.env.DB.prepare(
    `SELECT recordings.id AS recording_id, recordings.seq, recordings.agenda_id,
            agendas.title AS agenda_title, transcripts.text AS text,
            CASE
              WHEN transcripts.recording_id IS NULL
               AND recordings.created_at < datetime('now', '-60 seconds') THEN 1
              ELSE 0
            END AS retry
     FROM recordings
     LEFT JOIN transcripts ON transcripts.recording_id = recordings.id
     LEFT JOIN agendas ON agendas.id = recordings.agenda_id AND agendas.meeting_id = recordings.meeting_id
     WHERE recordings.meeting_id = ?
     ORDER BY recordings.seq`,
  )
    .bind(meetingId)
    .all<TranscriptRow>()

  return json({
    items: (rows.results ?? []).map((row) => ({
      recording_id: row.recording_id,
      seq: row.seq,
      agenda_id: row.agenda_id,
      agenda_title: row.agenda_title,
      text: row.text,
      retry: row.retry === 1,
    })),
  })
}
