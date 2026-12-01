import { activeMember, json, type Env } from '../../server/gate.ts'

type ActionRow = {
  id: string
  meeting_id: string
  agenda_id: string
  task: string
  owner_email: string | null
  owner_name: string | null
  due_date: string | null
  status: string
  volunteered: number
  progress: number
  last_report: string | null
  round: number
  meeting_title: string
  agenda_title: string | null
}

type DecisionRow = {
  id: string
  meeting_id: string
  agenda_id: string
  content: string
  created_at: string
  perspective: string | null
  round: number
  meeting_title: string
  agenda_title: string | null
}

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const chair = member.role === 'chair'

  const actions = await context.env.DB.prepare(
    `SELECT action_items.id, action_items.meeting_id, action_items.agenda_id, action_items.task,
            action_items.owner_email, members.name AS owner_name, action_items.due_date, action_items.status,
            action_items.volunteered, action_items.progress,
            (SELECT created_at FROM action_updates
             WHERE action_id = action_items.id
             ORDER BY created_at DESC, rowid DESC LIMIT 1) AS last_report,
            meetings.round, meetings.title AS meeting_title, agendas.title AS agenda_title
     FROM action_items
     JOIN meetings ON meetings.id = action_items.meeting_id
     LEFT JOIN agendas ON agendas.id = action_items.agenda_id
     LEFT JOIN members ON members.email = action_items.owner_email`,
  ).all<ActionRow>()

  const decisions = await context.env.DB.prepare(
    `SELECT decisions.id, decisions.meeting_id, decisions.agenda_id, decisions.content, decisions.created_at,
            decisions.perspective, meetings.round, meetings.title AS meeting_title, agendas.title AS agenda_title
     FROM decisions
     JOIN meetings ON meetings.id = decisions.meeting_id
     LEFT JOIN agendas ON agendas.id = decisions.agenda_id
     ORDER BY decisions.created_at DESC, decisions.rowid DESC`,
  ).all<DecisionRow>()

  return json({
    email: member.email,
    chair,
    actions: (actions.results ?? []).map((row) => ({
      id: row.id,
      meeting_id: row.meeting_id,
      agenda_id: row.agenda_id,
      task: row.task,
      owner_email: row.owner_email,
      owner_name: row.owner_name,
      due_date: row.due_date,
      status: row.status,
      volunteered: Number(row.volunteered) === 1 ? 1 : 0,
      progress: Number(row.progress) || 0,
      last_report: row.last_report,
      round: Number(row.round),
      meeting_title: row.meeting_title,
      agenda_title: row.agenda_title,
      can_status: chair || row.owner_email === member.email,
    })),
    decisions: (decisions.results ?? []).map((row) => ({
      id: row.id,
      meeting_id: row.meeting_id,
      agenda_id: row.agenda_id,
      content: row.content,
      created_at: row.created_at,
      perspective: row.perspective,
      round: Number(row.round),
      meeting_title: row.meeting_title,
      agenda_title: row.agenda_title,
    })),
  })
}
