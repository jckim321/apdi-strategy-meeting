import { activeMember, json, type Env } from '../../../server/gate.ts'
import { ideaId, ideaOf, readIdeaInput, readRecord } from './index.ts'

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const id = ideaId(context.params)
  if (!id) return json(null, 400)
  const current = await ideaOf(context.env, id)
  if (!current) return json(null, 404)
  if (current.author_email !== member.email || current.status !== 'new') return json(null, 403)
  const input = readIdeaInput(await readRecord(context.request))
  if (!input) return json(null, 400)
  await context.env.DB.prepare(
    `UPDATE strategy_ideas
     SET perspective = ?, title = ?, content = ?, updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(input.perspective, input.title, input.content, id)
    .run()
  return json({ ok: true })
}

export const onRequestDelete = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const id = ideaId(context.params)
  if (!id) return json(null, 400)
  const current = await ideaOf(context.env, id)
  if (!current) return json(null, 404)
  if (current.author_email !== member.email || current.status !== 'new') return json(null, 403)
  await context.env.DB.prepare(`DELETE FROM idea_likes WHERE idea_id = ?`).bind(id).run()
  await context.env.DB.prepare(`DELETE FROM strategy_ideas WHERE id = ?`).bind(id).run()
  return json({ ok: true })
}
