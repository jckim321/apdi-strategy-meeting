import { activeMember, json, type Env } from '../../../../server/gate.ts'
import { ideaId, ideaOf } from '../index.ts'

export const onRequestPost = async (context: {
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
  if (current.author_email === member.email) return json(null, 403)
  const existing = await context.env.DB.prepare(
    `SELECT idea_id FROM idea_likes WHERE idea_id = ? AND member_email = ?`,
  )
    .bind(id, member.email)
    .first<{ idea_id: string }>()
  if (existing) {
    await context.env.DB.prepare(`DELETE FROM idea_likes WHERE idea_id = ? AND member_email = ?`)
      .bind(id, member.email)
      .run()
    return json({ liked: 0 })
  }
  await context.env.DB.prepare(`INSERT INTO idea_likes (idea_id, member_email) VALUES (?, ?)`)
    .bind(id, member.email)
    .run()
  return json({ liked: 1 })
}
