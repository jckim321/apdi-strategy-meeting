export type MemberRecord = {
  email: string
  name: string
  phone: string | null
  role: string
  status: string
}

type Bound = {
  bind: (...values: Array<string | null>) => Bound
  first: <T>() => Promise<T | null>
  all: <T>() => Promise<{ results?: T[] }>
  run: () => Promise<{ meta?: { changes?: number } }>
}

export type Env = {
  DB: {
    prepare: (query: string) => Bound
  }
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export function accessEmail(request: Request): string | null {
  const email = request.headers.get('Cf-Access-Authenticated-User-Email')
  return email && email.trim() ? email.trim() : null
}

export async function activeMember(
  env: Env,
  request: Request,
): Promise<MemberRecord | null> {
  const email = accessEmail(request)
  if (!email) return null
  const member = await env.DB.prepare(
    'SELECT email, name, phone, role, status FROM members WHERE email = ?',
  )
    .bind(email)
    .first<MemberRecord>()
  if (!member || member.status !== 'active') return null
  return member
}

export async function requireChair(
  env: Env,
  request: Request,
): Promise<MemberRecord | Response> {
  const member = await activeMember(env, request)
  if (!member || member.role !== 'chair') return json(null, 403)
  return member
}
