import { activeMember, json, requireChair, type Env } from '../../../../../server/gate.ts'
import { scheduleTranscription, type AiEnv } from '../../../../../server/ai.ts'

const MAX_AUDIO_BYTES = 50 * 1024 * 1024

type BucketObject = {
  text: () => Promise<string>
  body: ReadableStream | null
}

type Bucket = {
  put(
    key: string,
    value: Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>
  get(key: string): Promise<BucketObject | null>
  delete(key: string): Promise<void>
}

export type AudioEnv = Env & { SLIDES: Bucket }

type MeetingRow = { id: string; status: string; current_agenda_id: string | null }

export function routeParam(params: Record<string, string | string[] | undefined>, key: string) {
  const value = params[key]
  const id = Array.isArray(value) ? value[0] : value
  return id?.trim() || null
}

export function sessionKey(meetingId: string) {
  return `audio/${meetingId}/session.json`
}

export function isWebm(bytes: Uint8Array) {
  return bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3
}

export async function meetingRow(env: Env, meetingId: string) {
  return env.DB.prepare(`SELECT id, status, current_agenda_id FROM meetings WHERE id = ?`)
    .bind(meetingId)
    .first<MeetingRow>()
}

export async function readSession(env: AudioEnv, meetingId: string) {
  const object = await env.SLIDES.get(sessionKey(meetingId))
  if (!object) return 'idle'
  try {
    const body = JSON.parse(await object.text()) as { state?: string }
    if (body.state === 'recording' || body.state === 'paused') return body.state
  } catch {
    return 'idle'
  }
  return 'idle'
}

export async function writeSession(env: AudioEnv, meetingId: string, state: 'recording' | 'paused' | 'idle') {
  if (state === 'idle') {
    await env.SLIDES.delete(sessionKey(meetingId))
    return
  }
  await env.SLIDES.put(sessionKey(meetingId), JSON.stringify({ state }), {
    httpMetadata: { contentType: 'application/json' },
  })
}

export async function chairMeeting(
  env: Env,
  request: Request,
  meetingId: string,
  live = false,
): Promise<MeetingRow | Response> {
  const chair = await requireChair(env, request)
  if (chair instanceof Response) return chair
  const meeting = await meetingRow(env, meetingId)
  if (!meeting) return json(null, 404)
  if (live && meeting.status !== 'live') return json(null, 400)
  return meeting
}

type SegmentRow = {
  id: string
  seq: number
  agenda_id: string | null
  agenda_title: string | null
  started_at: string
  duration_sec: number
}

export const onRequestGet = async (context: {
  request: Request
  env: AudioEnv
  params: { id?: string | string[] }
}): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await meetingRow(context.env, meetingId)
  if (!meeting) return json(null, 404)

  const state = await readSession(context.env, meetingId)
  if (member.role !== 'chair') return json({ recording: state === 'recording' })

  const rows = await context.env.DB.prepare(
    `SELECT recordings.id, recordings.seq, recordings.agenda_id, agendas.title AS agenda_title,
            recordings.started_at, recordings.duration_sec
     FROM recordings
     LEFT JOIN agendas ON agendas.id = recordings.agenda_id AND agendas.meeting_id = recordings.meeting_id
     WHERE recordings.meeting_id = ?
     ORDER BY recordings.seq`,
  )
    .bind(meetingId)
    .all<SegmentRow>()
  const segments = rows.results ?? []
  return json({
    recording: state === 'recording',
    state,
    current_agenda_id: meeting.current_agenda_id,
    total_sec: segments.reduce((sum, row) => sum + row.duration_sec, 0),
    segments,
  })
}

export const onRequestPost = async (context: {
  request: Request
  env: AudioEnv & AiEnv
  params: { id?: string | string[] }
  waitUntil: (promise: Promise<unknown>) => void
}): Promise<Response> => {
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  const meeting = await chairMeeting(context.env, context.request, meetingId, true)
  if (meeting instanceof Response) return meeting

  let form: FormData
  try {
    form = await context.request.formData()
  } catch {
    return json(null, 400)
  }
  const id = textField(form, 'id')
  const startedAt = textField(form, 'started_at')
  const duration = Number(textField(form, 'duration_sec'))
  const agendaId = textField(form, 'agenda_id') || null
  const file = form.get('file')
  if (!id || !startedAt || !Number.isInteger(duration) || duration < 0) return json(null, 400)
  if (!(file instanceof File) || file.size <= 0 || file.size > MAX_AUDIO_BYTES) return json(null, 400)
  if (agendaId && !(await agendaBelongs(context.env, meetingId, agendaId))) return json(null, 400)

  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_AUDIO_BYTES || !isWebm(bytes)) return json(null, 400)

  const existing = await context.env.DB.prepare(
    `SELECT seq, file_key FROM recordings WHERE id = ? AND meeting_id = ?`,
  )
    .bind(id, meetingId)
    .first<{ seq: number; file_key: string }>()
  if (existing) {
    await context.env.SLIDES.put(existing.file_key, bytes, {
      httpMetadata: { contentType: 'audio/webm' },
    })
    scheduleTranscription(context, context.env, id)
    return json({ id, seq: existing.seq })
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const seq = await nextSeq(context.env, meetingId)
    const fileKey = `audio/${meetingId}/${seq}.webm`
    await context.env.SLIDES.put(fileKey, bytes, {
      httpMetadata: { contentType: 'audio/webm' },
    })
    try {
      await context.env.DB.prepare(
        `INSERT INTO recordings (id, meeting_id, agenda_id, seq, file_key, started_at, duration_sec)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(id, meetingId, agendaId, String(seq), fileKey, startedAt, String(duration))
        .run()
      scheduleTranscription(context, context.env, id)
      return json({ id, seq })
    } catch {
      await context.env.SLIDES.delete(fileKey)
    }
  }
  return json(null, 400)
}

function textField(form: FormData, key: string) {
  const value = form.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

async function agendaBelongs(env: Env, meetingId: string, agendaId: string) {
  const row = await env.DB.prepare(`SELECT id FROM agendas WHERE id = ? AND meeting_id = ?`)
    .bind(agendaId, meetingId)
    .first<{ id: string }>()
  return Boolean(row)
}

async function nextSeq(env: Env, meetingId: string) {
  const row = await env.DB.prepare(
    `SELECT IFNULL(MAX(seq), 0) AS seq FROM recordings WHERE meeting_id = ?`,
  )
    .bind(meetingId)
    .first<{ seq: number }>()
  return (row?.seq ?? 0) + 1
}
