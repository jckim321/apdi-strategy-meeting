import { json, type Env } from '../../../../server/gate.ts'
import { requireStrategy } from '../../../../server/strategyLock.ts'

type IdeaRow = {
  id: string
  perspective: string
  title: string
  content: string
  author_name: string | null
  status: string
  chair_note: string | null
  linked_metric_id: string | null
  linked_event_id: string | null
  likes: number
  created_at: string
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const chair = await requireStrategy(context.env, context.request)
  if (chair instanceof Response) return chair
  const rows = await context.env.DB.prepare(
    `SELECT strategy_ideas.id, strategy_ideas.perspective, strategy_ideas.title, strategy_ideas.content,
            authors.name AS author_name, strategy_ideas.status, strategy_ideas.chair_note,
            strategy_ideas.linked_metric_id, strategy_ideas.linked_event_id, strategy_ideas.created_at,
            (SELECT COUNT(*) FROM idea_likes WHERE idea_id = strategy_ideas.id) AS likes
     FROM strategy_ideas
     LEFT JOIN members authors ON authors.email = strategy_ideas.author_email
     ORDER BY strategy_ideas.created_at, strategy_ideas.rowid`,
  ).all<IdeaRow>()
  return json({
    ideas: (rows.results ?? []).map((row) => ({
      id: row.id,
      perspective: row.perspective,
      title: row.title,
      content: row.content,
      author_name: row.author_name,
      likes: Number(row.likes) || 0,
      status: row.status,
      chair_note: row.chair_note,
      linked_metric_id: row.linked_metric_id,
      linked_event_id: row.linked_event_id,
      created_at: row.created_at,
    })),
  })
}
