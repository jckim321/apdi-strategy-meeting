import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const bucket = 'apdi-strategy-meeting'
const root = resolve('backup', 'r2')

function run(args) {
  return spawnSync('npx', args, { encoding: 'utf8', shell: true })
}

function rowsOf(stdout) {
  const start = stdout.indexOf('[')
  const end = stdout.lastIndexOf(']')
  if (start < 0 || end < start) throw new Error('D1 응답에 JSON이 없습니다')
  const parsed = JSON.parse(stdout.slice(start, end + 1))
  const first = Array.isArray(parsed) ? parsed[0] : parsed
  return Array.isArray(first?.results) ? first.results : []
}

function query(sql) {
  const result = run(['wrangler', 'd1', 'execute', bucket, '--remote', '--json', `--command="${sql}"`])
  if (result.status !== 0) {
    const message = (result.stderr || result.stdout || '').trim()
    throw new Error(message || 'D1 조회에 실패했습니다')
  }
  return rowsOf(result.stdout || '')
}

function safeKey(value) {
  if (typeof value !== 'string') return null
  const key = value.trim()
  if (!key || key.includes('..') || key.startsWith('/') || key.includes('\\')) return null
  return key
}

function addKey(keys, value) {
  const key = safeKey(value)
  if (key) keys.add(key)
}

const stored = new Set()
const derived = new Set()

const storedQueries = [
  `SELECT file_key AS key FROM slides WHERE file_key IS NOT NULL AND trim(file_key) != ''`,
  `SELECT file_key AS key FROM recordings WHERE file_key IS NOT NULL AND trim(file_key) != ''`,
  `SELECT photo_key AS key FROM members WHERE photo_key IS NOT NULL AND trim(photo_key) != ''`,
]

for (const sql of storedQueries) {
  try {
    for (const row of query(sql)) addKey(stored, row.key)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
  }
}

try {
  for (const row of query(`SELECT id FROM meetings`)) {
    const id = safeKey(row.id)
    if (id) derived.add(`audio/${id}/session.json`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
}

try {
  for (const row of query(`SELECT id, meeting_id FROM recordings`)) {
    const meetingId = safeKey(row.meeting_id)
    const id = safeKey(row.id)
    if (meetingId && id) derived.add(`audio/${meetingId}/errors/${id}.json`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
}

function download(key) {
  const dest = resolve(root, ...key.split('/'))
  if (!dest.startsWith(root)) throw new Error(`경로를 벗어날 수 없습니다: ${key}`)
  mkdirSync(dirname(dest), { recursive: true })
  const result = run(['wrangler', 'r2', 'object', 'get', `${bucket}/${key}`, '--remote', '--file', dest])
  if (result.status !== 0) {
    rmSync(dest, { force: true })
    return false
  }
  return true
}

let saved = 0
let missingStored = 0
for (const key of stored) {
  if (download(key)) {
    saved += 1
    console.log(key)
  } else {
    missingStored += 1
    console.error(`받지 못함: ${key}`)
  }
}

let derivedSaved = 0
for (const key of derived) {
  if (stored.has(key)) continue
  if (download(key)) {
    derivedSaved += 1
    console.log(key)
  }
}

console.log(`저장 ${saved + derivedSaved}개, DB 키 누락 ${missingStored}개`)
if (missingStored > 0) process.exit(1)
