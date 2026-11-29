import { activeMember, json } from '../../../../../server/gate.ts'
import { attachmentName, canManage, routeParam, type SlideEnv } from './index.ts'

export const onRequestGet = async (context: {
  request: Request
  env: SlideEnv
  params: { id?: string | string[]; slideId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const slideId = routeParam(context.params, 'slideId')
  if (!meetingId || !slideId) return json(null, 400)

  const download = new URL(context.request.url).searchParams.get('download') === '1'
  if (download && member.role !== 'chair') return json(null, 403)

  const slide = await context.env.DB.prepare(
    `SELECT file_key, file_name FROM slides WHERE id = ? AND meeting_id = ?`,
  )
    .bind(slideId, meetingId)
    .first<{ file_key: string; file_name: string }>()
  if (!slide) return json(null, 404)

  const object = await context.env.SLIDES.get(slide.file_key)
  if (!object?.body) return json(null, 404)

  const headers = new Headers({
    'Content-Type': 'application/pdf',
    'Cache-Control': 'no-store',
    'Content-Disposition': download ? attachmentName(slide.file_name) : 'inline',
  })
  return new Response(object.body, { headers })
}

export const onRequestDelete = async (context: {
  request: Request
  env: SlideEnv
  params: { id?: string | string[]; slideId?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  const slideId = routeParam(context.params, 'slideId')
  if (!meetingId || !slideId) return json(null, 400)

  const slide = await context.env.DB.prepare(
    `SELECT slides.file_key, agendas.presenter_email
     FROM slides
     LEFT JOIN agendas ON agendas.id = slides.agenda_id AND agendas.meeting_id = slides.meeting_id
     WHERE slides.id = ? AND slides.meeting_id = ?`,
  )
    .bind(slideId, meetingId)
    .first<{ file_key: string; presenter_email: string | null }>()
  if (!slide) return json(null, 404)
  if (!canManage(member, slide.presenter_email)) return json(null, 403)

  await context.env.SLIDES.delete(slide.file_key)
  const result = await context.env.DB.prepare(`DELETE FROM slides WHERE id = ? AND meeting_id = ?`)
    .bind(slideId, meetingId)
    .run()
  if (!result.meta?.changes) return json(null, 404)
  return json({ ok: true })
}
