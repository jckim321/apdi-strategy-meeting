import type { Env } from './gate.ts'

export async function proposalThreshold(env: Env) {
  const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'proposal_threshold'`).first<{
    value: string | null
  }>()
  const text = row?.value?.trim() ?? ''
  if (text) {
    const number = Number(text)
    if (Number.isInteger(number) && number >= 0) return number
  }
  const members = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM members WHERE status = 'active'`,
  ).first<{ count: number }>()
  const count = Number(members?.count ?? 0)
  return Math.ceil((Number.isFinite(count) ? count : 0) / 2)
}
