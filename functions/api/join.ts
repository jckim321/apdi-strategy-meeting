import { accessEmail, json, type Env, type MemberRecord } from '../../server/gate.ts'

async function validCode(env: Env, code: string): Promise<boolean> {
  const invite = await env.DB.prepare(
    `SELECT code FROM invites WHERE code = ? AND expires_at > datetime('now')`,
  )
    .bind(code)
    .first<{ code: string }>()
  return Boolean(invite)
}

function joinState(member: MemberRecord | null): 'form' | 'waiting' | 'active' | 'blocked' {
  if (!member) return 'form'
  if (member.status === 'pending') return 'waiting'
  if (member.status === 'active') return 'active'
  return 'blocked'
}

export const onRequestGet = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const url = new URL(context.request.url)
  const code = url.searchParams.get('code')?.trim() ?? ''
  const email = accessEmail(context.request)
  if (!code || !email || !(await validCode(context.env, code))) {
    return json(null, 403)
  }

  const member = await context.env.DB.prepare(
    'SELECT email, name, phone, role, status FROM members WHERE email = ?',
  )
    .bind(email)
    .first<MemberRecord>()

  return json({ state: joinState(member) })
}

export const onRequestPost = async (context: {
  request: Request
  env: Env
}): Promise<Response> => {
  const email = accessEmail(context.request)
  if (!email) return json(null, 403)

  let body: { code?: unknown; name?: unknown; phone?: unknown }
  try {
    body = await context.request.json()
  } catch {
    return json(null, 400)
  }

  const code = typeof body.code === 'string' ? body.code.trim() : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
  if (!code || !name || !phone || !(await validCode(context.env, code))) {
    return json(null, 403)
  }

  const existing = await context.env.DB.prepare(
    'SELECT email, name, phone, role, status FROM members WHERE email = ?',
  )
    .bind(email)
    .first<MemberRecord>()
  if (existing) return json({ state: joinState(existing) })

  await context.env.DB.prepare(
    `INSERT INTO members (email, name, phone, role, status)
     VALUES (?, ?, ?, 'member', 'pending')`,
  )
    .bind(email, name, phone)
    .run()

  return json({ state: 'waiting' })
}
