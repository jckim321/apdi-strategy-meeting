import { activeMember, json, type Env } from '../../../../../server/gate.ts'
import {
  hasResponded,
  isPublished,
  loadResults,
  meetingForEval,
  responseCount,
} from '../../../../../server/evaluations.ts'
import { agendaOf, readRecord, routeParam } from '../minutes/index.ts'

type AgendaRow = { id: string; title: string }

export const onRequestGet = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await meetingForEval(context.env, meetingId)
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'ended') return json({ ended: false })

  const agendas = await context.env.DB.prepare(
    `SELECT id, title FROM agendas WHERE meeting_id = ? ORDER BY order_no`,
  )
    .bind(meetingId)
    .all<AgendaRow>()
  const submitted = await hasResponded(context.env, meetingId, member.email)
  const published = await isPublished(context.env, meetingId)
  const body: Record<string, unknown> = {
    ended: true,
    submitted,
    published,
    agendas: agendas.results ?? [],
    results: published ? await loadResults(context.env, meetingId) : null,
  }
  if (member.role === 'chair') {
    const count = await responseCount(context.env, meetingId)
    body.count = count.count
    body.total = count.total
  }
  return json(body)
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await meetingForEval(context.env, meetingId)
  if (!meeting) return json(null, 404)
  if (meeting.status !== 'ended') return json(null, 400)
  if (await hasResponded(context.env, meetingId, member.email)) return json(null, 400)

  const record = await readRecord(context.request)
  if (!record) return json(null, 400)
  const prep = scoreOf(record.prep)
  const discussion = scoreOf(record.discussion)
  const timeMgmt = scoreOf(record.time_mgmt)
  const clarity = scoreOf(record.clarity)
  if (prep == null || discussion == null || timeMgmt == null || clarity == null) return json(null, 400)

  const agendas = await context.env.DB.prepare(`SELECT id FROM agendas WHERE meeting_id = ?`)
    .bind(meetingId)
    .all<{ id: string }>()
  const agendaIds = agendas.results ?? []
  const best = typeof record.best_agenda_id === 'string' ? record.best_agenda_id.trim() : ''
  if (agendaIds.length > 0 && !best) return json(null, 400)
  if (best && !(await agendaOf(context.env, meetingId, best))) return json(null, 400)
  const wish = typeof record.wish === 'string' ? record.wish.trim() : ''

  try {
    await context.env.DB.prepare(
      `INSERT INTO evaluation_respondents (meeting_id, member_email) VALUES (?, ?)`,
    )
      .bind(meetingId, member.email)
      .run()
  } catch {
    return json(null, 400)
  }

  try {
    await context.env.DB.prepare(
      `INSERT INTO evaluations
        (meeting_id, respondent_hash, prep, discussion, time_mgmt, clarity, best_agenda_id, wish)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        meetingId,
        await respondentHash(),
        String(prep),
        String(discussion),
        String(timeMgmt),
        String(clarity),
        best || null,
        wish || null,
      )
      .run()
  } catch {
    await context.env.DB.prepare(
      `DELETE FROM evaluation_respondents WHERE meeting_id = ? AND member_email = ?`,
    )
      .bind(meetingId, member.email)
      .run()
    return json(null, 400)
  }
  return json({ ok: true })
}

function scoreOf(value: unknown) {
  const score = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  if (!Number.isInteger(score) || score < 1 || score > 5) return null
  return score
}

async function respondentHash() {
  const digest = await crypto.subtle.digest('SHA-256', crypto.getRandomValues(new Uint8Array(32)))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
