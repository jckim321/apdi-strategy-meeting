import { json, requireChair, type Env } from '../../../../../server/gate.ts'
import { readRecord, routeParam } from '../minutes/index.ts'
import { liveMeeting } from './index.ts'

export const onRequestPut = async (context: {
  request: Request
  env: Env
  params: { id?: string | string[] }
}): Promise<Response> => {
  const chair = await requireChair(context.env, context.request)
  if (chair instanceof Response) return chair
  const meetingId = routeParam(context.params, 'id')
  if (!meetingId) return json(null, 400)
  if (!(await liveMeeting(context.env, meetingId))) return json(null, 404)

  const record = await readRecord(context.request)
  if (!record || !('minutes' in record)) return json(null, 400)
  const raw = record.minutes
  let value = ''
  if (raw != null && raw !== '') {
    const minutes = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : NaN
    if (!Number.isInteger(minutes) || minutes < 1) return json(null, 400)
    value = String(minutes * 60)
  }

  await context.env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES ('speak_limit_sec', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(value)
    .run()
  return json({ ok: true })
}
