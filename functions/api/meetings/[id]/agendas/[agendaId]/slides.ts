import { activeMember, json } from '../../../../../../server/gate.ts'
import {
  MAX_PDF_BYTES,
  canManage,
  countPdfPages,
  isPdf,
  routeParam,
  type SlideEnv,
} from '../../slides/index.ts'

export const onRequestPost = async (context: {
  request: Request
  env: SlideEnv
  params: { id?: string | string[]; agendaId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const agendaId = routeParam(context.params, 'agendaId')
  if (!meetingId || !agendaId) return json(null, 400)

  const agenda = await context.env.DB.prepare(
    `SELECT presenter_email FROM agendas WHERE id = ? AND meeting_id = ?`,
  )
    .bind(agendaId, meetingId)
    .first<{ presenter_email: string | null }>()
  if (!agenda) return json(null, 404)
  if (!canManage(member, agenda.presenter_email)) return json(null, 403)

  let form: FormData
  try {
    form = await context.request.formData()
  } catch {
    return json(null, 400)
  }
  const file = form.get('file')
  if (!(file instanceof File)) return json(null, 400)
  const fileName = file.name.split(/[/\\]/).pop()?.trim() ?? ''
  if (!fileName.toLowerCase().endsWith('.pdf')) return json(null, 400)
  if (file.size <= 0 || file.size > MAX_PDF_BYTES) return json(null, 400)

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_PDF_BYTES || !isPdf(bytes)) return json(null, 400)

  const id = crypto.randomUUID()
  const fileKey = `meetings/${meetingId}/${id}.pdf`
  const existing = await context.env.DB.prepare(
    `SELECT file_key FROM slides WHERE meeting_id = ? AND agenda_id = ?`,
  )
    .bind(meetingId, agendaId)
    .all<{ file_key: string }>()

  await context.env.SLIDES.put(fileKey, bytes, {
    httpMetadata: { contentType: 'application/pdf' },
  })
  for (const row of existing.results ?? []) {
    await context.env.SLIDES.delete(row.file_key)
  }
  await context.env.DB.prepare(`DELETE FROM slides WHERE meeting_id = ? AND agenda_id = ?`)
    .bind(meetingId, agendaId)
    .run()
  await context.env.DB.prepare(
    `INSERT INTO slides (id, meeting_id, agenda_id, file_key, file_name, size, page_count, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      meetingId,
      agendaId,
      fileKey,
      fileName,
      String(bytes.byteLength),
      String(countPdfPages(bytes)),
      member.email,
    )
    .run()

  return json({ id })
}
