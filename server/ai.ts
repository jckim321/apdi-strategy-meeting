import type { Env } from './gate.ts'

export const QUOTA_MESSAGE = '오늘 AI 사용 한도에 도달했습니다'

const WHISPER = '@cf/openai/whisper-large-v3-turbo'
const DRAFT_MODEL = '@cf/google/gemma-4-26b-a4b-it'

const WHISPER_TERMS = [
  'APDI',
  'Sub_HQ',
  '서브HQ',
  'HQ',
  '지역본부',
  '협회본부',
  '티어',
  '1티어',
  '2티어',
  '3티어',
  '4티어',
  '5티어',
  '다이브트래블',
  '크레딧',
  '연회비',
  '프로멤버',
  '강사',
  '코스디렉터',
  '인스트럭터 트레이너',
  '프리다이빙',
  '테크니컬',
  'TEK',
  '나이트록스',
  'ISO',
]

type BucketObject = {
  arrayBuffer: () => Promise<ArrayBuffer>
  text: () => Promise<string>
}

type Bucket = {
  get(key: string): Promise<BucketObject | null>
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>
  delete(key: string): Promise<void>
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
  perspective: string | null
}

const QUOTA_CODE = 3036

export function isQuotaError(error: unknown) {
  if (errorCodes(error).includes(QUOTA_CODE)) {
    const status = httpStatus(error)
    return status === 0 || status === 429
  }
  return httpStatus(error) === 429 && /daily free allocation of 10,000 neurons|account limited/i.test(errorMessage(error))
}

function errorKey(meetingId: string, recordingId: string) {
  return `audio/${meetingId}/errors/${recordingId}.json`
}

export async function readTranscriptError(env: AiEnv, meetingId: string, recordingId: string) {
  try {
    const object = await env.SLIDES.get(errorKey(meetingId, recordingId))
    if (!object) return null
    const body = JSON.parse(await object.text()) as { quota?: unknown; message?: unknown }
    if (typeof body.message !== 'string' || !body.message.trim()) return null
    return { quota: body.quota === true, message: body.message }
  } catch {
    return null
  }
}

async function clearTranscriptError(env: AiEnv, meetingId: string, recordingId: string) {
  try {
    await env.SLIDES.delete(errorKey(meetingId, recordingId))
  } catch {
    return
  }
}

async function rememberFailure(env: AiEnv, meetingId: string, recordingId: string, error: unknown) {
  const quota = isQuotaError(error)
  const message = storedMessage(error)
  try {
    await env.SLIDES.put(errorKey(meetingId, recordingId), JSON.stringify({ quota, message }), {
      httpMetadata: { contentType: 'application/json' },
    })
  } catch {
    return { ok: false as const, missing: false as const, quota, message }
  }
  return { ok: false as const, missing: false as const, quota, message }
}

function storedMessage(error: unknown) {
  const message = errorMessage(error).trim()
  if (message) return message
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

function aiFailure(result: unknown) {
  if (!result || typeof result !== 'object') return false
  if (readWhisperText(result).trim()) return false
  if (isQuotaError(result)) return true
  const record = result as Record<string, unknown>
  return 'error' in record || 'errors' in record || errorCodes(result).some((code) => code >= 3000)
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  if (!error || typeof error !== 'object') return ''
  const record = error as Record<string, unknown>
  if (typeof record.message === 'string' && record.message) return record.message
  if (typeof record.error === 'string' && record.error) return record.error
  if (record.error && typeof record.error === 'object') {
    const nested = errorMessage(record.error)
    if (nested) return nested
  }
  if (Array.isArray(record.errors)) {
    const lines = record.errors.map((item) => errorMessage(item)).filter(Boolean)
    if (lines.length) return lines.join('\n')
  }
  return ''
}

function httpStatus(error: unknown) {
  let found = 0
  const visit = (value: unknown, depth: number) => {
    if (found || depth > 4 || !value || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    for (const key of ['status', 'statusCode', 'httpCode', 'http_code']) {
      const parsed = Number(record[key])
      if (Number.isInteger(parsed) && parsed >= 100) {
        found = parsed
        return
      }
    }
    if (record.cause) visit(record.cause, depth + 1)
    if (record.error && typeof record.error === 'object') visit(record.error, depth + 1)
  }
  visit(error, 0)
  return found
}

function errorCodes(error: unknown) {
  const found: number[] = []
  const visit = (value: unknown, depth: number) => {
    if (depth > 4 || !value || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    for (const key of ['code', 'internalCode', 'internal_code', 'error_code', 'errorCode']) {
      const parsed = Number(record[key])
      if (Number.isInteger(parsed)) found.push(parsed)
    }
    if (Array.isArray(record.errors)) {
      for (const item of record.errors) visit(item, depth + 1)
    }
    if (record.error && typeof record.error === 'object') visit(record.error, depth + 1)
    if (record.cause) visit(record.cause, depth + 1)
  }
  visit(error, 0)
  const message = errorMessage(error)
  if (/\b3036\b/.test(message)) found.push(QUOTA_CODE)
  return found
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
  if (!row) return { ok: false as const, missing: true, quota: false, message: '' }
  const saved = await env.DB.prepare(`SELECT recording_id FROM transcripts WHERE recording_id = ?`)
    .bind(recordingId)
    .first<{ recording_id: string }>()
  if (saved) {
    await clearTranscriptError(env, row.meeting_id, recordingId)
    const text = await env.DB.prepare(`SELECT text FROM transcripts WHERE recording_id = ?`)
      .bind(recordingId)
      .first<{ text: string }>()
    return { ok: true as const, text: text?.text ?? '' }
  }

  const object = await env.SLIDES.get(row.file_key)
  if (!object) return { ok: false as const, missing: true, quota: false, message: '' }
  try {
    const bytes = new Uint8Array(await object.arrayBuffer())
    const result = await env.AI.run(WHISPER, {
      audio: toBase64(bytes),
      language: 'ko',
      task: 'transcribe',
      initial_prompt: WHISPER_TERMS.join(', '),
    })
    if (aiFailure(result)) return rememberFailure(env, row.meeting_id, recordingId, result)
    const text = readWhisperText(result).trim()
    await env.DB.prepare(
      `INSERT INTO transcripts (recording_id, meeting_id, agenda_id, text)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(recording_id) DO NOTHING`,
    )
      .bind(recordingId, row.meeting_id, row.agenda_id, text)
      .run()
    await clearTranscriptError(env, row.meeting_id, recordingId)
    return { ok: true as const, text }
  } catch (error) {
    return rememberFailure(env, row.meeting_id, recordingId, error)
  }
}

export async function draftFromSource(
  env: AiEnv,
  input: { title: string; transcript: string; notes: string; comments: string; speaks: string; questions: string; names: string[] },
) {
  const prompt = [
    '당신은 한국어 회의록 서기입니다. 아래 안건의 받아쓰기, 공동 메모, 사전 의견, 발언 순서, 슬라이드 질문에 있는 내용만 사용하세요.',
    '설명 없이 JSON 객체만 출력하세요.',
    '{"summary":["요점"],"decisions":[{"content":"결정","perspective":"financial"}],"actions":[{"task":"할 일","owner":"담당 이름","due":"YYYY-MM-DD"}],"unresolved":["미결"]}',
    'decisions의 perspective는 financial, customer, process, growth 중 하나입니다. 재무, 고객, 내부 프로세스, 학습·성장으로 판단하기 어려우면 빈 문자열로 두세요.',
    'summary는 3개에서 5개입니다. 근거가 없으면 빈 배열을 쓰세요.',
    '담당은 위원 이름과 같을 때만 넣고, 없으면 빈 문자열로 두세요. 기한을 모르면 빈 문자열로 두세요.',
    `안건: ${input.title}`,
    `위원: ${input.names.join(', ')}`,
    '받아쓰기:',
    input.transcript || '(없음)',
    '공동 메모:',
    input.notes || '(없음)',
    '사전 의견:',
    input.comments || '(없음)',
    '발언 순서:',
    input.speaks || '(없음)',
    '슬라이드 질문:',
    input.questions || '(없음)',
  ].join('\n')
  try {
    const result = await env.AI.run(DRAFT_MODEL, {
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 1500,
      response_format: { type: 'json_object' },
    })
    if (isQuotaError(result)) return { ok: false as const, quota: true, reason: '', drafts: [] as ParsedDraft[] }
    const payload = draftPayload(result)
    if (payload.value) {
      if (isErrorPayload(payload.value)) {
        console.log(JSON.stringify(payload.value))
        return {
          ok: false as const,
          quota: false,
          reason: errorMessage(payload.value).trim() || 'JSON을 읽지 못했습니다',
          drafts: [] as ParsedDraft[],
        }
      }
      return { ok: true as const, quota: false, reason: '', drafts: parseDraft(payload.value) }
    }
    const parsed = extractJson(payload.text)
    if (!parsed) {
      console.log(payload.text || JSON.stringify(result))
      const message = errorMessage(result).trim()
      return {
        ok: false as const,
        quota: false,
        reason: payload.text ? 'JSON을 읽지 못했습니다' : message || '응답이 비어 있습니다',
        drafts: [] as ParsedDraft[],
      }
    }
    return { ok: true as const, quota: false, reason: '', drafts: parseDraft(parsed) }
  } catch (error) {
    if (isQuotaError(error)) return { ok: false as const, quota: true, reason: '', drafts: [] as ParsedDraft[] }
    console.log(error instanceof Error ? error.message : error)
    return {
      ok: false as const,
      quota: false,
      reason: errorMessage(error).trim() || '요청에 실패했습니다',
      drafts: [] as ParsedDraft[],
    }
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
    drafts.push({ kind: 'summary', content: line, ownerName: '', due: null, perspective: null })
  }
  for (const item of decisionItems(data.decisions)) {
    drafts.push({ kind: 'decision', content: item.content, ownerName: '', due: null, perspective: item.perspective })
  }
  const actions = Array.isArray(data.actions) ? data.actions : []
  for (const item of actions) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const task = textValue(row.task) || textValue(row.content)
    if (!task) continue
    const ownerName = textValue(row.owner) || textValue(row.owner_name) || textValue(row.name)
    const due = textValue(row.due) || textValue(row.due_date)
    drafts.push({ kind: 'action', content: task, ownerName, due: due || null, perspective: null })
  }
  for (const line of lines(data.unresolved)) {
    drafts.push({ kind: 'unresolved', content: line, ownerName: '', due: null, perspective: null })
  }
  return drafts
}

function decisionItems(value: unknown) {
  if (typeof value === 'string') {
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((content) => ({ content, perspective: null as string | null }))
  }
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (typeof item === 'string' && item.trim()) return [{ content: item.trim(), perspective: null as string | null }]
    if (!item || typeof item !== 'object' || Array.isArray(item)) return []
    const row = item as Record<string, unknown>
    const content = textValue(row.content) || textValue(row.decision) || textValue(row.text)
    if (!content) return []
    return [{ content, perspective: perspectiveKey(row.perspective) }]
  })
}

function perspectiveKey(value: unknown) {
  if (typeof value !== 'string') return null
  const key = value.trim()
  if (key === 'financial' || key === 'customer' || key === 'process' || key === 'growth') return key
  return null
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
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const source = (fenced ? fenced[1] : text).trim()
  if (!source) return null
  try {
    const direct = JSON.parse(source) as unknown
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct
  } catch {
    /* The model may wrap the object in prose. */
  }
  let from = 0
  while (from < source.length) {
    const start = source.indexOf('{', from)
    if (start < 0) return null
    const end = balancedObjectEnd(source, start)
    if (end > start) {
      try {
        const parsed = JSON.parse(source.slice(start, end)) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
      } catch {
        /* Try the next brace. */
      }
    }
    from = start + 1
  }
  return null
}

function balancedObjectEnd(text: string, start: number) {
  let depth = 0
  let inString = false
  let escape = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escape) escape = false
      else if (char === '\\') escape = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return -1
}

function isErrorPayload(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if ('summary' in record || 'decisions' in record || 'actions' in record || 'unresolved' in record) return false
  return 'error' in record || 'errors' in record || 'message' in record
}

function draftPayload(result: unknown) {
  if (typeof result === 'string') return { value: null as unknown, text: result }
  if (!result || typeof result !== 'object') return { value: null as unknown, text: '' }
  const record = result as Record<string, unknown>
  const response = payloadOf(record.response)
  if (response) return response
  if (record.result && typeof record.result === 'object') {
    const nested = payloadOf((record.result as Record<string, unknown>).response)
    if (nested) return nested
  }
  const choices = record.choices
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === 'object') {
    const message = (choices[0] as Record<string, unknown>).message
    if (message && typeof message === 'object') {
      const content = payloadOf((message as Record<string, unknown>).content)
      if (content) return content
    }
  }
  return { value: null as unknown, text: '' }
}

function payloadOf(value: unknown): { value: unknown; text: string } | null {
  if (typeof value === 'string') return { value: null, text: value }
  if (Array.isArray(value)) {
    const text = value.map(partText).join('')
    return text ? { value: null, text } : null
  }
  if (value && typeof value === 'object') return { value, text: '' }
  return null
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
