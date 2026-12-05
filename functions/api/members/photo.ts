import { activeMember, json, requireChair, type Env } from '../../../server/gate.ts'

const maxBytes = 1_500_000

type PhotoEnv = Env & {
  SLIDES: {
    put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>
    get(key: string): Promise<{ body: ReadableStream | null } | null>
    delete(key: string): Promise<void>
  }
}

function isJpeg(bytes: Uint8Array) {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

function readEmail(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

export const onRequestGet = async (context: { request: Request; env: PhotoEnv }): Promise<Response> => {
  const member = await activeMember(context.env, context.request)
  if (!member) return json(null, 403)
  const email = readEmail(new URL(context.request.url).searchParams.get('email'))
  if (!email) return json(null, 400)
  const row = await context.env.DB.prepare(`SELECT photo_key FROM members WHERE email = ?`)
    .bind(email)
    .first<{ photo_key: string | null }>()
  if (!row?.photo_key) return json(null, 404)
  const object = await context.env.SLIDES.get(row.photo_key)
  if (!object?.body) return json(null, 404)
  return new Response(object.body, {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' },
  })
}

export const onRequestPost = async (context: { request: Request; env: PhotoEnv }): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  let form: FormData
  try {
    form = await context.request.formData()
  } catch {
    return json(null, 400)
  }
  const email = readEmail(form.get('email'))
  const file = form.get('file')
  if (!email || !(file instanceof File)) return json(null, 400)
  const current = await context.env.DB.prepare(`SELECT photo_key FROM members WHERE email = ?`)
    .bind(email)
    .first<{ photo_key: string | null }>()
  if (!current) return json(null, 404)
  if (file.size <= 0 || file.size > maxBytes || file.type !== 'image/jpeg') return json(null, 400)
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.byteLength <= 0 || bytes.byteLength > maxBytes || !isJpeg(bytes)) return json(null, 400)
  const key = `members/${crypto.randomUUID()}.jpg`
  await context.env.SLIDES.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } })
  await context.env.DB.prepare(`UPDATE members SET photo_key = ? WHERE email = ?`).bind(key, email).run()
  if (current.photo_key && current.photo_key !== key) await context.env.SLIDES.delete(current.photo_key)
  return json({ ok: true })
}

export const onRequestDelete = async (context: { request: Request; env: PhotoEnv }): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  let email = ''
  try {
    const body = await context.request.json()
    email = body && typeof body === 'object' && !Array.isArray(body) ? readEmail((body as { email?: unknown }).email) : ''
  } catch {
    email = ''
  }
  if (!email) return json(null, 400)
  const current = await context.env.DB.prepare(`SELECT photo_key FROM members WHERE email = ?`)
    .bind(email)
    .first<{ photo_key: string | null }>()
  if (!current) return json(null, 404)
  if (current.photo_key) await context.env.SLIDES.delete(current.photo_key)
  await context.env.DB.prepare(`UPDATE members SET photo_key = NULL WHERE email = ?`).bind(email).run()
  return json({ ok: true })
}
