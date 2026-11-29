import type { Env } from './gate.ts'

export const QUOTA_MESSAGE = '오늘 AI 사용 한도에 도달했습니다'

const WHISPER = '@cf/openai/whisper-large-v3-turbo'
const DRAFT_MODEL = '@cf/google/gemma-4-26b-a4b-it'

type BucketObject = {
  arrayBuffer: () => Promise<ArrayBuffer>
}

type Bucket = {
  get(key: string): Promise<BucketObject | null>
}

type Ai = {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>
}

export type AiEnv = Env & {
  SLIDES: Bucket
  AI: Ai
}

export type ParsedDraft = {
  kind: 'summary' | 'decision' | 'action' | 'unresolved'
  content: string
  ownerName: string
  due: string | null
}

export function isQuotaError(error: unknown) {
  const status =
    error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : JSON.stringify(error ?? '')
  return status === 429 || /quota|neurons|rate limit|daily limit/i.test(message)
}

export function scheduleTranscription(
  context: { waitUntil: (promise: Promise<unknown>) => void },
  env: AiEnv,
  recordingId: string,
) {
  context.waitUntil(transcribeRecording(env, recordingId).then(() => undefined).catch(() => undefined))
}

export async function transcribeRecording(env: AiEnv, recordingId: string) {
  const row = await env.DB.prepare(
    `SELECT id, meeting_id, agenda_id, file_key FROM recordings WHERE id = ?`,
  )
    .bind(recordingId)
    .first<{ id: string; meeting_id: string; agenda_id: string | null; file_key: string }>()
  if (!row) return { ok: false as const, missing: true, quota: false }
  const saved = await env.DB.prepare(`SELECT recording_id FROM transcripts WHERE recording_id = ?`)
    .bind(recordingId)
    .first<{ recording_id: string }>()
  if (saved) {
    const text = await env.DB.prepare(`SELECT text FROM transcripts WHERE recording_id = ?`)
      .bind(recordingId)
      .first<{ text: string }>()
    return { ok: true as const, text: text?.text ?? '' }
  }

  const object = await env.SLIDES.get(row.file_key)
  if (!object) return { ok: false as const, missing: true, quota: false }
  try {
    const bytes = new Uint8Array(await object.arrayBuffer())
    const result = await env.AI.run(WHISPER, {
      audio: toBase64(bytes),
      language: 'ko',
      task: 'transcribe',
    })
    if (isQuotaError(result)) return { ok: false as const, missing: false, quota: true }
    const text = readWhisperText(result).trim()
    await env.DB.prepare(
      `INSERT INTO transcripts (recording_id, meeting_id, agenda_id, text)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(recording_id) DO NOTHING`,
    )
      .bind(recordingId, row.meeting_id, row.agenda_id, text)
      .run()
    return { ok: true as const, text }
  } catch (error) {
    if (isQuotaError(error)) return { ok: false as const, missing: false, quota: true }
    return { ok: false as const, missing: false, quota: false }
  }
}

export async function draftFromSource(
  env: AiEnv,
  input: { title: string; transcript: string; notes: string; names: string[] },
) {
  const prompt = [
    '당신은 한국어 회의록 서기입니다. 아래 안건의 받아쓰기와 공동 메모에 있는 내용만 사용하세요.',
    '설명 없이 JSON 객체만 출력하세요.',
    '{"summary":["요점"],"decisions":["결정"],"actions":[{"task":"할 일","owner":"담당 이름","due":"YYYY-MM-DD"}],"unresolved":["미결"]}',
    'summary는 3개에서 5개입니다. 근거가 없으면 빈 배열을 쓰세요.',
    '담당은 위원 이름과 같을 때만 넣고, 없으면 빈 문자열로 두세요. 기한을 모르면 빈 문자열로 두세요.',
    `안건: ${input.title}`,
    `위원: ${input.names.join(', ')}`,
    '받아쓰기:',
    input.transcript || '(없음)',
    '공동 메모:',
    input.notes || '(없음)',
  ].join('\n')
  try {
    const result = await env.AI.run(DRAFT_MODEL, {
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 1500,
    })
    if (isQuotaError(result)) return { ok: false as const, quota: true, drafts: [] as ParsedDraft[] }
    const parsed = extractJson(readModelText(result))
    if (!parsed) return { ok: false as const, quota: false, drafts: [] as ParsedDraft[] }
    return { ok: true as const, quota: false, drafts: parseDraft(parsed) }
  } catch (error) {
    if (isQuotaError(error)) return { ok: false as const, quota: true, drafts: [] as ParsedDraft[] }
    return { ok: false as const, quota: false, drafts: [] as ParsedDraft[] }
  }
}

export function matchOwner(members: { email: string; name: string }[], ownerName: string) {
  const name = ownerName.trim()
  if (!name) return null
  const hits = members.filter((member) => member.name.trim() === name)
  return hits.length === 1 ? hits[0].email : null
}

function parseDraft(raw: unknown): ParsedDraft[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const data = raw as Record<string, unknown>
  const drafts: ParsedDraft[] = []
  for (const line of lines(data.summary).slice(0, 5)) {
    drafts.push({ kind: 'summary', content: line, ownerName: '', due: null })
  }
  for (const line of lines(data.decisions)) {
    drafts.push({ kind: 'decision', content: line, ownerName: '', due: null })
  }
  const actions = Array.isArray(data.actions) ? data.actions : []
  for (const item of actions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const task = textValue(row.task) || textValue(row.content)
    if (!task) continue
    const ownerName = textValue(row.owner) || textValue(row.owner_name) || textValue(row.name)
    const due = textValue(row.due) || textValue(row.due_date)
    drafts.push({ kind: 'action', content: task, ownerName, due: due || null })
  }
  for (const line of lines(data.unresolved)) {
    drafts.push({ kind: 'unresolved', content: line, ownerName: '', due: null })
  }
  return drafts
}

function lines(value: unknown) {
  if (typeof value === 'string') return value.split('\n').map((line) => line.trim()).filter(Boolean)
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => (typeof item === 'string' && item.trim() ? [item.trim()] : []))
}

function textValue(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function extractJson(text: string) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown
  } catch {
    return null
  }
}

function readModelText(result: unknown) {
  if (typeof result === 'string') return result
  if (!result || typeof result !== 'object') return ''
  const record = result as Record<string, unknown>
  if (typeof record.response === 'string') return record.response
  if (Array.isArray(record.response)) return record.response.map(partText).join('')
  if (record.result && typeof record.result === 'object') {
    const nested = record.result as Record<string, unknown>
    if (typeof nested.response === 'string') return nested.response
  }
  return ''
}

function partText(part: unknown) {
  if (typeof part === 'string') return part
  if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') return part.text
  return ''
}

function readWhisperText(result: unknown) {
  if (typeof result === 'string') return result
  if (!result || typeof result !== 'object') return ''
  const record = result as Record<string, unknown>
  if (typeof record.text === 'string') return record.text
  if (record.result && typeof record.result === 'object') {
    const nested = record.result as Record<string, unknown>
    if (typeof nested.text === 'string') return nested.text
  }
  return ''
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  const size = 0x8000
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size))
  }
  return btoa(binary)
}
