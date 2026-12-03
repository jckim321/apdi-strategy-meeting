import { activeMember, json, requireChair, type Env, type MemberRecord } from '../../../../../server/gate.ts'

export const MAX_PDF_BYTES = 50 * 1024 * 1024

type SlideBucket = {
  put(
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>
  get(key: string): Promise<{ body: ReadableStream | null } | null>
  delete(key: string): Promise<void>
}

export type SlideEnv = Env & { SLIDES: SlideBucket }

type SlideRow = {
  id: string
  agenda_id: string
  agenda_title: string
  order_no: number
  file_name: string
  size: number
  page_count: number
  presenter_email: string | null
}

export function routeParam(params: Record<string, string | string[] | undefined>, key: string) {
  const value = params[key]
  const id = Array.isArray(value) ? value[0] : value
  return id?.trim() || null
}

export function canManage(member: MemberRecord, presenterEmail: string | null) {
  return member.role === 'chair' || presenterEmail === member.email
}

export function isPdf(bytes: Uint8Array) {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  )
}

export function countPdfPages(bytes: Uint8Array) {
  const text = new TextDecoder('latin1').decode(bytes)
  const counts: number[] = []
  const pages = /\/Type\s*\/Pages\b/g
  let match: RegExpExecArray | null
  while ((match = pages.exec(text))) {
    const window = text.slice(Math.max(0, match.index - 80), match.index + 200)
    const count = window.match(/\/Count\s+(\d+)/)
    if (count) counts.push(Number(count[1]))
  }
  const pageObjects = text.match(/\/Type\s*\/Page\b/g)?.length ?? 0
  return Math.max(pageObjects, ...counts, 0)
}

export function attachmentName(name: string) {
  const cleaned = name.replace(/[\r\n"]/g, '').trim() || 'slides.pdf'
  const ascii = cleaned.replace(/[^\x20-\x7E]/g, '_') || 'slides.pdf'
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`
}

export const onRequestGet = async (context: {
  request: Request
  env: SlideEnv
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)

  const meeting = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string }>()
  if (!meeting) return json(null, 404)

  const rows = await context.env.DB.prepare(
    `SELECT slides.id, slides.agenda_id,
            CASE WHEN slides.agenda_id = '' THEN '회의 전체' ELSE agendas.title END AS agenda_title,
            COALESCE(agendas.order_no, 0) AS order_no,
            slides.file_name, slides.size, slides.page_count, agendas.presenter_email
     FROM slides
     LEFT JOIN agendas ON agendas.id = slides.agenda_id AND agendas.meeting_id = slides.meeting_id
     WHERE slides.meeting_id = ?
       AND (slides.agenda_id = '' OR agendas.id IS NOT NULL)
     ORDER BY CASE WHEN slides.agenda_id = '' THEN 0 ELSE 1 END, agendas.order_no, slides.created_at`,
  )
    .bind(meetingId)
    .all<SlideRow>()

  const agendas = await context.env.DB.prepare(
    `SELECT id, presenter_email FROM agendas WHERE meeting_id = ?`,
  )
    .bind(meetingId)
    .all<{ id: string; presenter_email: string | null }>()

  return json({
    slides: (rows.results ?? []).map((row) => ({
      id: row.id,
      agenda_id: row.agenda_id,
      agenda_title: row.agenda_title,
      order_no: row.order_no,
      file_name: row.file_name,
      size: row.size,
      page_count: row.page_count,
      can_delete: canManage(member, row.presenter_email),
    })),
    upload_agenda_ids: (agendas.results ?? [])
      .filter((agenda) => canManage(member, agenda.presenter_email))
      .map((agenda) => agenda.id),
  })
}

export const onRequestPost = async (context: {
  request: Request
  env: SlideEnv
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)

  const meeting = await context.env.DB.prepare(`SELECT id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<{ id: string }>()
  if (!meeting) return json(null, 404)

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
    .bind(meetingId, '')
    .all<{ file_key: string }>()

  await context.env.SLIDES.put(fileKey, bytes, {
    httpMetadata: { contentType: 'application/pdf' },
  })
  for (const row of existing.results ?? []) {
    await context.env.SLIDES.delete(row.file_key)
  }
  await context.env.DB.prepare(`DELETE FROM slides WHERE meeting_id = ? AND agenda_id = ?`)
    .bind(meetingId, '')
    .run()
  await context.env.DB.prepare(
    `INSERT INTO slides (id, meeting_id, agenda_id, file_key, file_name, size, page_count, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, meetingId, '', fileKey, fileName, String(bytes.byteLength), String(countPdfPages(bytes)), chair.email)
    .run()

  return json({ id })
}
