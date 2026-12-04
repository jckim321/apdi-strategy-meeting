import { activeMember, json, type Env } from '../../server/gate.ts'
import { achievement, activeBscYear, asNumber, decisionActual, homeBsc, loadMetrics } from '../../server/bsc.ts'
import { endedMeetings, hasResponded, loadResults, publishedMeetings } from '../../server/evaluations.ts'
import { closeExpired, seoulStamp } from '../../server/votes.ts'

type NextRow = {
  id: string
  round: number
  title: string
  starts_at: string
  location: string | null
  online_url: string | null
  yes_count: number
}

type AgendaRow = { id: string; title: string; minutes: number }
type CountRow = { count: number }
type ExecutionRow = { total: number; done: number; progress: number; delayed: number }

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const chair = member.role === 'chair'

  const nextRow = await context.env.DB.prepare(
    `SELECT id, round, title, starts_at, location, online_url,
            (SELECT COUNT(*) FROM attendance WHERE meeting_id = meetings.id AND response = 'yes') AS yes_count
     FROM meetings
     WHERE status = 'scheduled'
     ORDER BY starts_at, round
     LIMIT 1`,
  ).first<NextRow>()

  let next: Record<string, unknown> | null = null
  if (nextRow) {
    const agendas = await context.env.DB.prepare(
      `SELECT id, title, minutes FROM agendas WHERE meeting_id = ? ORDER BY order_no`,
    )
      .bind(nextRow.id)
      .all<AgendaRow>()
    const slides = await context.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM slides WHERE meeting_id = ?`,
    )
      .bind(nextRow.id)
      .first<CountRow>()
    const preComments = await context.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM pre_comments WHERE meeting_id = ?`,
    )
      .bind(nextRow.id)
      .first<CountRow>()
    const members = await context.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM members WHERE status = 'active'`,
    ).first<CountRow>()
    const agendaRows = agendas.results ?? []
    next = {
      id: nextRow.id,
      round: nextRow.round,
      title: nextRow.title,
      starts_at: nextRow.starts_at,
      place: nextRow.location || nextRow.online_url || null,
      yes_count: countOf(nextRow.yes_count),
      total: countOf(members?.count),
      slide_count: countOf(slides?.count),
      agenda_count: agendaRows.length,
      pre_comment_count: countOf(preComments?.count),
      agendas: agendaRows.map((agenda) => ({
        id: agenda.id,
        title: agenda.title,
        minutes: countOf(agenda.minutes),
      })),
    }
  }

  const today = seoulDay()
  const actions = await context.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM action_items
     WHERE owner_email = ? AND status != 'done'
       AND due_date IS NOT NULL AND due_date <= date(?, '+7 days')`,
  )
    .bind(member.email, today)
    .first<CountRow>()
  const reports = await context.env.DB.prepare(
    `SELECT COUNT(*) AS count
     FROM action_items
     JOIN meetings ON meetings.id = action_items.meeting_id
     WHERE action_items.owner_email = ? AND action_items.status != 'done'
       AND date(COALESCE(
         (SELECT MAX(created_at) FROM action_updates WHERE action_id = action_items.id),
         action_items.created_at,
         meetings.created_at
       )) <= date(?, '-14 days')`,
  )
    .bind(member.email, today)
    .first<CountRow>()

  let pendingMembers = 0
  let minutesWaiting = 0
  let minutesMeetingId: string | null = null
  if (chair) {
    const pending = await context.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM members WHERE status = 'pending'`,
    ).first<CountRow>()
    pendingMembers = countOf(pending?.count)
    const openMinutes = await context.env.DB.prepare(
      `SELECT id FROM meetings
       WHERE status = 'ended'
         AND NOT EXISTS (
           SELECT 1 FROM minutes
           WHERE minutes.meeting_id = meetings.id AND minutes.status = 'confirmed'
         )
       ORDER BY starts_at DESC, round DESC`,
    ).all<{ id: string }>()
    const minuteRows = openMinutes.results ?? []
    minutesWaiting = minuteRows.length
    minutesMeetingId = minuteRows[0]?.id ?? null
  }

  await closeExpired(context.env, seoulStamp())
  const waitingVotes = await context.env.DB.prepare(
    `SELECT meeting_id FROM votes
     WHERE mode = 'post' AND status = 'open'
       AND NOT EXISTS (
         SELECT 1 FROM vote_voters WHERE vote_id = votes.id AND member_email = ?
       )
     ORDER BY deadline, created_at`,
  )
    .bind(member.email)
    .all<{ meeting_id: string }>()
  const waitingRows = waitingVotes.results ?? []
  const unseenProposals = await context.env.DB.prepare(
    `SELECT COUNT(*) AS count FROM proposals
     WHERE status = 'open'
       AND NOT EXISTS (
         SELECT 1 FROM proposal_seen WHERE proposal_id = proposals.id AND member_email = ?
       )`,
  )
    .bind(member.email)
    .first<CountRow>()

  let evaluationsDue = 0
  let evaluationMeetingId: string | null = null
  for (const meeting of await endedMeetings(context.env)) {
    if (await hasResponded(context.env, meeting.id, member.email)) continue
    evaluationsDue += 1
    if (!evaluationMeetingId) evaluationMeetingId = meeting.id
  }

  const executionRow = await context.env.DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN status IN ('todo', 'doing') THEN 1 ELSE 0 END) AS progress,
            SUM(CASE WHEN status != 'done' AND due_date IS NOT NULL AND due_date < ? THEN 1 ELSE 0 END) AS delayed
     FROM action_items`,
  )
    .bind(today)
    .first<ExecutionRow>()
  const total = countOf(executionRow?.total)
  const execution =
    total > 0
      ? {
          total,
          done: countOf(executionRow?.done),
          progress: countOf(executionRow?.progress),
          delayed: countOf(executionRow?.delayed),
        }
      : null

  const quality = []
  for (const meeting of await publishedMeetings(context.env)) {
    const results = await loadResults(context.env, meeting.id)
    if (!results) continue
    quality.push({ round: meeting.round, title: meeting.title, average: results.overall })
    if (quality.length === 6) break
  }
  quality.reverse()

  const bscYear = await activeBscYear(context.env)
  const bscRows = await loadMetrics(context.env, bscYear)
  const autoActual = await decisionActual(context.env)
  const common = {
    next,
    pending_members: pendingMembers,
    actions_due: countOf(actions?.count),
    reports_due: countOf(reports?.count),
    minutes_waiting: minutesWaiting,
    minutes_meeting_id: minutesMeetingId,
    evaluations_due: evaluationsDue,
    evaluation_meeting_id: evaluationMeetingId,
    votes_waiting: waitingRows.length,
    votes_meeting_id: waitingRows[0]?.meeting_id ?? null,
    proposals_unseen: countOf(unseenProposals?.count),
    execution,
    quality,
  }
  if (chair) {
    const newIdeas = await context.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM strategy_ideas WHERE status = 'new'`,
    ).first<CountRow>()
    return json({
      ...common,
      ideas_new: countOf(newIdeas?.count),
      bsc: homeBsc(bscRows, autoActual),
      bsc_year: bscYear,
      bsc_has_target: bscRows.some((row) => asNumber(row.target) != null),
    })
  }
  const sharedEvents = await context.env.DB.prepare(
    `SELECT title, start_date, end_date, progress, key_plan, plan_status FROM events WHERE shared = 1 AND hidden = 0 ORDER BY start_date, rowid`,
  ).all<{
    title: string
    start_date: string
    end_date: string | null
    progress: number | null
    key_plan: number
    plan_status: string
  }>()
  return json({
    ...common,
    bsc_year: bscYear,
    shared_strategy: {
      metrics: bscRows
        .filter((row) => Number(row.shared) === 1)
        .map((row) => {
          const actual = row.auto_key === 'decision_rate' ? autoActual : asNumber(row.actual)
          return { name: row.name, rate: achievement(actual, asNumber(row.target)) }
        }),
      events: (sharedEvents.results ?? []).map((row) => ({
        title: row.title,
        start_date: row.start_date,
        end_date: row.end_date,
        progress: row.progress == null ? null : Number(row.progress),
        key_plan: Number(row.key_plan) === 1 ? 1 : 0,
        plan_status: row.plan_status === 'proposed' ? 'proposed' : 'confirmed',
      })),
    },
  })
}

function seoulDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function countOf(value: unknown) {
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}
