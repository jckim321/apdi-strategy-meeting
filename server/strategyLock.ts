import { json, requireChair, type Env, type MemberRecord } from './gate.ts'

const cookieName = 'strategy_unlock'
const openFor = 12 * 60 * 60
const lockFor = 10 * 60 * 1000
const failLimit = 5

type FailState = { n: number; until: number }

function pinOf(env: Env) {
  const value = (env as Env & { STRATEGY_PIN?: string }).STRATEGY_PIN
  return typeof value === 'string' ? value.trim() : ''
}

function failKey(email: string) {
  return `strategy_pin_fail:${email}`
}

function openKey(email: string) {
  return `strategy_open:${email}`
}

function respond(body: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ 'Cache-Control': 'no-store' })
  if (cookie) headers.set('Set-Cookie', cookie)
  return Response.json(body, { status, headers })
}

function cookieLine(value: string, maxAge: number, secure: boolean) {
  const parts = [`${cookieName}=${value}`, 'HttpOnly', 'Path=/', 'SameSite=Lax', `Max-Age=${maxAge}`]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

function requestSecure(request: Request) {
  return new URL(request.url).protocol === 'https:'
}

function readCookie(request: Request) {
  const header = request.headers.get('Cookie') ?? ''
  for (const part of header.split(';')) {
    const text = part.trim()
    const eq = text.indexOf('=')
    if (eq <= 0) continue
    if (text.slice(0, eq) === cookieName) return text.slice(eq + 1)
  }
  return ''
}

async function sha256(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return new Uint8Array(hash)
}

function sameBytes(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index]
  return diff === 0
}

async function sign(secret: string, payload: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  return [...new Uint8Array(sig)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function pinsMatch(secret: string, given: string) {
  return sameBytes(await sha256(secret), await sha256(given))
}

async function cookieOpen(env: Env, request: Request, email: string) {
  const secret = pinOf(env)
  const token = readCookie(request)
  const dot = token.lastIndexOf('.')
  if (!secret || dot <= 0) return false
  const exp = Number(token.slice(0, dot))
  const sig = token.slice(dot + 1)
  if (!Number.isFinite(exp) || exp * 1000 <= Date.now()) return false
  const saved = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`)
    .bind(openKey(email))
    .first<{ value: string | null }>()
  if (saved?.value !== String(exp)) return false
  const expected = await sign(secret, String(exp))
  return sameBytes(await sha256(expected), await sha256(sig))
}

async function readFail(env: Env, email: string): Promise<FailState> {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`)
    .bind(failKey(email))
    .first<{ value: string | null }>()
  if (!row?.value) return { n: 0, until: 0 }
  try {
    const parsed = JSON.parse(row.value) as { n?: unknown; until?: unknown }
    const n = Number(parsed.n)
    const until = Number(parsed.until)
    return { n: Number.isFinite(n) ? n : 0, until: Number.isFinite(until) ? until : 0 }
  } catch {
    return { n: 0, until: 0 }
  }
}

async function writeFail(env: Env, email: string, state: FailState) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(failKey(email), JSON.stringify(state))
    .run()
}

function clearCookie(request: Request) {
  return cookieLine('', 0, requestSecure(request))
}

export function readFlag(value: unknown) {
  if (value === 1 || value === '1' || value === true) return 1
  if (value === 0 || value === '0' || value === false) return 0
  return null
}

export async function requireStrategy(env: Env, request: Request): Promise<MemberRecord | Response> {
  const chair = await requireChair(env, request)
  if (chair instanceof Response) return chair
  if (!pinOf(env) || !(await cookieOpen(env, request, chair.email))) return json(null, 403)
  return chair
}

export async function strategyStatus(env: Env, request: Request) {
  const chair = await requireChair(env, request)
  if (chair instanceof Response) return chair
  const configured = pinOf(env) !== ''
  const fail = await readFail(env, chair.email)
  const locked = fail.until > Date.now()
  const open = configured && !locked && (await cookieOpen(env, request, chair.email))
  return respond({ configured, open, retry_at: locked ? fail.until : null })
}

export async function unlockStrategy(env: Env, request: Request) {
  const chair = await requireChair(env, request)
  if (chair instanceof Response) return chair
  const secret = pinOf(env)
  if (!secret) return respond({ error: '관리자 PIN이 설정되지 않았습니다' }, 400)
  const fail = await readFail(env, chair.email)
  const count = fail.until > 0 && fail.until <= Date.now() ? 0 : fail.n
  if (fail.until > Date.now()) {
    return respond({ error: '10분 동안 다시 시도할 수 없습니다', retry_at: fail.until }, 429)
  }
  let pin = ''
  try {
    const body = await request.json()
    pin = body && typeof body === 'object' && typeof (body as { pin?: unknown }).pin === 'string'
      ? (body as { pin: string }).pin.trim()
      : ''
  } catch {
    pin = ''
  }
  if (!/^\d{4}$/.test(pin) || !(await pinsMatch(secret, pin))) {
    const n = count + 1
    const until = n >= failLimit ? Date.now() + lockFor : 0
    await writeFail(env, chair.email, { n, until })
    if (until > 0) return respond({ error: '10분 동안 다시 시도할 수 없습니다', retry_at: until }, 429)
    return respond({ error: 'PIN이 올바르지 않습니다' }, 401)
  }
  await env.DB.prepare(`DELETE FROM settings WHERE key = ?`).bind(failKey(chair.email)).run()
  const exp = Math.floor(Date.now() / 1000) + openFor
  await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(openKey(chair.email), String(exp))
    .run()
  const token = `${exp}.${await sign(secret, String(exp))}`
  return respond({ ok: true }, 200, cookieLine(token, openFor, requestSecure(request)))
}

export async function lockStrategy(env: Env, request: Request) {
  const chair = await requireChair(env, request)
  if (chair instanceof Response) return chair
  await env.DB.prepare(`DELETE FROM settings WHERE key = ?`).bind(openKey(chair.email)).run()
  return respond({ ok: true }, 200, clearCookie(request))
}
