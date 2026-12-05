import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { messageTemplates } from './messageTemplates'

const sections = ['홈', '회의', '화상', '일정', '실행', '참여'] as const

const sectionLead: Record<(typeof sections)[number], string> = {
  홈: '다음 회의와 해야 할 일, 4대 지표 현황을 한눈에 봅니다.',
  회의: '회의를 열면 안건별 발표 자료·사전 의견·회의록을 볼 수 있습니다.',
  화상: '대표가 위원을 긴급 화상회의로 소집하는 곳입니다.',
  일정: '달력·연간 로드맵·연간 주요활동을 바꿔 볼 수 있습니다.',
  실행: '회의에서 정한 결정과 해야 할 일을 담당·기한별로 봅니다.',
  참여: '안건 제안과 의견, 아이디어를 남기는 곳입니다.',
}

const slideUploadHint =
  "PDF 파일만 올릴 수 있습니다(50MB 이하). 파워포인트는 'PDF로 저장' 후 올려 주세요. 올리면 모든 위원이 여기서 보고 쪽마다 질문할 수 있습니다."
const slideQuestionHint = '지금 보는 쪽에 질문을 남기면 발표자가 답합니다. (회의 전체 자료는 대표가 답합니다)'
const proposalHint =
  '제안하면 대표가 확인해 회의 안건으로 채택합니다. 채택되면 제안하신 분이 발표자가 되어 자료를 올릴 수 있습니다.'

type Section = (typeof sections)[number] | '위원' | '전략'
type ThemeName = 'dark' | 'light'
type Gate = 'loading' | 'denied' | 'pending' | 'ready'
type JoinView = 'loading' | 'invalid' | 'form' | 'waiting' | 'active' | 'blocked'
type PendingPerson = { email: string; name: string; phone: string | null }
type ListedMember = { email: string; name: string; role: string; status: string }
type MeetingItem = {
  id: string
  round: number
  title: string
  starts_at: string
  location: string | null
  online_url: string | null
  description: string | null
  status: string
  yes_count: number
}
type MeetingList = {
  total: number
  upcoming: MeetingItem[]
  past: MeetingItem[]
}
type MeetingDetail = MeetingItem & { total: number; mine: 'yes' | 'no' | null }
type HomeAgenda = { id: string; title: string; minutes: number }
type HomeNext = {
  id: string
  round: number
  title: string
  starts_at: string
  place: string | null
  yes_count: number
  total: number
  slide_count: number
  agenda_count: number
  pre_comment_count: number
  agendas: HomeAgenda[]
}
type HomeQuality = { round: number; title: string; average: string }
type HomeData = {
  next: HomeNext | null
  pending_members: number
  actions_due: number
  reports_due: number
  minutes_waiting: number
  minutes_meeting_id: string | null
  evaluations_due: number
  evaluation_meeting_id: string | null
  votes_waiting: number
  votes_meeting_id: string | null
  proposals_unseen: number
  ideas_new?: number
  execution: { total: number; done: number; progress: number; delayed: number } | null
  quality: HomeQuality[]
  bsc?: {
    perspective: string
    score: number | null
    waiting?: boolean
    metrics: { name: string; rate: number | null; waiting?: boolean; target?: number | null; unit?: string }[]
  }[]
  bsc_year?: number
  bsc_has_target?: boolean
  shared_strategy?: {
    metrics: { name: string; rate: number | null }[]
    events: {
      title: string
      start_date: string
      end_date: string | null
      progress: number | null
      key_plan: number
      plan_status: string
    }[]
  }
}
type EvalAgenda = { id: string; title: string }
type EvalVote = { agenda_id: string; title: string | null; votes: number }
type EvalResults = {
  prep: string
  discussion: string
  time_mgmt: string
  clarity: string
  overall: string
  votes: EvalVote[]
  wishes: string[]
}
type EvalView = {
  ended: boolean
  submitted?: boolean
  published?: boolean
  count?: number
  total?: number
  agendas?: EvalAgenda[]
  results?: EvalResults | null
}

const meetingTabs = ['안건', '자료', '회의록', '평가'] as const
const statusLabel: Record<string, string> = {
  scheduled: '예정',
  live: '진행 중',
  ended: '종료',
}

function dday(startsAt: string) {
  const start = new Date(startsAt)
  const today = new Date()
  const startDay = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())
  const todayDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const diff = Math.round((startDay - todayDay) / 86400000)
  if (diff === 0) return 'D-Day'
  if (diff > 0) return `D-${diff}`
  return `D+${-diff}`
}

function pad2(value: number) {
  return String(value).padStart(2, '0')
}

function seoulParts(date: Date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
}

function partOf(parts: Intl.DateTimeFormatPart[], type: string) {
  return parts.find((part) => part.type === type)?.value ?? ''
}

function clockLabel(date: Date) {
  const parts = seoulParts(date)
  const weekday = partOf(parts, 'weekday').replace('.', '').slice(0, 3).toUpperCase()
  return `${partOf(parts, 'year')}.${partOf(parts, 'month')}.${partOf(parts, 'day')} ${weekday} ${partOf(parts, 'hour')}:${partOf(parts, 'minute')} KST`
}

function greetingFor(date: Date) {
  const hour = Number(partOf(seoulParts(date), 'hour'))
  if (hour < 12) return '좋은 아침입니다'
  if (hour < 18) return '좋은 오후입니다'
  return '좋은 저녁입니다'
}

function meetingWhen(startsAt: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(startsAt)
  if (!match) return startsAt.replace('T', ' ')
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const week = '일월화수목금토'[date.getDay()]
  return `${Number(match[2])}월 ${Number(match[3])}일(${week}) ${match[4]}:${match[5]}`
}

function countdownOf(startsAt: string, now: Date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(startsAt)
  if (!match) return { days: 0, hours: 0, minutes: 0 }
  const target = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
  )
  const diff = Math.max(0, target.getTime() - now.getTime())
  return {
    days: Math.floor(diff / 86400000),
    hours: Math.floor((diff % 86400000) / 3600000),
    minutes: Math.floor((diff % 3600000) / 60000),
  }
}

const perspectives = [
  { key: 'financial', name: '재무', tone: 'tone-1' },
  { key: 'customer', name: '고객', tone: 'tone-2' },
  { key: 'process', name: '내부 프로세스', tone: 'tone-3' },
  { key: 'growth', name: '학습·성장', tone: 'tone-4' },
]

function PerspectiveChips({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="perspective-chips" role="group" aria-label="관점">
      {perspectives.map((item) => (
        <button
          key={item.key}
          type="button"
          className={value === item.key ? `perspective-chip is-on ${item.tone}` : `perspective-chip ${item.tone}`}
          aria-pressed={value === item.key}
          onClick={() => onChange(value === item.key ? '' : item.key)}
        >
          {item.name}
        </button>
      ))}
    </div>
  )
}

function PerspectiveMark({ value }: { value: string | null | undefined }) {
  const item = perspectives.find((row) => row.key === value)
  if (!item) return null
  return <span className={`perspective-chip is-on ${item.tone}`}>{item.name}</span>
}

function formatGrouped(value: number) {
  if (!Number.isFinite(value)) return '—'
  const negative = value < 0
  const [intRaw, frac] = String(Math.abs(value)).split('.')
  const grouped = Number(intRaw).toLocaleString('ko-KR')
  return `${negative ? '-' : ''}${grouped}${frac ? `.${frac}` : ''}`
}

function formatWon(value: number) {
  const sign = value < 0 ? '-' : ''
  const abs = Math.abs(value)
  const eok = Math.floor(abs / 100000000)
  const man = Math.floor((abs % 100000000) / 10000)
  const rest = abs % 10000
  const parts = [`${formatGrouped(eok)}억`]
  if (man > 0) parts.push(`${formatGrouped(man)}만`)
  if (rest > 0) parts.push(formatGrouped(rest))
  return `${sign}${parts.join(' ')} 원`
}

function formatMeasure(value: number, unit: string) {
  if (unit === '원' && Math.abs(value) >= 100000000 && Number.isInteger(value)) return formatWon(value)
  return `${formatGrouped(value)}${unit}`
}

function amountText(value: number | null | undefined, unit: string) {
  if (value == null) return `—${unit}`
  return formatMeasure(value, unit)
}

function groupAmount(value: string) {
  const cleaned = value.replace(/,/g, '').replace(/[^\d.-]/g, '')
  const negative = cleaned.startsWith('-')
  const body = (negative ? cleaned.slice(1) : cleaned).replace(/-/g, '')
  const dot = body.indexOf('.')
  const intRaw = dot >= 0 ? body.slice(0, dot) : body
  const frac = dot >= 0 ? body.slice(dot + 1).replace(/\./g, '') : null
  const grouped = intRaw ? Number(intRaw).toLocaleString('ko-KR') : ''
  return `${negative ? '-' : ''}${grouped}${frac == null ? '' : `.${frac}`}`
}

function amountOrNull(value: string) {
  const cleaned = value.replace(/,/g, '').trim()
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') return null
  const number = Number(cleaned)
  return Number.isFinite(number) ? number : null
}

function seoulDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function seoulYearElapsed(viewYear: number | null | undefined) {
  if (viewYear == null) return null
  const today = seoulDay()
  const year = Number(today.slice(0, 4))
  if (viewYear !== year) return null
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const total = leap ? 366 : 365
  const start = Date.parse(`${year}-01-01T00:00:00+09:00`)
  const current = Date.parse(`${today}T00:00:00+09:00`)
  const day = Math.round((current - start) / 86400000) + 1
  const clamped = Math.min(total, Math.max(1, day))
  return (clamped / total) * 100
}

function Ring({ tone, rate }: { tone?: string; rate?: number | null }) {
  const radius = 36
  const length = 2 * Math.PI * radius
  const shown = rate == null ? null : Math.max(0, Math.min(100, rate))
  return (
    <div className={tone && shown != null ? `ring-wrap ${tone}` : shown == null ? 'ring-wrap is-empty' : 'ring-wrap'}>
      <svg className="ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle className="ring-track" cx="50" cy="50" r={radius} />
        {shown != null ? (
          <circle
            className="ring-value"
            cx="50"
            cy="50"
            r={radius}
            strokeDasharray={length}
            strokeDashoffset={length * (1 - shown / 100)}
          />
        ) : null}
      </svg>
      {shown != null ? <strong>{formatGrouped(shown)}%</strong> : <strong>—</strong>}
    </div>
  )
}

function ThemeSwitch({ theme, onTheme }: { theme: ThemeName; onTheme: (theme: ThemeName) => void }) {
  return (
    <button
      type="button"
      className="theme-switch"
      aria-label={theme === 'dark' ? '화이트로 전환' : '다크로 전환'}
      onClick={() => onTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}

const joinNotice =
  '카카오톡에서 여셨다면 오른쪽 위 메뉴 → 다른 브라우저로 열기를 눌러 주세요. 안드로이드는 Chrome 메뉴(⋮) → 홈 화면에 추가, 아이폰은 Safari 공유 → 홈 화면에 추가를 하시면 앱처럼 쓸 수 있습니다.'

function isJoinPath() {
  const path = window.location.pathname
  return path === '/join' || path === '/join/'
}

function readTheme(): ThemeName {
  try {
    return localStorage.getItem('theme') === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function useTheme(): [ThemeName, (theme: ThemeName) => void] {
  const [theme, setTheme] = useState<ThemeName>(readTheme)
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'light' ? '#F4F7FB' : '#060A12')
    try {
      localStorage.setItem('theme', theme)
    } catch {
      /* ignore */
    }
  }, [theme])
  return [theme, setTheme]
}

export default function App() {
  const [theme, setTheme] = useTheme()
  if (isJoinPath()) return <JoinPage theme={theme} onTheme={setTheme} />
  return <HomeScreen theme={theme} onTheme={setTheme} />
}

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  )
}

function HomeIcon() {
  return (
    <Glyph>
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />
    </Glyph>
  )
}

function MeetingIcon() {
  return (
    <Glyph>
      <path d="M5 7h14v8H8l-3 3z" />
    </Glyph>
  )
}

function CameraIcon() {
  return (
    <Glyph>
      <rect x="3" y="7" width="12" height="10" rx="2" />
      <path d="M15 10.5 21 8v8l-6-2.5z" />
    </Glyph>
  )
}

function CalendarIcon() {
  return (
    <Glyph>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3.5V7M16 3.5V7M4 10h16" />
    </Glyph>
  )
}

function RunIcon() {
  return (
    <Glyph>
      <path d="M8 6h11M8 12h11M8 18h11" />
      <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </Glyph>
  )
}

function MemberIcon() {
  return (
    <Glyph>
      <circle cx="12" cy="8" r="3" />
      <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
    </Glyph>
  )
}

function JoinIcon() {
  return (
    <Glyph>
      <circle cx="9" cy="9" r="3" />
      <path d="M4 19.5a5 5 0 0 1 10 0" />
      <path d="M17 8v6M14 11h6" />
    </Glyph>
  )
}

function LockIcon() {
  return (
    <Glyph>
      <rect x="6" y="11" width="12" height="8" rx="1.5" />
      <path d="M8.5 11V8.5a3.5 3.5 0 0 1 7 0V11" />
    </Glyph>
  )
}

function SunIcon() {
  return (
    <Glyph>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </Glyph>
  )
}

function MoonIcon() {
  return (
    <Glyph>
      <path d="M16 14.5A6.5 6.5 0 0 1 9.5 5 6.5 6.5 0 1 0 16 14.5z" />
    </Glyph>
  )
}

const sectionIcon: Record<(typeof sections)[number], ReactNode> = {
  홈: <HomeIcon />,
  회의: <MeetingIcon />,
  화상: <CameraIcon />,
  일정: <CalendarIcon />,
  실행: <RunIcon />,
  참여: <JoinIcon />,
}

function CommandHome({
  name,
  email,
  chair,
  home,
  now,
  theme,
  onTheme,
  onSection,
  onCreate,
  onOpen,
  onEval,
  onBox,
}: {
  name: string
  email: string
  chair: boolean
  home: HomeData | null
  now: Date
  theme: ThemeName
  onTheme: (theme: ThemeName) => void
  onSection: (section: Section) => void
  onCreate: () => void
  onOpen: (id: string, tab: (typeof meetingTabs)[number]) => void
  onEval: (id: string) => void
  onBox: () => void
}) {
  const tasks = home
    ? [
        chair && home.pending_members > 0
          ? { label: '가입 승인 대기', count: home.pending_members, go: () => onSection('위원') }
          : null,
        home.actions_due > 0
          ? { label: '내 실행과제 · 기한 7일 이내', count: home.actions_due, go: () => onSection('실행') }
          : null,
        home.reports_due > 0
          ? { label: '진행 보고 필요', count: home.reports_due, go: () => onSection('실행') }
          : null,
        chair && home.minutes_waiting > 0
          ? {
              label: '회의록 확정 대기',
              count: home.minutes_waiting,
              go: () =>
                home.minutes_meeting_id
                  ? onOpen(home.minutes_meeting_id, '회의록')
                  : onSection('회의'),
            }
          : null,
        home.evaluations_due > 0
          ? {
              label: '내가 아직 안 한 회의 평가',
              count: home.evaluations_due,
              go: () =>
                home.evaluation_meeting_id ? onEval(home.evaluation_meeting_id) : onSection('회의'),
            }
          : null,
        home.votes_waiting > 0
          ? {
              label: '투표 대기',
              count: home.votes_waiting,
              go: () => (home.votes_meeting_id ? onOpen(home.votes_meeting_id, '안건') : onSection('회의')),
            }
          : null,
        home.proposals_unseen > 0
          ? { label: '안건함 · 새 제안', count: home.proposals_unseen, go: onBox }
          : null,
        chair && (home.ideas_new ?? 0) > 0
          ? { label: '새 전략 제안', count: home.ideas_new ?? 0, go: () => onSection('전략') }
          : null,
      ].filter((row) => row != null)
    : []
  const [menu, setMenu] = useState(false)
  const [photo, setPhoto] = useState(true)
  useEffect(() => {
    setPhoto(true)
  }, [email])
  const next = home?.next ?? null
  const count = next ? countdownOf(next.starts_at, now) : null
  const rate =
    home?.execution && home.execution.total > 0
      ? Math.round((home.execution.done / home.execution.total) * 100)
      : null
  const yearTick = seoulYearElapsed(home?.bsc_year)

  return (
    <div className="command">
      <div className="command-head">
        <div>
          <p className="kicker en">
            APDI STRATEGY ROOM<span className="kicker-rest"> · COMMAND CENTER</span>
          </p>
          <h1>
            {greetingFor(now)}, {name}님
          </h1>
          <p className="screen-lead">{sectionLead.홈}</p>
        </div>
        <div className="head-tools">
          <p className="now">{clockLabel(now)}</p>
          <ThemeSwitch theme={theme} onTheme={onTheme} />
          {chair ? (
            <div className="avatar-wrap">
              <button
                type="button"
                className="avatar"
                aria-label="메뉴"
                aria-expanded={menu}
                onClick={() => setMenu((open) => !open)}
              >
                {photo && email ? (
                  <img
                    className="avatar-photo"
                    alt=""
                    src={`/api/members/photo?email=${encodeURIComponent(email)}`}
                    onError={() => setPhoto(false)}
                  />
                ) : (
                  name.slice(0, 2)
                )}
              </button>
              {menu ? (
                <div className="avatar-menu">
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false)
                      onSection('위원')
                    }}
                  >
                    위원 관리
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false)
                      onSection('전략')
                    }}
                  >
                    <LockIcon />
                    전략
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      {home ? (
        <div className="command-grid">
          <section className="panel span-8">
            <p className="kicker en">NEXT SESSION</p>
            {next && count ? (
              <>
                <h2>
                  제{next.round}차 {next.title}
                </h2>
                <p className="meta">
                  {meetingWhen(next.starts_at)}
                  {next.place ? ` · ${next.place}` : ''}
                </p>
                <div className="countdown">
                  <div>
                    <strong>{pad2(count.days)}</strong>
                    <span>일</span>
                  </div>
                  <div>
                    <strong>{pad2(count.hours)}</strong>
                    <span>시간</span>
                  </div>
                  <div>
                    <strong>{pad2(count.minutes)}</strong>
                    <span>분</span>
                  </div>
                </div>
                <div className="timeline">
                  {next.agendas.map((agenda, index) => (
                    <span
                      key={agenda.id}
                      className={`mark-${index % 5}`}
                      style={{ flexGrow: agenda.minutes > 0 ? agenda.minutes : 0 }}
                    />
                  ))}
                </div>
                <ul className="agenda-line">
                  {next.agendas.map((agenda, index) => (
                    <li key={agenda.id}>
                      <i className={`mark-${index % 5}`} />
                      <span>{agenda.title}</span>
                      <b>{formatGrouped(agenda.minutes)}분</b>
                    </li>
                  ))}
                </ul>
                <div className="session-foot">
                  <p className="meta">
                    참석 {formatGrouped(next.yes_count)}/{formatGrouped(next.total)} · 발표 자료 {formatGrouped(next.slide_count)}/{formatGrouped(next.agenda_count)} · 사전 의견{' '}
                    {formatGrouped(next.pre_comment_count)}
                  </p>
                  <div className="command-actions">
                    <button type="button" className="action secondary" onClick={() => onOpen(next.id, '안건')}>
                      참석 응답
                    </button>
                    <button type="button" className="action" onClick={() => onOpen(next.id, '안건')}>
                      회의 준비실 입장 →
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="empty-block">
                <p>예정된 회의가 없습니다</p>
                {chair ? (
                  <button type="button" className="action" onClick={onCreate}>
                    새 회의 만들기
                  </button>
                ) : null}
              </div>
            )}
          </section>
          <section className="panel span-4">
            <p className="kicker">지금 할 일</p>
            {tasks.length ? (
              <div className="queue">
                {tasks.map((row) => (
                  <button key={row.label} type="button" className="queue-row" onClick={row.go}>
                    <span>{row.label}</span>
                    <b>{formatGrouped(row.count)}</b>
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-note">할 일이 없습니다</p>
            )}
          </section>
          {chair ? (
          <section className="panel span-8">
            <p className="kicker en">BALANCED SCORECARD</p>
            <div className="panel-title">
              <h2>
                균형성과표 — 4대 관점
                {home.bsc_year != null ? <span className="num"> {home.bsc_year}</span> : null}
              </h2>
              {home.bsc_has_target ? null : (
                <button type="button" className="text-link" onClick={() => onSection('전략')}>
                  전략 메뉴에서 지표를 설정하세요
                </button>
              )}
            </div>
            {yearTick != null ? <p className="year-tick-note">세로선 = 올해 경과</p> : null}
            <div className="score-grid">
              {perspectives.map((item) => {
                const group = home?.bsc?.find((row) => row.perspective === item.key)
                const score = group?.score
                const lines = group?.metrics ?? []
                const ready = score != null
                const waiting = !ready && lines.length > 0 && Boolean(group?.waiting)
                const slots = [0, 1].map((index) => lines[index] ?? null)
                return (
                  <article key={item.name} className={`score-tile ${item.tone}`}>
                    <h3>{item.name}</h3>
                    <div className="score-head">
                      {ready ? (
                        <>
                          <Ring tone={item.tone} rate={score} />
                          <p className="score-plain num">{formatGrouped(score)}%</p>
                          <span className="score-bar">
                            <i style={{ width: `${Math.min(100, score)}%` }} />
                          </span>
                        </>
                      ) : lines.length > 0 && !waiting ? (
                        <>
                          <Ring />
                          <p className="score-plain num">—</p>
                          <span className="score-bar" />
                        </>
                      ) : lines.length === 0 ? (
                        <>
                          <Ring />
                          <p className="score-plain num">—</p>
                          <span className="score-bar" />
                          <p className="metric-missing">지표 미설정</p>
                        </>
                      ) : null}
                    </div>
                    {slots.map((metric, index) =>
                      metric ? (
                        <div key={metric.name} className="metric-line">
                          <span className="metric-name">{metric.name}</span>
                          <div className="metric-score">
                            <b className="num">{metric.rate != null ? `${formatGrouped(metric.rate)}%` : '-'}</b>
                            <span className="home-metric-scale">
                              <span className="home-metric-bar" aria-hidden="true">
                                <i
                                  style={{
                                    width: metric.rate != null ? `${Math.min(100, Math.max(0, metric.rate))}%` : '0%',
                                  }}
                                />
                              </span>
                              {yearTick != null ? <em className="year-tick" style={{ left: `${yearTick}%` }} /> : null}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div key={`${item.key}-empty-${index}`} className="metric-line is-empty" aria-hidden="true" />
                      ),
                    )}
                  </article>
                )
              })}
            </div>
            <p className="strategy-map">
              <span className="tone-4">학습·성장</span>
              <span> → </span>
              <span className="tone-3">내부 프로세스</span>
              <span> → </span>
              <span className="tone-2">고객</span>
              <span> → </span>
              <span className="tone-1">재무</span>
            </p>
          </section>
          ) : home.shared_strategy &&
            (home.shared_strategy.metrics.length > 0 || home.shared_strategy.events.length > 0) ? (
          <section className="panel span-8">
            <h2>공유된 전략</h2>
            <ul className="shared-list">
              {home.shared_strategy.metrics.map((metric, index) => (
                <li key={`${metric.name}-${index}`}>
                  <span>{metric.name}</span>
                  <b className="num">{metric.rate == null ? '—' : `${formatGrouped(metric.rate)}%`}</b>
                </li>
              ))}
              {home.shared_strategy.events.map((item, index) => (
                <li key={`${item.title}-${item.start_date}-${index}`}>
                  <span>{item.title}</span>
                  <b>
                    {item.end_date && item.end_date !== item.start_date
                      ? `${item.start_date} ~ ${item.end_date}`
                      : item.start_date}
                    {' · '}
                    {item.progress == null ? '—' : `${formatGrouped(item.progress)}%`}
                  </b>
                </li>
              ))}
            </ul>
          </section>
          ) : null}
          <section className="panel span-4">
            <p className="kicker en">EXECUTION</p>
            {home.execution || home.quality.length ? (
              <>
                {home.execution && rate != null ? (
                  <button type="button" className="execution" onClick={() => onSection('실행')}>
                    <Ring rate={rate} />
                    <ul className="exec-counts">
                      <li>
                        <span>완료</span>
                        <b>{formatGrouped(home.execution.done)}</b>
                      </li>
                      <li>
                        <span>진행</span>
                        <b>{formatGrouped(home.execution.progress)}</b>
                      </li>
                      <li>
                        <span>지연</span>
                        <b>{formatGrouped(home.execution.delayed)}</b>
                      </li>
                    </ul>
                  </button>
                ) : (
                  <p className="empty-note">아직 데이터가 없습니다</p>
                )}
                <p className="trend-label">회의 품질 추이</p>
                {home.quality.length ? (
                  <div className="bars">
                    {home.quality.map((item, index) => (
                      <div
                        key={`${item.round}-${index}`}
                        className="bar-col"
                        title={`제${item.round}차 ${item.title} ${item.average}`}
                      >
                        <span
                          className={index === home.quality.length - 1 ? 'bar is-last' : 'bar'}
                          style={{ height: `${(Number(item.average) / 5) * 100}%` }}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="empty-note">아직 데이터가 없습니다</p>
                )}
              </>
            ) : (
              <p className="empty-note">아직 데이터가 없습니다</p>
            )}
          </section>
        </div>
      ) : null}
    </div>
  )
}

function HomeScreen({ theme, onTheme }: { theme: ThemeName; onTheme: (theme: ThemeName) => void }) {
  const [gate, setGate] = useState<Gate>('loading')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('')
  const [section, setSection] = useState<Section>('홈')
  const [home, setHome] = useState<HomeData | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [evalFocus, setEvalFocus] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detailTab, setDetailTab] = useState<(typeof meetingTabs)[number] | null>(null)
  const [focusAgenda, setFocusAgenda] = useState<string | null>(null)
  const [execPerspective, setExecPerspective] = useState<string | null>(null)
  const [createMeeting, setCreateMeeting] = useState(false)
  const [openBox, setOpenBox] = useState(false)

  useEffect(() => {
    let cancelled = false

    fetch('/api/me')
      .then(async (res) => {
        if (!res.ok) return null
        return (await res.json()) as {
          email: string
          name: string
          role: string
          status: string
        }
      })
      .then((member) => {
        if (cancelled) return
        if (!member || (member.status !== 'active' && member.status !== 'pending')) {
          setGate('denied')
          return
        }
        if (member.status === 'pending') {
          setGate('pending')
          return
        }
        setName(member.name)
        setEmail(member.email)
        setRole(member.role)
        setGate('ready')
      })
      .catch(() => {
        if (!cancelled) setGate('denied')
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (gate !== 'ready' || section !== '홈') return
    let cancelled = false
    fetch('/api/home', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as HomeData) : null))
      .then((data) => {
        if (!cancelled && data) setHome(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [gate, section])

  if (gate === 'loading') return <main />

  if (gate === 'denied') {
    return (
      <main className="denied">
        <p>초대 링크로 먼저 가입해야 이용할 수 있습니다. 초대 링크는 대표에게 요청해 주세요.</p>
      </main>
    )
  }

  if (gate === 'pending') {
    return (
      <main className="denied">
        <p>가입 신청이 접수되었습니다. 대표가 승인하면 이 주소로 다시 들어오실 수 있습니다.</p>
      </main>
    )
  }

  return (
    <div className="app">
      <nav className="nav">
        <div className="nav-list">
          {sections.map((item) => (
            <button
              key={item}
              type="button"
              aria-current={section === item ? 'page' : undefined}
              onClick={() => setSection(item)}
            >
              {sectionIcon[item]}
              <span>{item}</span>
            </button>
          ))}
          {role === 'chair' ? (
            <div className="nav-extra">
              <button
                type="button"
                aria-current={section === '위원' ? 'page' : undefined}
                onClick={() => setSection('위원')}
              >
                <MemberIcon />
                <span>위원 관리</span>
              </button>
              <button
                type="button"
                aria-current={section === '전략' ? 'page' : undefined}
                onClick={() => setSection('전략')}
              >
                <LockIcon />
                <span>전략</span>
              </button>
            </div>
          ) : null}
        </div>
      </nav>
      <div className="shell">
        <main className="content">
        {section === '홈' ? (
          <CommandHome
            name={name}
            email={email}
            chair={role === 'chair'}
            home={home}
            now={now}
            theme={theme}
            onTheme={onTheme}
            onSection={setSection}
            onCreate={() => {
              setCreateMeeting(true)
              setSection('회의')
            }}
            onOpen={(id, tab) => {
              setDetailTab(tab)
              setDetailId(id)
              setSection('회의')
            }}
            onEval={(id) => {
              setEvalFocus(id)
              setSection('회의')
            }}
            onBox={() => {
              setOpenBox(true)
              setSection('회의')
            }}
          />
        ) : section === '화상' ? (
          <VideoRoom chair={role === 'chair'} />
        ) : section === '회의' || section === '일정' ? (
          <Meetings
            key={section}
            surface={section === '일정' ? 'calendar' : 'meetings'}
            role={role}
            theme={theme}
            onTheme={onTheme}
            focusId={section === '회의' ? evalFocus : null}
            onFocusOpened={() => setEvalFocus(null)}
            detailId={section === '회의' ? detailId : null}
            detailTab={section === '회의' ? detailTab : null}
            focusAgenda={section === '회의' ? focusAgenda : null}
            onFocusUsed={() => setFocusAgenda(null)}
            onDetailOpened={() => {
              setDetailId(null)
              setDetailTab(null)
            }}
            openCreate={section === '회의' ? createMeeting : false}
            onCreateOpened={() => setCreateMeeting(false)}
            openBox={section === '회의' ? openBox : false}
            onBoxOpened={() => setOpenBox(false)}
            onExecution={() => setSection('실행')}
            onDecisions={(key) => {
              setExecPerspective(key)
              setSection('실행')
            }}
          />
        ) : section === '전략' && role === 'chair' ? (
          <StrategyLock
            theme={theme}
            onTheme={onTheme}
            onDecisions={(key) => {
              setExecPerspective(key)
              setSection('실행')
            }}
            onOpenMeeting={(id) => {
              setFocusAgenda(null)
              setDetailTab('안건')
              setDetailId(id)
              setSection('회의')
            }}
          />
        ) : (
          <>
            <div className="screen-head">
              {section === '실행' || section === '참여' ? (
                <div>
                  <h1>{section}</h1>
                  <p className="screen-lead">{sectionLead[section]}</p>
                </div>
              ) : (
                <h1>{section === '위원' ? '위원 관리' : section}</h1>
              )}
              <ThemeSwitch theme={theme} onTheme={onTheme} />
            </div>
            {section === '위원' ? (
              <ChairAdmin />
            ) : section === '참여' ? (
              <>
                <PreCommentsPage />
                <StrategyIdeas />
              </>
            ) : section === '실행' ? (
              <ExecutionBoard
                chair={role === 'chair'}
                focusPerspective={execPerspective}
                onFocusUsed={() => setExecPerspective(null)}
                onOpen={(meetingId, agendaId) => {
                  setFocusAgenda(agendaId)
                  setDetailTab('안건')
                  setDetailId(meetingId)
                  setSection('회의')
                }}
              />
            ) : (
              <p className="pending">준비 중</p>
            )}
          </>
        )}
        </main>
      </div>
    </div>
  )
}

const preKindLabel: Record<string, string> = {
  opinion: '의견',
  question: '질문',
  data_request: '자료 요청',
}

const preStatusLabel: Record<string, string> = {
  open: '미답변',
  answered: '답변함',
  reflected: '반영함',
}

type PreComment = {
  id: string
  agenda_id: string
  author_name: string | null
  kind: string
  content: string
  status: string
  answer: string | null
  answered_name: string | null
  mine: number
  can_answer: number
}

function PreComments({
  meetingId,
  agendas,
  writable,
}: {
  meetingId: string
  agendas: { id: string; title: string }[]
  writable: boolean
}) {
  const [rows, setRows] = useState<PreComment[]>([])
  const [drafts, setDrafts] = useState<Record<string, { kind: string; content: string }>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [editKind, setEditKind] = useState('opinion')
  const [editContent, setEditContent] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  async function load() {
    const res = await fetch(`/api/meetings/${meetingId}/pre-comments`, { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as { comments: PreComment[] }
    setRows(data.comments)
  }

  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/pre-comments`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { comments: PreComment[] }) : null))
      .then((data) => {
        if (!cancelled && data) setRows(data.comments)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [meetingId])

  function draftOf(agendaId: string) {
    return drafts[agendaId] ?? { kind: 'opinion', content: '' }
  }

  async function create(event: FormEvent<HTMLFormElement>, agendaId: string) {
    event.preventDefault()
    const draft = draftOf(agendaId)
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/agendas/${agendaId}/pre-comments`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      if (!res.ok) return
      setDrafts((current) => ({ ...current, [agendaId]: { kind: 'opinion', content: '' } }))
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/pre-comments/${id}`, {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: editKind, content: editContent }),
      })
      if (!res.ok) return
      setEditing(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/meetings/${meetingId}/pre-comments/${id}`, { method: 'DELETE', cache: 'no-store' })
    if (res.ok) await load()
  }

  async function reply(id: string, status: 'answered' | 'reflected') {
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/pre-comments/${id}`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: answers[id] ?? '', status }),
      })
      if (!res.ok) return
      setAnswers((current) => ({ ...current, [id]: '' }))
      await load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pre-list">
      {agendas.map((agenda) => {
        const comments = rows.filter((row) => row.agenda_id === agenda.id)
        return (
          <section key={agenda.id} className="pre-block">
            <h3>{agenda.title}</h3>
            {comments.length === 0 ? <p className="empty-note">아직 사전 의견이 없습니다</p> : null}
            {comments.map((item) =>
              editing === item.id ? (
                <form key={item.id} className="meeting-form" onSubmit={(event) => void save(event, item.id)}>
                  <label>
                    종류
                    <select value={editKind} onChange={(event) => setEditKind(event.target.value)}>
                      <option value="opinion">의견</option>
                      <option value="question">질문</option>
                      <option value="data_request">자료 요청</option>
                    </select>
                  </label>
                  <label>
                    내용
                    <textarea value={editContent} onChange={(event) => setEditContent(event.target.value)} required />
                  </label>
                  <div className="meeting-actions">
                    <button type="submit" className="action" disabled={busy}>
                      저장
                    </button>
                    <button type="button" className="action secondary" onClick={() => setEditing(null)}>
                      취소
                    </button>
                  </div>
                </form>
              ) : (
                <article key={item.id} className="pre-item">
                  <p className="pre-meta">
                    {item.author_name ?? '—'} · {preKindLabel[item.kind] ?? item.kind} · {preStatusLabel[item.status] ?? item.status}
                  </p>
                  <p>{item.content}</p>
                  {item.answer ? (
                    <p>
                      답변 {item.answered_name ? `${item.answered_name} · ` : ''}
                      {item.answer}
                    </p>
                  ) : null}
                  {writable && item.mine === 1 ? (
                    <div className="meeting-actions">
                      <button
                        type="button"
                        className="action secondary"
                        onClick={() => {
                          setEditing(item.id)
                          setEditKind(item.kind)
                          setEditContent(item.content)
                        }}
                      >
                        수정
                      </button>
                      <button type="button" className="action secondary" onClick={() => void remove(item.id)}>
                        삭제
                      </button>
                    </div>
                  ) : null}
                  {writable && item.can_answer === 1 ? (
                    <div className="pre-reply">
                      <label>
                        답변
                        <textarea
                          value={answers[item.id] ?? ''}
                          onChange={(event) => setAnswers((current) => ({ ...current, [item.id]: event.target.value }))}
                        />
                      </label>
                      <div className="meeting-actions">
                        <button type="button" className="action secondary" disabled={busy} onClick={() => void reply(item.id, 'answered')}>
                          답변함
                        </button>
                        <button type="button" className="action secondary" disabled={busy} onClick={() => void reply(item.id, 'reflected')}>
                          반영함
                        </button>
                      </div>
                    </div>
                  ) : null}
                </article>
              ),
            )}
            {writable ? (
              <form className="meeting-form" onSubmit={(event) => void create(event, agenda.id)}>
                <label>
                  종류
                  <select
                    value={draftOf(agenda.id).kind}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [agenda.id]: { ...draftOf(agenda.id), kind: event.target.value },
                      }))
                    }
                  >
                    <option value="opinion">의견</option>
                    <option value="question">질문</option>
                    <option value="data_request">자료 요청</option>
                  </select>
                </label>
                <label>
                  내용
                  <textarea
                    value={draftOf(agenda.id).content}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [agenda.id]: { ...draftOf(agenda.id), content: event.target.value },
                      }))
                    }
                    required
                  />
                </label>
                <div className="meeting-actions">
                  <button type="submit" className="action" disabled={busy}>
                    등록
                  </button>
                </div>
              </form>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}

function PreCommentsPage() {
  const [meeting, setMeeting] = useState<MeetingItem | null>(null)
  const [agendas, setAgendas] = useState<{ id: string; title: string }[]>([])
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/meetings', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as MeetingList) : null))
      .then(async (data) => {
        if (cancelled) return
        const next = data?.upcoming.find((item) => item.status === 'scheduled') ?? null
        setMeeting(next)
        if (!next) {
          setAgendas([])
          setReady(true)
          return
        }
        const res = await fetch(`/api/meetings/${next.id}/agendas`, { cache: 'no-store' })
        const rows = res.ok ? ((await res.json()) as AgendaItem[]) : []
        if (!cancelled) {
          setAgendas(rows.map((item) => ({ id: item.id, title: item.title })))
          setReady(true)
        }
      })
      .catch(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (!ready) return null
  return (
    <section className="pre-page">
      <h2>다음 회의 사전 의견</h2>
      {!meeting ? (
        <p className="pending">예정된 회의가 없습니다</p>
      ) : (
        <>
          <p className="meta">
            제{meeting.round}차 {meeting.title}
          </p>
          {agendas.length === 0 ? (
            <p className="empty-note">안건이 없습니다</p>
          ) : (
            <PreComments meetingId={meeting.id} agendas={agendas} writable={meeting.status === 'scheduled'} />
          )}
        </>
      )}
    </section>
  )
}

const ideaStatusLabel: Record<string, string> = {
  new: '새 제안',
  reviewing: '검토 중',
  adopted: '채택',
  archived: '보관',
}

type MemberIdea = {
  id: string
  perspective: string
  title: string
  content: string
  author_name: string | null
  likes: number
  status: string
  chair_note: string | null
  mine: number
  liked: number
}

function perspectiveTone(key: string) {
  return perspectives.find((item) => item.key === key)?.tone ?? ''
}

function perspectiveName(key: string) {
  return perspectives.find((item) => item.key === key)?.name ?? key
}

function StrategyIdeas() {
  const [rows, setRows] = useState<MemberIdea[]>([])
  const [open, setOpen] = useState(false)
  const [perspective, setPerspective] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [filterPerspective, setFilterPerspective] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editPerspective, setEditPerspective] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editContent, setEditContent] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    const res = await fetch('/api/ideas', { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as { ideas: MemberIdea[] }
    setRows(data.ideas)
  }

  useEffect(() => {
    let cancelled = false
    fetch('/api/ideas', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { ideas: MemberIdea[] }) : null))
      .then((data) => {
        if (!cancelled && data) setRows(data.ideas)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!perspective) return
    setBusy(true)
    try {
      const res = await fetch('/api/ideas', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ perspective, title, content }),
      })
      if (!res.ok) return
      setTitle('')
      setContent('')
      setPerspective('')
      setOpen(false)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault()
    if (!editPerspective) return
    setBusy(true)
    try {
      const res = await fetch(`/api/ideas/${id}`, {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ perspective: editPerspective, title: editTitle, content: editContent }),
      })
      if (!res.ok) return
      setEditing(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/ideas/${id}`, { method: 'DELETE', cache: 'no-store' })
    if (res.ok) await load()
  }

  async function like(id: string) {
    const res = await fetch(`/api/ideas/${id}/like`, { method: 'POST', cache: 'no-store' })
    if (res.ok) await load()
  }

  const visible = rows.filter(
    (item) => (scope === 'all' || item.mine === 1) && (!filterPerspective || item.perspective === filterPerspective),
  )

  return (
    <section className="idea-page">
      <h2>전략 제안</h2>
      <div className="idea-filters">
        <button type="button" className="action" onClick={() => setOpen((value) => !value)}>
          + 전략 제안
        </button>
        <button
          type="button"
          className={scope === 'all' ? 'action' : 'action secondary'}
          onClick={() => setScope('all')}
        >
          전체
        </button>
        <button
          type="button"
          className={scope === 'mine' ? 'action' : 'action secondary'}
          onClick={() => setScope('mine')}
        >
          내 제안
        </button>
      </div>
      <PerspectiveChips value={filterPerspective} onChange={setFilterPerspective} />
      {open ? (
        <form className="meeting-form" onSubmit={(event) => void create(event)}>
          <PerspectiveChips value={perspective} onChange={setPerspective} />
          <label>
            제목
            <input value={title} onChange={(event) => setTitle(event.target.value)} required />
          </label>
          <label>
            내용
            <textarea value={content} onChange={(event) => setContent(event.target.value)} required />
          </label>
          <button type="submit" className="action" disabled={busy || !perspective}>
            저장
          </button>
        </form>
      ) : null}
      <div className="idea-list">
        {visible.length === 0 ? <p className="empty-note">아직 전략 제안이 없습니다</p> : null}
        {visible.map((item) =>
          editing === item.id ? (
            <form key={item.id} className="meeting-form idea-card" onSubmit={(event) => void save(event, item.id)}>
              <PerspectiveChips value={editPerspective} onChange={setEditPerspective} />
              <label>
                제목
                <input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} required />
              </label>
              <label>
                내용
                <textarea value={editContent} onChange={(event) => setEditContent(event.target.value)} required />
              </label>
              <div className="meeting-actions">
                <button type="submit" className="action" disabled={busy || !editPerspective}>
                  저장
                </button>
                <button type="button" className="action secondary" onClick={() => setEditing(null)}>
                  취소
                </button>
              </div>
            </form>
          ) : (
            <article key={item.id} className="idea-card">
              <p className="idea-meta">
                <span className={`perspective-chip is-on ${perspectiveTone(item.perspective)}`}>
                  {perspectiveName(item.perspective)}
                </span>
                <span>{item.author_name ?? '—'}</span>
                <span>공감 {formatGrouped(item.likes)}</span>
                <span>{ideaStatusLabel[item.status] ?? item.status}</span>
              </p>
              <h3>{item.title}</h3>
              <p>{item.content}</p>
              {item.chair_note ? <p className="idea-note">대표 답변 {item.chair_note}</p> : null}
              <div className="meeting-actions">
                {item.mine === 1 ? null : (
                  <button type="button" className="action secondary" onClick={() => void like(item.id)}>
                    {item.liked === 1 ? '공감 취소' : '공감'}
                  </button>
                )}
                {item.mine === 1 && item.status === 'new' ? (
                  <>
                    <button
                      type="button"
                      className="action secondary"
                      onClick={() => {
                        setEditing(item.id)
                        setEditPerspective(item.perspective)
                        setEditTitle(item.title)
                        setEditContent(item.content)
                      }}
                    >
                      수정
                    </button>
                    <button type="button" className="action secondary" onClick={() => void remove(item.id)}>
                      삭제
                    </button>
                  </>
                ) : null}
              </div>
            </article>
          ),
        )}
      </div>
    </section>
  )
}

function MemberFace({ email, name, tick }: { email: string; name: string; tick: number }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [email, tick])
  if (failed) {
    return (
      <span className="member-photo" aria-hidden="true">
        {name.trim().slice(0, 1) || email.slice(0, 1)}
      </span>
    )
  }
  return (
    <img
      className="member-photo"
      alt=""
      src={`/api/members/photo?email=${encodeURIComponent(email)}&v=${tick}`}
      onError={() => setFailed(true)}
    />
  )
}

function fitPhoto(file: File) {
  return new Promise<Blob>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      const scale = Math.min(1, 400 / image.width, 400 / image.height)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('canvas'))
        return
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url)
        if (blob) resolve(blob)
        else reject(new Error('blob'))
      }, 'image/jpeg', 0.85)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image'))
    }
    image.src = url
  })
}

function ChairAdmin() {
  const [link, setLink] = useState('')
  const [pending, setPending] = useState<PendingPerson[]>([])
  const [members, setMembers] = useState<ListedMember[]>([])
  const [busy, setBusy] = useState(false)
  const [photoTick, setPhotoTick] = useState(0)

  async function load() {
    const [pendingRes, memberRes] = await Promise.all([
      fetch('/api/members/pending', { cache: 'no-store' }),
      fetch('/api/members', { cache: 'no-store' }),
    ])
    if (pendingRes.ok) setPending((await pendingRes.json()) as PendingPerson[])
    if (memberRes.ok) setMembers((await memberRes.json()) as ListedMember[])
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch('/api/members/pending', { cache: 'no-store' }),
      fetch('/api/members', { cache: 'no-store' }),
    ]).then(async ([pendingRes, memberRes]) => {
      if (cancelled) return
      if (pendingRes.ok) setPending((await pendingRes.json()) as PendingPerson[])
      if (memberRes.ok) setMembers((await memberRes.json()) as ListedMember[])
    })
    return () => {
      cancelled = true
    }
  }, [])

  async function createInvite() {
    setBusy(true)
    try {
      const res = await fetch('/api/invites', { method: 'POST', cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { code: string }
      setLink(`${window.location.origin}/join?code=${data.code}`)
    } finally {
      setBusy(false)
    }
  }

  async function copyLink() {
    if (!link) return
    await navigator.clipboard.writeText(link)
  }

  async function act(path: string, email: string) {
    const res = await fetch(path, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    if (res.ok) await load()
  }

  async function uploadPhoto(email: string, file: File) {
    try {
      const blob = await fitPhoto(file)
      const body = new FormData()
      body.set('email', email)
      body.set('file', new File([blob], 'photo.jpg', { type: 'image/jpeg' }))
      const res = await fetch('/api/members/photo', { method: 'POST', cache: 'no-store', body })
      if (res.ok) setPhotoTick((value) => value + 1)
    } catch {
      return
    }
  }

  async function removePhoto(email: string) {
    const res = await fetch('/api/members/photo', {
      method: 'DELETE',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    if (res.ok) setPhotoTick((value) => value + 1)
  }

  return (
    <div className="admin">
      <section>
        <h2>초대 링크 만들기</h2>
        <button type="button" className="action" disabled={busy} onClick={() => void createInvite()}>
          초대 링크 만들기
        </button>
        {link ? (
          <div className="link-line">
            <input readOnly value={link} />
            <button type="button" className="action" onClick={() => void copyLink()}>
              링크 복사
            </button>
          </div>
        ) : null}
      </section>
      <section>
        <h2>승인 대기 목록</h2>
        <div className="people">
          {pending.map((person) => (
            <article className="person" key={person.email}>
              <div>
                <p>{person.name}</p>
                <p className="meta">{person.phone}</p>
                <p className="meta">{person.email}</p>
              </div>
              <div className="actions">
                <button type="button" className="action" onClick={() => void act('/api/members/approve', person.email)}>
                  승인
                </button>
                <button type="button" className="action secondary" onClick={() => void act('/api/members/reject', person.email)}>
                  거절
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
      <section>
        <h2>위원 목록</h2>
        <div className="people">
          {members.map((person) => (
            <article className="person" key={person.email}>
              <div className="member-line">
                <MemberFace email={person.email} name={person.name} tick={photoTick} />
                <div>
                  <p>{person.name}</p>
                  <p className="meta">{person.email}</p>
                </div>
              </div>
              <div className="actions">
                <label className="action secondary member-photo-upload">
                  사진 올리기
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void uploadPhoto(person.email, file)
                    }}
                  />
                </label>
                <button type="button" className="action secondary" onClick={() => void removePhoto(person.email)}>
                  삭제
                </button>
                {person.role !== 'chair' ? (
                  person.status === 'blocked' ? (
                    <button type="button" className="action" onClick={() => void act('/api/members/unblock', person.email)}>
                      차단 해제
                    </button>
                  ) : (
                    <button type="button" className="action secondary" onClick={() => void act('/api/members/block', person.email)}>
                      차단
                    </button>
                  )
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}

const weekdays = ['일', '월', '화', '수', '목', '금', '토']
const eventCategories = [
  { key: 'association', name: '협회 행사', tone: 'tone-association' },
  { key: 'education', name: '교육·심사', tone: 'tone-education' },
  { key: 'other', name: '기타', tone: 'tone-other' },
]

type DueAction = { due_date: string | null }

type ScheduleEvent = {
  id: string
  title: string
  category: string
  start_date: string
  end_date: string | null
  location: string | null
  memo: string | null
  repeat_yearly: number
  perspective: string | null
  progress: number | null
  shared?: number
  hidden?: number
  key_plan?: number
  plan_status?: string
}

function monthCells(year: number, month: number) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: Array<string | null> = []
  for (let index = 0; index < first; index += 1) cells.push(null)
  for (let day = 1; day <= count; day += 1) cells.push(`${year}-${pad2(month)}-${pad2(day)}`)
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

function shiftMonth(year: number, month: number, delta: number) {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

function meetingDay(startsAt: string) {
  return /^\d{4}-\d{2}-\d{2}/.test(startsAt) ? startsAt.slice(0, 10) : ''
}

function eventOn(item: ScheduleEvent, day: string) {
  const end = item.end_date || item.start_date
  if (item.repeat_yearly !== 1) return day >= item.start_date && day <= end
  const monthDay = day.slice(5)
  const start = item.start_date.slice(5)
  const finish = end.slice(5)
  if (start <= finish) return monthDay >= start && monthDay <= finish
  return monthDay >= start || monthDay <= finish
}

function addDays(day: string, count: number) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date + count)).toISOString().slice(0, 10)
}

function nextEventDay(item: ScheduleEvent, today: string) {
  const end = item.end_date || item.start_date
  if (item.repeat_yearly !== 1) {
    if (end < today) return null
    return item.start_date > today ? item.start_date : today
  }
  for (let index = 0; index < 370; index += 1) {
    const day = addDays(today, index)
    if (eventOn(item, day)) return day
  }
  return null
}

function eventTone(category: string) {
  return eventCategories.find((item) => item.key === category)?.tone ?? 'tone-other'
}

function EventDrawer({
  item,
  day,
  presetPerspective = '',
  locked,
  chair,
  onClose,
  onDone,
}: {
  item: ScheduleEvent | null
  day: string
  presetPerspective?: string
  locked: boolean
  chair: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [category, setCategory] = useState(item?.category ?? 'association')
  const [start, setStart] = useState(item?.start_date ?? day)
  const [end, setEnd] = useState(item?.end_date ?? '')
  const [location, setLocation] = useState(item?.location ?? '')
  const [memo, setMemo] = useState(item?.memo ?? '')
  const [repeat, setRepeat] = useState(item?.repeat_yearly === 1)
  const [perspective, setPerspective] = useState(item?.perspective ?? presetPerspective)
  const [progress, setProgress] = useState(item?.progress == null ? '0' : String(item.progress))
  const [hidden, setHidden] = useState(item?.hidden === 1)
  const [keyPlan, setKeyPlan] = useState(item?.key_plan === 1)
  const [planStatus, setPlanStatus] = useState(item?.plan_status === 'proposed' ? 'proposed' : 'confirmed')
  const [busy, setBusy] = useState(false)
  const editing = item?.id ?? null

  async function saveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked) return
    setBusy(true)
    try {
      const body = {
        title,
        category,
        start_date: start,
        end_date: end || null,
        location,
        memo,
        repeat_yearly: repeat ? 1 : 0,
        perspective: perspective || null,
        progress: Number(progress),
        hidden: hidden ? 1 : 0,
        key_plan: keyPlan ? 1 : 0,
        plan_status: planStatus,
      }
      const res = await fetch(editing ? `/api/events/${editing}` : '/api/events', {
        method: editing ? 'PUT' : 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) return
      onDone()
    } finally {
      setBusy(false)
    }
  }

  async function removeEvent() {
    if (!editing) return
    const res = await fetch(`/api/events/${editing}`, { method: 'DELETE', cache: 'no-store' })
    if (!res.ok) return
    onDone()
  }

  return (
    <div className="cal-drawer" role="dialog" aria-label={editing ? '일정 수정' : '일정 추가'}>
      <form className="meeting-form" onSubmit={(event) => void saveEvent(event)}>
        <label>
          제목
          <input value={title} onChange={(event) => setTitle(event.target.value)} required disabled={locked} />
        </label>
        <label>
          분류
          <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={locked}>
            {eventCategories.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          시작일
          <input type="date" value={start} onChange={(event) => setStart(event.target.value)} required disabled={locked} />
        </label>
        <label>
          종료일
          <input type="date" value={end} min={start} onChange={(event) => setEnd(event.target.value)} disabled={locked} />
        </label>
        <label>
          장소
          <input value={location} onChange={(event) => setLocation(event.target.value)} disabled={locked} />
        </label>
        <label>
          메모
          <textarea value={memo} onChange={(event) => setMemo(event.target.value)} disabled={locked} />
        </label>
        <label className="cal-check">
          <input type="checkbox" checked={repeat} onChange={(event) => setRepeat(event.target.checked)} disabled={locked} />
          매년 반복
        </label>
        {locked ? null : (
          <>
            <label className="cal-check">
              <input type="checkbox" checked={hidden} onChange={(event) => setHidden(event.target.checked)} />
              위원에게 숨김
            </label>
            <label className="cal-check">
              <input type="checkbox" checked={keyPlan} onChange={(event) => setKeyPlan(event.target.checked)} />
              연간 주요활동계획에 표시
            </label>
            <label>
              상태
              <select value={planStatus} onChange={(event) => setPlanStatus(event.target.value === 'proposed' ? 'proposed' : 'confirmed')}>
                <option value="confirmed">확정</option>
                <option value="proposed">제안</option>
              </select>
            </label>
          </>
        )}
        {locked ? <PerspectiveMark value={perspective} /> : <PerspectiveChips value={perspective} onChange={setPerspective} />}
        <label className="cal-progress">
          진행률
          <span className="cal-progress-row">
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Number(progress) || 0}
              onChange={(event) => setProgress(event.target.value)}
              disabled={locked}
            />
            <b className="num">{formatGrouped(Number(progress) || 0)}%</b>
          </span>
        </label>
        <div className="meeting-actions">
          {locked ? null : (
            <button type="submit" className="action" disabled={busy}>
              저장
            </button>
          )}
          {editing && chair && !locked ? (
            <button type="button" className="action secondary" onClick={() => void removeEvent()}>
              삭제
            </button>
          ) : null}
          <button type="button" className="action secondary" onClick={onClose}>
            {locked ? '닫기' : '취소'}
          </button>
        </div>
      </form>
    </div>
  )
}

function CalendarBoard({
  mode,
  chair,
  wantCreate,
  meetings,
  onMode,
  onOpenMeeting,
  onExecution,
}: {
  mode: 'month' | 'year'
  chair: boolean
  wantCreate: number
  meetings: MeetingItem[]
  onMode: (mode: 'month' | 'year') => void
  onOpenMeeting: (id: string) => void
  onExecution: () => void
}) {
  const today = seoulDay()
  const [cursor, setCursor] = useState(() => {
    const [year, month] = seoulDay().split('-').map(Number)
    return { year, month }
  })
  const [events, setEvents] = useState<ScheduleEvent[]>([])
  const [actions, setActions] = useState<DueAction[]>([])
  const [version, setVersion] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [draftKey, setDraftKey] = useState(0)
  const [draft, setDraft] = useState<{ item: ScheduleEvent | null; day: string; locked: boolean } | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch('/api/events', { cache: 'no-store' }).then(async (res) => (res.ok ? ((await res.json()) as { events: ScheduleEvent[] }) : null)),
      fetch('/api/execution', { cache: 'no-store' }).then(async (res) =>
        res.ok ? ((await res.json()) as { actions: DueAction[] }) : null,
      ),
    ])
      .then(([eventBody, execBody]) => {
        if (cancelled) return
        setEvents(eventBody?.events ?? [])
        setActions(execBody?.actions ?? [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [version])

  function beginEvent(item: ScheduleEvent | null, day: string, locked: boolean) {
    setDraftKey((value) => value + 1)
    setDraft({ item, day, locked })
  }

  const selectedRef = useRef<string | null>(null)
  selectedRef.current = selected
  const seenCreate = useRef(0)

  useEffect(() => {
    if (wantCreate === 0 || wantCreate === seenCreate.current) return
    seenCreate.current = wantCreate
    const phone = window.matchMedia('(max-width: 768px)').matches
    beginEvent(null, phone && selectedRef.current ? selectedRef.current : seoulDay(), false)
  }, [wantCreate])

  function pickDay(day: string) {
    if (window.matchMedia('(max-width: 768px)').matches) {
      setSelected(day)
      return
    }
    if (chair) beginEvent(null, day, false)
  }

  const dues = new Map<string, number>()
  for (const action of actions) {
    if (!action.due_date || !/^\d{4}-\d{2}-\d{2}/.test(action.due_date)) continue
    const day = action.due_date.slice(0, 10)
    dues.set(day, (dues.get(day) ?? 0) + 1)
  }

  function marksFor(day: string) {
    const marks: { key: string; label: string; tone: string; hidden: boolean; keyPlan: boolean; go: () => void }[] = []
    for (const meeting of meetings) {
      if (meetingDay(meeting.starts_at) !== day) continue
      marks.push({
        key: meeting.id,
        label: meeting.title,
        tone: 'tone-meeting',
        hidden: false,
        keyPlan: false,
        go: () => onOpenMeeting(meeting.id),
      })
    }
    const due = dues.get(day) ?? 0
    if (due > 0) {
      marks.push({
        key: `due-${day}`,
        label: `과제 기한 ${formatGrouped(due)}건`,
        tone: 'tone-due',
        hidden: false,
        keyPlan: false,
        go: onExecution,
      })
    }
    for (const item of events) {
      if (!eventOn(item, day)) continue
      marks.push({
        key: item.id,
        label: item.title,
        tone: eventTone(item.category),
        hidden: item.hidden === 1,
        keyPlan: chair && item.key_plan === 1,
        go: () => beginEvent(item, day, !chair),
      })
    }
    return marks
  }

  const upcoming = [
    ...meetings
      .filter((meeting) => meeting.status !== 'ended' && meetingDay(meeting.starts_at) >= today)
      .map((meeting) => ({
        key: meeting.id,
        day: meetingDay(meeting.starts_at),
        label: meeting.title,
        tone: 'tone-meeting',
        hidden: false,
        keyPlan: false,
        go: () => onOpenMeeting(meeting.id),
      })),
    ...events.flatMap((item) => {
      const day = nextEventDay(item, today)
      if (!day) return []
      return [{ key: item.id, day, label: item.title, tone: eventTone(item.category), hidden: item.hidden === 1, keyPlan: chair && item.key_plan === 1, go: () => beginEvent(item, day, !chair) }]
    }),
    ...[...dues.entries()]
      .filter(([day]) => day >= today)
      .map(([day, count]) => ({
        key: `due-${day}`,
        day,
        label: `과제 기한 ${formatGrouped(count)}건`,
        tone: 'tone-due',
        hidden: false,
        keyPlan: false,
        go: onExecution,
      })),
  ]
    .sort((a, b) => a.day.localeCompare(b.day) || a.label.localeCompare(b.label, 'ko'))
    .slice(0, 5)

  function weekBars(days: Array<string | null>) {
    const defs: Array<{ key: string; label: string; tone: string; hidden: boolean; keyPlan: boolean; go: () => void; hit: (day: string) => boolean }> = []
    for (const meeting of meetings) {
      const day = meetingDay(meeting.starts_at)
      if (!days.includes(day)) continue
      defs.push({
        key: `meeting-${meeting.id}`,
        label: meeting.title,
        tone: 'tone-meeting',
        hidden: false,
        keyPlan: false,
        go: () => onOpenMeeting(meeting.id),
        hit: (value) => value === day,
      })
    }
    for (const day of days) {
      if (!day) continue
      const due = dues.get(day) ?? 0
      if (due > 0) {
        defs.push({
          key: `due-${day}`,
          label: `과제 기한 ${formatGrouped(due)}건`,
          tone: 'tone-due',
          hidden: false,
          keyPlan: false,
          go: onExecution,
          hit: (value) => value === day,
        })
      }
    }
    for (const item of events) {
      if (!days.some((day) => day != null && eventOn(item, day))) continue
      defs.push({
        key: `event-${item.id}`,
        label: item.title,
        tone: eventTone(item.category),
        hidden: item.hidden === 1,
        keyPlan: chair && item.key_plan === 1,
        go: () => beginEvent(item, days.find((day) => day != null && eventOn(item, day)) ?? item.start_date, !chair),
        hit: (value) => eventOn(item, value),
      })
    }
    const bars = defs
      .map((def) => {
        let start = -1
        let end = -1
        days.forEach((day, index) => {
          if (day != null && def.hit(day)) {
            if (start < 0) start = index
            end = index
          }
        })
        return { key: def.key, label: def.label, tone: def.tone, hidden: def.hidden, keyPlan: def.keyPlan, go: def.go, start, end, lane: 0 }
      })
      .filter((bar) => bar.start >= 0)
    bars.sort((a, b) => a.start - b.start || b.end - a.end)
    const laneEnds: number[] = []
    for (const bar of bars) {
      let lane = laneEnds.findIndex((end) => end < bar.start)
      if (lane < 0) {
        lane = laneEnds.length
        laneEnds.push(bar.end)
      } else laneEnds[lane] = bar.end
      bar.lane = lane
    }
    return bars
  }

  const cells = monthCells(cursor.year, cursor.month)
  const weeks: Array<Array<string | null>> = []
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7))
  const selectedMarks = selected ? marksFor(selected) : []

  return (
    <div>
      {draft ? (
        <EventDrawer
          key={draftKey}
          item={draft.item}
          day={draft.day}
          locked={draft.locked}
          chair={chair}
          onClose={() => setDraft(null)}
          onDone={() => {
            setDraft(null)
            setVersion((value) => value + 1)
          }}
        />
      ) : null}
      {mode === 'year' ? (
        <>
          <div className="cal-nav">
            <button type="button" className="action secondary" aria-label="이전 해" onClick={() => setCursor((current) => ({ ...current, year: current.year - 1 }))}>
              이전
            </button>
            <h2>{cursor.year}년</h2>
            <button type="button" className="action secondary" aria-label="다음 해" onClick={() => setCursor((current) => ({ ...current, year: current.year + 1 }))}>
              다음
            </button>
          </div>
          <div className="year-grid">
            {Array.from({ length: 12 }, (_, index) => {
              const month = index + 1
              const days = monthCells(cursor.year, month).filter((day): day is string => day != null)
              const meetingCount = meetings.filter((item) => days.includes(meetingDay(item.starts_at))).length
              const eventCount = events.filter((item) => days.some((day) => eventOn(item, day))).length
              const dueCount = days.filter((day) => dues.has(day)).length
              return (
                <button
                  key={month}
                  type="button"
                  className="year-cell"
                  onClick={() => {
                    setCursor((current) => ({ year: current.year, month }))
                    onMode('month')
                  }}
                >
                  <span>{month}월</span>
                  <b className="num">{formatGrouped(meetingCount + eventCount + dueCount)}</b>
                  {meetingCount > 0 ? <span className="year-meet" aria-label="회의 있음" /> : null}
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div className="cal-layout">
          <div>
            <div className="cal-nav">
              <button
                type="button"
                className="action secondary"
                aria-label="이전 달"
                onClick={() => setCursor((current) => shiftMonth(current.year, current.month, -1))}
              >
                이전
              </button>
              <h2>
                {cursor.year}년 {cursor.month}월
              </h2>
              <button
                type="button"
                className="action secondary"
                aria-label="다음 달"
                onClick={() => setCursor((current) => shiftMonth(current.year, current.month, 1))}
              >
                다음
              </button>
            </div>
            <div className="cal-week">
              {weekdays.map((name, index) => (
                <span key={name} className={index === 0 ? 'is-late' : undefined}>
                  {name}
                </span>
              ))}
            </div>
            <div className="cal-weeks">
              {weeks.map((week, weekIndex) => {
                const bars = weekBars(week)
                const shown = bars.filter((bar) => bar.lane < 3)
                const lanes = Math.max(1, ...shown.map((bar) => bar.lane + 1))
                return (
                  <div key={weekIndex} className="cal-week-row" data-lanes={lanes}>
                    {week.map((day, index) => {
                      if (!day) return <div key={`empty-${weekIndex}-${index}`} className="cal-day is-out" />
                      const extra = bars.filter((bar) => bar.lane >= 3 && bar.start <= index && bar.end >= index).length
                      const sunday = new Date(`${day}T00:00:00Z`).getUTCDay() === 0
                      return (
                        <div key={day} className={day === today ? 'cal-day is-today' : 'cal-day'}>
                          <button type="button" className={sunday ? 'cal-num is-late' : 'cal-num'} onClick={() => pickDay(day)}>
                            {Number(day.slice(8))}
                          </button>
                          {extra > 0 ? <span className="cal-more">+{extra}</span> : null}
                        </div>
                      )
                    })}
                    <div className="cal-spans">
                      {shown.map((bar) => (
                        <button
                          key={bar.key}
                          type="button"
                          className={`cal-span ${bar.tone}`}
                          style={{ gridColumn: `${bar.start + 1} / ${bar.end + 2}`, gridRow: bar.lane + 1 }}
                          onClick={bar.go}
                        >
                          <span style={{ maxWidth: `${100 / (bar.end - bar.start + 1)}%` }}>
                            {bar.label}
                            {bar.hidden ? <em className="hidden-mark">숨김</em> : null}
                            {bar.keyPlan ? <em className="key-mark">주요</em> : null}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            {selected ? (
              <div className="cal-day-list">
                <p className="num">{selected}</p>
                {selectedMarks.length === 0 ? <p className="empty-note">아직 데이터가 없습니다</p> : null}
                {selectedMarks.map((mark) => (
                  <button key={mark.key} type="button" className={mark.tone} onClick={mark.go}>
                    {mark.label}
                    {mark.hidden ? <em className="hidden-mark">숨김</em> : null}
                    {mark.keyPlan ? <em className="key-mark">주요</em> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <aside className="cal-upcoming">
            <h2>다가오는 일정</h2>
            {upcoming.length === 0 ? <p className="empty-note">아직 데이터가 없습니다</p> : null}
            {upcoming.map((item) => (
              <button key={`${item.tone}-${item.key}`} type="button" className={item.tone} onClick={item.go}>
                <span className="num">{item.day}</span>
                {item.label}
                {item.hidden ? <em className="hidden-mark">숨김</em> : null}
                {item.keyPlan ? <em className="key-mark">주요</em> : null}
              </button>
            ))}
          </aside>
        </div>
      )}
    </div>
  )
}

type ProposalItem = {
  id: string
  title: string
  description: string | null
  kind: string
  minutes_est: number
  proposer_name: string | null
  status: string
  likes: number
  liked: number
  mine: number
}

function ProposalBox({ chair }: { chair: boolean }) {
  const [status, setStatus] = useState<'open' | 'adopted' | 'rejected'>('open')
  const [rows, setRows] = useState<ProposalItem[]>([])
  const [threshold, setThreshold] = useState(0)
  const [thresholdInput, setThresholdInput] = useState('1')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState('report')
  const [minutes, setMinutes] = useState('10')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function load(next = status) {
    const res = await fetch(`/api/proposals?status=${next}`, { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as { threshold: number; proposals: ProposalItem[] }
    setRows(data.proposals)
    setThreshold(data.threshold)
    setThresholdInput(String(data.threshold))
  }

  useEffect(() => {
    let cancelled = false
    fetch(`/api/proposals?status=${status}`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { threshold: number; proposals: ProposalItem[] }) : null))
      .then((data) => {
        if (!cancelled && data) {
          setRows(data.proposals)
          setThreshold(data.threshold)
          setThresholdInput(String(data.threshold))
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [status])

  function begin(item?: ProposalItem) {
    setAdding(!item)
    setEditing(item?.id ?? null)
    setTitle(item?.title ?? '')
    setDescription(item?.description ?? '')
    setKind(item?.kind ?? 'report')
    setMinutes(item ? String(item.minutes_est) : '10')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const body = JSON.stringify({
        title,
        description,
        kind,
        minutes_est: Number(minutes),
      })
      const res = editing
        ? await fetch(`/api/proposals/${editing}`, {
            method: 'PUT',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body,
          })
        : await fetch('/api/proposals', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body,
          })
      if (!res.ok) return
      setAdding(false)
      setEditing(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function toggle(item: ProposalItem) {
    const next = openId === item.id ? null : item.id
    setOpenId(next)
    if (!next) return
    await fetch(`/api/proposals/${item.id}/seen`, { method: 'POST', cache: 'no-store' })
  }

  async function like(item: ProposalItem) {
    const res = await fetch(`/api/proposals/${item.id}/like`, { method: 'POST', cache: 'no-store' })
    if (res.ok) await load()
  }

  async function remove(item: ProposalItem) {
    const res = await fetch(`/api/proposals/${item.id}`, { method: 'DELETE', cache: 'no-store' })
    if (!res.ok) return
    if (openId === item.id) setOpenId(null)
    if (editing === item.id) setEditing(null)
    await load()
  }

  async function adopt(item: ProposalItem) {
    setNotice('')
    const res = await fetch(`/api/proposals/${item.id}/adopt`, { method: 'POST', cache: 'no-store' })
    if (res.ok) {
      await load()
      return
    }
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    if (data?.error) setNotice(data.error)
  }

  async function reject(item: ProposalItem) {
    const res = await fetch(`/api/proposals/${item.id}/reject`, { method: 'POST', cache: 'no-store' })
    if (res.ok) await load()
  }

  async function saveThreshold(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/proposals/threshold', {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: Number(thresholdInput) }),
      })
      if (res.ok) await load()
    } finally {
      setBusy(false)
    }
  }

  const form = (
    <form className="meeting-form" onSubmit={(event) => void save(event)}>
      <label>
        제목
        <input value={title} onChange={(event) => setTitle(event.target.value)} required />
      </label>
      <label>
        설명
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <label>
        구분
        <select value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="report">보고</option>
          <option value="discussion">논의</option>
          <option value="decision">결정</option>
        </select>
      </label>
      <label>
        예상 시간
        <input
          type="number"
          min={0}
          step={1}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
          required
        />
      </label>
      <div className="proposal-actions">
        <button type="submit" className="action" disabled={busy}>
          저장
        </button>
        <button
          type="button"
          className="action secondary"
          onClick={() => {
            setAdding(false)
            setEditing(null)
          }}
        >
          취소
        </button>
      </div>
    </form>
  )

  return (
    <div className="proposal-box">
      <p className="screen-lead">{proposalHint}</p>
      <div className="tabs">
        <button type="button" aria-current={status === 'open' ? 'page' : undefined} onClick={() => setStatus('open')}>
          진행 중
        </button>
        <button
          type="button"
          aria-current={status === 'adopted' ? 'page' : undefined}
          onClick={() => setStatus('adopted')}
        >
          상정됨
        </button>
        <button
          type="button"
          aria-current={status === 'rejected' ? 'page' : undefined}
          onClick={() => setStatus('rejected')}
        >
          반려
        </button>
      </div>
      {chair ? (
        <form className="proposal-threshold" onSubmit={(event) => void saveThreshold(event)}>
          <label>
            상정 기준
            <input
              type="number"
              min={1}
              step={1}
              value={thresholdInput}
              onChange={(event) => setThresholdInput(event.target.value)}
              required
            />
          </label>
          <button type="submit" className="action secondary" disabled={busy}>
            변경
          </button>
        </form>
      ) : null}
      {notice ? <p>{notice}</p> : null}
      {status === 'open' && !adding && !editing ? (
        <div className="proposal-actions">
          <button type="button" className="action" onClick={() => begin()}>
            + 안건 제안
          </button>
        </div>
      ) : null}
      {adding ? form : null}
      {rows.length === 0 ? <p className="pending">제안이 없습니다</p> : null}
      <div className="proposal-list">
        {rows.map((item) => (
          <article key={item.id} className="proposal-card">
            <button type="button" className="proposal-open" onClick={() => void toggle(item)}>
              <strong>{item.title}</strong>
            </button>
            <p className="proposal-meta">
              <span>{item.proposer_name || '—'}</span>
              <span>{kindLabel[item.kind]}</span>
              <span className="num">{formatGrouped(item.minutes_est)}분</span>
              <span className="num">
                공감 {formatGrouped(item.likes)}/{formatGrouped(threshold)}
              </span>
              {item.likes >= threshold ? <span className="proposal-ready">상정 가능</span> : null}
            </p>
            {openId === item.id ? <p className="proposal-body">{item.description || ''}</p> : null}
            {editing === item.id ? form : null}
            <div className="proposal-actions">
              {item.status === 'open' && item.mine !== 1 ? (
                <button type="button" className="action secondary" onClick={() => void like(item)}>
                  {item.liked === 1 ? '공감 취소' : '공감'}
                </button>
              ) : null}
              {item.status === 'open' && item.mine === 1 && editing !== item.id ? (
                <button type="button" className="action secondary" onClick={() => begin(item)}>
                  수정
                </button>
              ) : null}
              {item.status === 'open' && item.mine === 1 ? (
                <button type="button" className="action secondary" onClick={() => void remove(item)}>
                  삭제
                </button>
              ) : null}
              {chair && item.status === 'open' ? (
                <button type="button" className="action" onClick={() => void adopt(item)}>
                  다음 회의에 상정
                </button>
              ) : null}
              {chair && item.status === 'open' ? (
                <button type="button" className="action secondary" onClick={() => void reject(item)}>
                  반려
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}

function Meetings({
  surface,
  role,
  theme,
  onTheme,
  focusId,
  onFocusOpened,
  detailId,
  detailTab,
  focusAgenda,
  onFocusUsed,
  onDetailOpened,
  openCreate,
  onCreateOpened,
  openBox,
  onBoxOpened,
  onExecution,
  onDecisions,
}: {
  surface: 'meetings' | 'calendar'
  role: string
  theme: ThemeName
  onTheme: (theme: ThemeName) => void
  focusId: string | null
  onFocusOpened: () => void
  detailId: string | null
  detailTab: (typeof meetingTabs)[number] | null
  focusAgenda: string | null
  onFocusUsed: () => void
  onDetailOpened: () => void
  openCreate: boolean
  onCreateOpened: () => void
  openBox: boolean
  onBoxOpened: () => void
  onExecution: () => void
  onDecisions: (perspective: string) => void
}) {
  const [list, setList] = useState<MeetingList | null>(null)
  const [agendaCounts, setAgendaCounts] = useState<Record<string, number>>({})
  const [detail, setDetail] = useState<MeetingDetail | null>(null)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [round, setRound] = useState('1')
  const [startsAt, setStartsAt] = useState('')
  const [location, setLocation] = useState('')
  const [onlineUrl, setOnlineUrl] = useState('')
  const [description, setDescription] = useState('')
  const [face, setFace] = useState<'workspace' | 'overview' | 'eval'>('workspace')
  const [busy, setBusy] = useState(false)
  const createStarted = useRef(false)
  const chair = role === 'chair'
  const [tab, setTab] = useState<'month' | 'year' | 'list' | 'box'>(
    surface === 'calendar' ? 'month' : detailId || focusId || openCreate ? 'list' : openBox ? 'box' : 'list',
  )
  const [wantCreate, setWantCreate] = useState(0)
  const [plan, setPlan] = useState<'calendar' | 'roadmap' | 'keyplan'>('calendar')
  const [planYear, setPlanYear] = useState<number | null>(null)
  const [planLinks, setPlanLinks] = useState<TrackData | null>(null)

  useEffect(() => {
    if (surface !== 'calendar') return
    let cancelled = false
    fetch('/api/home', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { bsc_year?: number }) : null))
      .then((body) => {
        if (cancelled) return
        const value = Number(body?.bsc_year)
        setPlanYear(Number.isInteger(value) && value >= 2000 ? value : Number(seoulDay().slice(0, 4)))
      })
      .catch(() => {
        if (!cancelled) setPlanYear(Number(seoulDay().slice(0, 4)))
      })
    return () => {
      cancelled = true
    }
  }, [surface])

  useEffect(() => {
    if (surface !== 'calendar' || !chair || plan !== 'roadmap') return
    let cancelled = false
    fetch('/api/execution', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as TrackData) : null))
      .then((payload) => {
        if (!cancelled && payload) setPlanLinks(payload)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [surface, chair, plan])

  async function loadList() {
    const res = await fetch('/api/meetings', { cache: 'no-store' })
    if (res.ok) setList((await res.json()) as MeetingList)
  }

  async function loadDetail(id: string) {
    const res = await fetch(`/api/meetings/${id}`, { cache: 'no-store' })
    if (res.ok) setDetail((await res.json()) as MeetingDetail)
  }

  useEffect(() => {
    if (!focusId) return
    setFace('eval')
    void loadDetail(focusId)
    onFocusOpened()
  }, [focusId])

  useEffect(() => {
    if (!detailId) return
    const next = detailTab ?? '안건'
    setFace(next === '평가' ? 'eval' : next === '회의록' || next === '자료' ? 'overview' : 'workspace')
    void loadDetail(detailId)
    onDetailOpened()
  }, [detailId])

  useEffect(() => {
    if (!openCreate || !list || createStarted.current) return
    createStarted.current = true
    startCreate()
    onCreateOpened()
  }, [openCreate, list])

  useEffect(() => {
    let cancelled = false
    fetch('/api/meetings', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as MeetingList) : null))
      .then((data) => {
        if (!cancelled && data) setList(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!list) return
    let cancelled = false
    const ids = [...list.upcoming, ...list.past].map((meeting) => meeting.id)
    void Promise.all(
      ids.map(async (id) => {
        const res = await fetch(`/api/meetings/${id}/agendas`, { cache: 'no-store' })
        const rows = res.ok ? ((await res.json()) as unknown[]) : []
        return [id, Array.isArray(rows) ? rows.length : 0] as const
      }),
    ).then((pairs) => {
      if (!cancelled) setAgendaCounts(Object.fromEntries(pairs))
    })
    return () => {
      cancelled = true
    }
  }, [list])

  useEffect(() => {
    if (!openBox) return
    setTab('box')
    onBoxOpened()
  }, [openBox])

  function startCreate() {
    const rounds = [...(list?.upcoming ?? []), ...(list?.past ?? [])].map((meeting) => meeting.round)
    setDetail(null)
    setEditing(true)
    setTitle('')
    setRound(String(rounds.length ? Math.max(...rounds) + 1 : 1))
    setStartsAt('')
    setLocation('')
    setOnlineUrl('')
    setDescription('')
  }

  function startEdit(meeting: MeetingDetail) {
    setEditing(true)
    setTitle(meeting.title)
    setRound(String(meeting.round))
    setStartsAt(meeting.starts_at)
    setLocation(meeting.location ?? '')
    setOnlineUrl(meeting.online_url ?? '')
    setDescription(meeting.description ?? '')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const body = JSON.stringify({
        title,
        round: Number(round),
        starts_at: startsAt,
        location,
        online_url: onlineUrl,
        description,
      })
      const res = detail
        ? await fetch(`/api/meetings/${detail.id}`, {
            method: 'PUT',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body,
          })
        : await fetch('/api/meetings', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body,
          })
      if (!res.ok) return
      setEditing(false)
      await loadList()
      if (detail) await loadDetail(detail.id)
      else {
        const created = (await res.json()) as MeetingItem
        await loadDetail(created.id)
      }
    } finally {
      setBusy(false)
    }
  }

  async function removeMeeting() {
    if (!detail) return
    if (!window.confirm('안건·자료·녹음·회의록·결정·실행과제·투표·평가가 모두 삭제되며 되돌릴 수 없습니다')) return
    const res = await fetch(`/api/meetings/${detail.id}`, { method: 'DELETE', cache: 'no-store' })
    if (!res.ok) return
    setDetail(null)
    setEditing(false)
    await loadList()
  }

  async function changeStatus(status: string) {
    if (!detail) return
    const res = await fetch(`/api/meetings/${detail.id}/status`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    if (!res.ok) return
    await loadDetail(detail.id)
    await loadList()
  }

  async function respond(response: 'yes' | 'no') {
    if (!detail) return
    const res = await fetch(`/api/meetings/${detail.id}/attendance`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response }),
    })
    if (res.ok) await loadDetail(detail.id)
  }

  if (editing) {
    return (
      <form className="meeting-form" onSubmit={(event) => void save(event)}>
        <div className="screen-head">
          <h2>{detail ? '회의 수정' : '회의 만들기'}</h2>
          <ThemeSwitch theme={theme} onTheme={onTheme} />
        </div>
        <label>
          차수
          <input
            type="number"
            min={1}
            step={1}
            value={round}
            onChange={(event) => setRound(event.target.value)}
            required
          />
        </label>
        <label>
          주제
          <input value={title} onChange={(event) => setTitle(event.target.value)} required />
        </label>
        <label>
          일시
          <input
            type="datetime-local"
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
            required
          />
        </label>
        <label>
          장소
          <input value={location} onChange={(event) => setLocation(event.target.value)} />
        </label>
        <label>
          온라인 링크
          <input value={onlineUrl} onChange={(event) => setOnlineUrl(event.target.value)} />
        </label>
        <label>
          설명
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <div className="meeting-actions">
          <button type="submit" className="action" disabled={busy}>
            저장
          </button>
          <button
            type="button"
            className="action secondary"
            onClick={() => setEditing(false)}
          >
            취소
          </button>
        </div>
      </form>
    )
  }

  if (detail && list) {
    return (
      <Recording meetingId={detail.id} chair={chair} live={detail.status === 'live'}>
        {(rec) => (
          <MeetingRoom
            detail={detail}
            chair={chair}
            theme={theme}
            onTheme={onTheme}
            face={face}
            onFace={setFace}
            rec={rec}
            onBack={() => {
              onFocusUsed()
              setDetail(null)
            }}
            onEdit={() => startEdit(detail)}
            onRemove={() => void removeMeeting()}
            onStatus={(status) => void changeStatus(status)}
            onRespond={(response) => void respond(response)}
            focusAgenda={focusAgenda}
            onFocusUsed={onFocusUsed}
          />
        )}
      </Recording>
    )
  }

  if (surface === 'meetings') {
    return (
      <div className="schedule">
        <div className="tabs cal-tabs">
          <button type="button" aria-current={tab === 'list' ? 'page' : undefined} onClick={() => setTab('list')}>
            회의 목록
          </button>
          <button type="button" aria-current={tab === 'box' ? 'page' : undefined} onClick={() => setTab('box')}>
            안건함
          </button>
        </div>
        {tab === 'box' ? (
          <>
            <div className="screen-head">
              <h1>안건함</h1>
              <ThemeSwitch theme={theme} onTheme={onTheme} />
            </div>
            <ProposalBox chair={chair} />
          </>
        ) : (
          <div className="meeting">
            <div className="screen-head">
              <div>
                <h1>회의</h1>
                <p className="screen-lead">{sectionLead.회의}</p>
              </div>
              <div className="screen-tools">
                {chair ? (
                  <button type="button" className="action small" onClick={startCreate}>
                    + 새 회의
                  </button>
                ) : null}
                <ThemeSwitch theme={theme} onTheme={onTheme} />
              </div>
            </div>
            <section>
              <h2>다가오는 회의</h2>
              {list && list.upcoming.length === 0 ? <p className="pending">예정된 회의가 없습니다</p> : null}
              <MeetingRows
                meetings={list?.upcoming ?? []}
                total={list?.total ?? 0}
                counts={agendaCounts}
                onOpen={(id) => {
                  onFocusUsed()
                  setFace('workspace')
                  void loadDetail(id)
                }}
              />
            </section>
            <section>
              <h2>지난 회의</h2>
              {list && list.past.length === 0 ? <p className="pending">아직 지난 회의가 없습니다</p> : null}
              <MeetingRows
                meetings={list?.past ?? []}
                total={list?.total ?? 0}
                counts={agendaCounts}
                onOpen={(id) => {
                  onFocusUsed()
                  setFace('workspace')
                  void loadDetail(id)
                }}
              />
            </section>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="schedule">
      <div className="screen-head">
        <div>
          <h1>일정</h1>
          <p className="screen-lead">{sectionLead.일정}</p>
        </div>
        <div className="screen-tools">
          {chair && plan === 'calendar' ? (
            <button
              type="button"
              className="action small"
              onClick={() => setWantCreate((value) => value + 1)}
            >
              + 일정 추가
            </button>
          ) : null}
          <ThemeSwitch theme={theme} onTheme={onTheme} />
        </div>
      </div>
      <div className="tabs cal-tabs">
        <button type="button" aria-current={plan === 'calendar' ? 'page' : undefined} onClick={() => setPlan('calendar')}>
          달력
        </button>
        <button type="button" aria-current={plan === 'roadmap' ? 'page' : undefined} onClick={() => setPlan('roadmap')}>
          연간 로드맵
        </button>
        <button type="button" aria-current={plan === 'keyplan' ? 'page' : undefined} onClick={() => setPlan('keyplan')}>
          연간 주요활동
        </button>
      </div>
      {plan === 'roadmap' ? (
        <>
          <div className="cal-nav">
            <button
              type="button"
              className="action secondary"
              aria-label="이전 해"
              disabled={planYear == null}
              onClick={() => setPlanYear((current) => (current == null ? current : current - 1))}
            >
              이전
            </button>
            <h2>{planYear == null ? '' : `${planYear}년`}</h2>
            <button
              type="button"
              className="action secondary"
              aria-label="다음 해"
              disabled={planYear == null}
              onClick={() => setPlanYear((current) => (current == null ? current : current + 1))}
            >
              다음
            </button>
          </div>
          {planYear != null ? (
            <Roadmap
              year={planYear}
              links={chair ? planLinks : null}
              readOnly={!chair}
              onOpenMeeting={(id) => {
                onFocusUsed()
                setFace('workspace')
                void loadDetail(id)
              }}
              onDecisions={onDecisions}
            />
          ) : null}
        </>
      ) : plan === 'keyplan' ? (
        planYear != null ? (
          <KeyPlan
            startYear={planYear}
            chair={chair}
            onOpenMeeting={(id) => {
              onFocusUsed()
              setFace('workspace')
              void loadDetail(id)
            }}
          />
        ) : null
      ) : (
        <>
      <div className="tabs cal-tabs">
        <button type="button" aria-current={tab === 'month' ? 'page' : undefined} onClick={() => setTab('month')}>
          월
        </button>
        <button type="button" aria-current={tab === 'year' ? 'page' : undefined} onClick={() => setTab('year')}>
          연간
        </button>
      </div>
      <CalendarBoard
        mode={tab === 'year' ? 'year' : 'month'}
        chair={chair}
        wantCreate={wantCreate}
        meetings={[...(list?.upcoming ?? []), ...(list?.past ?? [])]}
        onMode={setTab}
        onOpenMeeting={(id) => {
          onFocusUsed()
          setFace('workspace')
          void loadDetail(id)
        }}
        onExecution={onExecution}
      />
        </>
      )}
    </div>
  )
}

const scoreLabels: { key: 'prep' | 'discussion' | 'time_mgmt' | 'clarity'; label: string }[] = [
  { key: 'prep', label: '준비' },
  { key: 'discussion', label: '토론' },
  { key: 'time_mgmt', label: '시간 운영' },
  { key: 'clarity', label: '명확성' },
]

function Evaluation({ meetingId, chair }: { meetingId: string; chair: boolean }) {
  const [view, setView] = useState<EvalView | null>(null)
  const [scores, setScores] = useState({ prep: '', discussion: '', time_mgmt: '', clarity: '' })
  const [best, setBest] = useState('')
  const [wish, setWish] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    const res = await fetch(`/api/meetings/${meetingId}/evaluation`, { cache: 'no-store' })
    if (res.ok) setView((await res.json()) as EvalView)
  }

  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/evaluation`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as EvalView) : null))
      .then((data) => {
        if (!cancelled && data) setView(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [meetingId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/evaluation`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prep: Number(scores.prep),
          discussion: Number(scores.discussion),
          time_mgmt: Number(scores.time_mgmt),
          clarity: Number(scores.clarity),
          best_agenda_id: best,
          wish,
        }),
      })
      if (res.ok) await load()
    } finally {
      setBusy(false)
    }
  }

  async function publish() {
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/evaluation/publish`, {
        method: 'POST',
        cache: 'no-store',
      })
      if (res.ok) await load()
    } finally {
      setBusy(false)
    }
  }

  if (!view) return null
  if (!view.ended) return <p className="pending">준비 중</p>
  const results = view.results

  return (
    <div className="agendas">
      {chair && view.count != null && view.total != null ? (
        <p>
          응답 {view.count}/{view.total}
        </p>
      ) : null}
      {view.submitted ? <p>제출 완료</p> : null}
      {!view.submitted ? (
        <form className="meeting-form" onSubmit={(event) => void submit(event)}>
          {scoreLabels.map((item) => (
            <label key={item.key}>
              {item.label}
              <select
                value={scores[item.key]}
                onChange={(event) => setScores((current) => ({ ...current, [item.key]: event.target.value }))}
                required
              >
                <option value="">선택</option>
                {[1, 2, 3, 4, 5].map((score) => (
                  <option key={score} value={score}>
                    {score}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            가장 가치 있었던 안건
            <select value={best} onChange={(event) => setBest(event.target.value)} required={(view.agendas ?? []).length > 0}>
              <option value="">선택</option>
              {(view.agendas ?? []).map((agenda) => (
                <option key={agenda.id} value={agenda.id}>
                  {agenda.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            바라는 점
            <textarea value={wish} onChange={(event) => setWish(event.target.value)} />
          </label>
          <div className="meeting-actions">
            <button type="submit" className="action" disabled={busy}>
              제출
            </button>
          </div>
        </form>
      ) : null}
      {chair && !view.published && (view.count ?? 0) < 3 ? (
        <p>응답 3명 이상부터 공개할 수 있습니다</p>
      ) : null}
      {chair && !view.published && (view.count ?? 0) >= 3 ? (
        <button type="button" className="action" disabled={busy} onClick={() => void publish()}>
          결과 공개
        </button>
      ) : null}
      {results ? (
        <div>
          {scoreLabels.map((item) => (
            <p key={item.key}>
              {item.label} {results[item.key]}
            </p>
          ))}
          <p>전체 평균 {results.overall} / 5</p>
          <p className="minute-label">가장 가치 있었던 안건</p>
          {results.votes.map((vote) => (
            <p key={vote.agenda_id}>
              {vote.title} {vote.votes}
            </p>
          ))}
          <p className="minute-label">바라는 점</p>
          {results.wishes.map((item, index) => (
            <p key={`${index}-${item.slice(0, 12)}`}>{item}</p>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function listMark(status: string) {
  if (status === 'live') return 'LIVE'
  if (status === 'ended') return '종료'
  return '예정'
}

function MeetingRows({
  meetings,
  total,
  counts,
  onOpen,
}: {
  meetings: MeetingItem[]
  total: number
  counts: Record<string, number>
  onOpen: (id: string) => void
}) {
  return (
    <div className="meeting-grid">
      {meetings.map((meeting) => (
        <button key={meeting.id} type="button" className="meet-card" onClick={() => onOpen(meeting.id)}>
          <span className={meeting.status === 'live' ? 'badge is-live num' : 'badge'}>{listMark(meeting.status)}</span>
          <strong>
            제{meeting.round}차 {meeting.title}
          </strong>
          <span className="num">{meetingWhen(meeting.starts_at)}</span>
          {meeting.status === 'scheduled' ? <span className="num">{dday(meeting.starts_at)}</span> : null}
          <span>안건 {counts[meeting.id] ?? '—'}</span>
          <span>
            참석 {meeting.yes_count}/{total}
          </span>
        </button>
      ))}
    </div>
  )
}

type AgendaItem = {
  id: string
  order_no: number
  title: string
  presenter_email: string | null
  presenter_name: string | null
  minutes: number
  kind: string
  description: string | null
  status: string
}

const kindLabel: Record<string, string> = {
  report: '보고',
  discussion: '논의',
  decision: '결정',
}

const agendaStatusLabel: Record<string, string> = {
  pending: '대기',
  done: '완료',
  parked: '보류',
}

function Agendas({ meetingId, chair }: { meetingId: string; chair: boolean }) {
  const [items, setItems] = useState<AgendaItem[]>([])
  const [uploadIds, setUploadIds] = useState<string[]>([])
  const [slideAgendaIds, setSlideAgendaIds] = useState<string[]>([])
  const [slidesReady, setSlidesReady] = useState(false)
  const [people, setPeople] = useState<ListedMember[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [presenter, setPresenter] = useState('')
  const [minutes, setMinutes] = useState('10')
  const [kind, setKind] = useState('report')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingAgenda = useRef<string | null>(null)

  async function load() {
    const [agendaRes, slideRes] = await Promise.all([
      fetch(`/api/meetings/${meetingId}/agendas`, { cache: 'no-store' }),
      fetch(`/api/meetings/${meetingId}/slides`, { cache: 'no-store' }),
    ])
    if (agendaRes.ok) setItems((await agendaRes.json()) as AgendaItem[])
    if (slideRes.ok) rememberSlides((await slideRes.json()) as SlideList)
  }

  function rememberSlides(data: SlideList) {
    setUploadIds(data.upload_agenda_ids)
    setSlideAgendaIds(data.slides.map((slide) => slide.agenda_id))
  }

  useEffect(() => {
    let cancelled = false
    setSlidesReady(false)
    fetch(`/api/meetings/${meetingId}/agendas`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as AgendaItem[]) : []))
      .then((rows) => {
        if (!cancelled) setItems(rows)
      })
      .catch(() => {})
    fetch(`/api/meetings/${meetingId}/slides`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as SlideList) : null))
      .then((data) => {
        if (cancelled) return
        if (data) rememberSlides(data)
        setSlidesReady(true)
      })
      .catch(() => {
        if (!cancelled) setSlidesReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [meetingId])

  function pickFile(agendaId: string, replacing: boolean) {
    if (replacing && !window.confirm('기존 자료를 교체합니다')) return
    pendingAgenda.current = agendaId
    fileRef.current?.click()
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    const agendaId = pendingAgenda.current
    pendingAgenda.current = null
    if (!file || !agendaId) return
    if (file.size > 50 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.pdf')) return
    const body = new FormData()
    body.set('file', file)
    const res = await fetch(`/api/meetings/${meetingId}/agendas/${agendaId}/slides`, {
      method: 'POST',
      cache: 'no-store',
      body,
    })
    if (res.ok) await load()
  }

  async function loadPeople() {
    if (people.length > 0) return
    const res = await fetch('/api/members', { cache: 'no-store' })
    if (!res.ok) return
    const rows = (await res.json()) as ListedMember[]
    setPeople(rows.filter((person) => person.status === 'active'))
  }

  function beginAdd() {
    setEditingId(null)
    setAdding(true)
    setTitle('')
    setPresenter('')
    setMinutes('10')
    setKind('report')
    setDescription('')
    void loadPeople()
  }

  function beginEdit(item: AgendaItem) {
    setAdding(false)
    setEditingId(item.id)
    setTitle(item.title)
    setPresenter(item.presenter_email ?? '')
    setMinutes(String(item.minutes))
    setKind(item.kind)
    setDescription(item.description ?? '')
    void loadPeople()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const body = JSON.stringify({
        title,
        presenter_email: presenter,
        minutes: Number(minutes),
        kind,
        description,
      })
      const res = editingId
        ? await fetch(`/api/meetings/${meetingId}/agendas/${editingId}`, {
            method: 'PUT',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body,
          })
        : await fetch(`/api/meetings/${meetingId}/agendas`, {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body,
          })
      if (!res.ok) return
      setAdding(false)
      setEditingId(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  async function act(path: string, body?: unknown) {
    const res = await fetch(path, {
      method: body ? 'POST' : 'DELETE',
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.ok) await load()
  }

  const totalMinutes = items.reduce((sum, item) => sum + item.minutes, 0)

  return (
    <div className="agendas">
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(event) => void onFile(event)}
      />
      {items.map((item, index) => (
        <article className="agenda" key={item.id}>
          {editingId === item.id ? (
            <AgendaForm
              people={people}
              title={title}
              presenter={presenter}
              minutes={minutes}
              kind={kind}
              description={description}
              busy={busy}
              onTitle={setTitle}
              onPresenter={setPresenter}
              onMinutes={setMinutes}
              onKind={setKind}
              onDescription={setDescription}
              onSubmit={(event) => void save(event)}
              onCancel={() => setEditingId(null)}
            />
          ) : (
            <>
              <p>
                {item.order_no} · {item.title} · {item.presenter_name ?? '—'} · {item.minutes}분 ·{' '}
                {kindLabel[item.kind]} · {agendaStatusLabel[item.status]} ·{' '}
                {slideAgendaIds.includes(item.id) ? '자료 있음' : '자료 없음'}
              </p>
              {chair || uploadIds.includes(item.id) ? (
                <div className="meeting-actions">
                  {chair ? (
                    <>
                      <button
                        type="button"
                        className="action secondary"
                        disabled={index === 0}
                        onClick={() => void act(`/api/meetings/${meetingId}/agendas/${item.id}/move`, { direction: 'up' })}
                      >
                        위
                      </button>
                      <button
                        type="button"
                        className="action secondary"
                        disabled={index === items.length - 1}
                        onClick={() => void act(`/api/meetings/${meetingId}/agendas/${item.id}/move`, { direction: 'down' })}
                      >
                        아래
                      </button>
                      <button type="button" className="action secondary" onClick={() => beginEdit(item)}>
                        수정
                      </button>
                      <button
                        type="button"
                        className="action secondary"
                        onClick={() => void act(`/api/meetings/${meetingId}/agendas/${item.id}`)}
                      >
                        삭제
                      </button>
                      {(['pending', 'done', 'parked'] as const).map((status) => (
                        <button
                          key={status}
                          type="button"
                          className={item.status === status ? 'action' : 'action secondary'}
                          onClick={() =>
                            void act(`/api/meetings/${meetingId}/agendas/${item.id}/status`, { status })
                          }
                        >
                          {agendaStatusLabel[status]}
                        </button>
                      ))}
                      {item.status === 'parked' ? (
                        <button
                          type="button"
                          className="action"
                          onClick={() => void act(`/api/meetings/${meetingId}/agendas/${item.id}/carry`, {})}
                        >
                          다음 회의로 넘기기
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {uploadIds.includes(item.id) ? (
                    <button
                      type="button"
                      className="action agenda-upload"
                      onClick={() => pickFile(item.id, slideAgendaIds.includes(item.id))}
                    >
                      {slideAgendaIds.includes(item.id) ? '자료 다시 올리기(교체)' : '자료 올리기'}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {slidesReady && !uploadIds.includes(item.id) ? (
                <p className="screen-lead">이 안건 발표자가 자료를 올립니다</p>
              ) : null}
            </>
          )}
        </article>
      ))}
      <p>배정 합계 {totalMinutes}분</p>
      {chair && adding ? (
        <AgendaForm
          people={people}
          title={title}
          presenter={presenter}
          minutes={minutes}
          kind={kind}
          description={description}
          busy={busy}
          onTitle={setTitle}
          onPresenter={setPresenter}
          onMinutes={setMinutes}
          onKind={setKind}
          onDescription={setDescription}
          onSubmit={(event) => void save(event)}
          onCancel={() => setAdding(false)}
        />
      ) : null}
      {chair && !adding && !editingId ? (
        <button type="button" className="action" onClick={beginAdd}>
          안건 추가
        </button>
      ) : null}
    </div>
  )
}

function AgendaForm({
  people,
  title,
  presenter,
  minutes,
  kind,
  description,
  busy,
  onTitle,
  onPresenter,
  onMinutes,
  onKind,
  onDescription,
  onSubmit,
  onCancel,
}: {
  people: ListedMember[]
  title: string
  presenter: string
  minutes: string
  kind: string
  description: string
  busy: boolean
  onTitle: (value: string) => void
  onPresenter: (value: string) => void
  onMinutes: (value: string) => void
  onKind: (value: string) => void
  onDescription: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  return (
    <form className="meeting-form" onSubmit={onSubmit}>
      <label>
        제목
        <input value={title} onChange={(event) => onTitle(event.target.value)} required />
      </label>
      <label>
        발표자
        <select value={presenter} onChange={(event) => onPresenter(event.target.value)} required>
          <option value="">선택</option>
          {people.map((person) => (
            <option key={person.email} value={person.email}>
              {person.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        배정 시간(분)
        <input
          type="number"
          min="0"
          step="1"
          value={minutes}
          onChange={(event) => onMinutes(event.target.value)}
          required
        />
      </label>
      <label>
        구분
        <select value={kind} onChange={(event) => onKind(event.target.value)}>
          <option value="report">보고</option>
          <option value="discussion">논의</option>
          <option value="decision">결정</option>
        </select>
      </label>
      <label>
        설명
        <textarea value={description} onChange={(event) => onDescription(event.target.value)} />
      </label>
      <div className="meeting-actions">
        <button type="submit" className="action" disabled={busy}>
          저장
        </button>
        <button type="button" className="action secondary" onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}

type SlideItem = {
  id: string
  agenda_id: string
  agenda_title: string
  order_no: number
  file_name: string
  size: number
  page_count: number
  can_delete: boolean
}

type SlideList = {
  slides: SlideItem[]
  upload_agenda_ids: string[]
}

export function Slides({ meetingId, chair }: { meetingId: string; chair: boolean }) {
  const [slides, setSlides] = useState<SlideItem[]>([])
  const [open, setOpen] = useState<SlideItem | null>(null)

  async function load() {
    const res = await fetch(`/api/meetings/${meetingId}/slides`, { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as SlideList
    setSlides(data.slides)
  }

  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/slides`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as SlideList) : null))
      .then((data) => {
        if (!cancelled && data) setSlides(data.slides)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [meetingId])

  async function remove(slideId: string) {
    const res = await fetch(`/api/meetings/${meetingId}/slides/${slideId}`, {
      method: 'DELETE',
      cache: 'no-store',
    })
    if (res.ok) await load()
  }

  if (open) {
    return <PdfViewer meetingId={meetingId} slide={open} chair={chair} onClose={() => setOpen(null)} />
  }

  return (
    <div className="agendas">
      {slides.map((slide) => (
        <article className="agenda" key={slide.id}>
          <button type="button" className="slide-open" onClick={() => setOpen(slide)}>
            {slide.agenda_title} · {slide.file_name}
          </button>
          {slide.can_delete ? (
            <div className="meeting-actions">
              <button type="button" className="action secondary" onClick={() => void remove(slide.id)}>
                삭제
              </button>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  )
}

type SlideQuestion = {
  id: string
  slide_id: string
  page_no: number
  author_name: string | null
  content: string
  status: string
  answer: string | null
  answered_name: string | null
  mine: number
  can_answer: number
}

type SlideQuestionList = {
  can_write: number
  questions: SlideQuestion[]
}

const questionStatusLabel: Record<string, string> = { open: '미답변', answered: '답변함' }

type PageCrop = { x: number; y: number; w: number; h: number }

function isRenderCancel(error: unknown) {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  return name === 'RenderingCancelledException' || message.includes('Rendering cancelled')
}

function slideCrop(probe: HTMLCanvasElement, probeScale: number, pageWidth: number, pageHeight: number): PageCrop | null {
  const ctx = probe.getContext('2d')
  if (!ctx || probe.width < 1 || probe.height < 1 || pageWidth <= 0 || pageHeight <= 0) return null
  const { width, height } = probe
  const data = ctx.getImageData(0, 0, width, height).data
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const i = (row + x) * 4
      if (data[i] >= 245 && data[i + 1] >= 245 && data[i + 2] >= 245) continue
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX || maxY < minY) return null
  const w = (maxX - minX + 1) / probeScale
  const h = (maxY - minY + 1) / probeScale
  if (h <= 0) return null
  const ratio = w / h
  if (ratio < 1.6 || ratio > 1.9) return null
  if (w * h < 0.4 * pageWidth * pageHeight) return null
  return { x: minX / probeScale, y: minY / probeScale, w, h }
}

function PdfViewer({
  meetingId,
  slide,
  chair,
  onClose,
  hideClose = false,
  uploadLabel = null,
  onUpload,
}: {
  meetingId: string
  slide: SlideItem
  chair: boolean
  onClose: () => void
  hideClose?: boolean
  uploadLabel?: string | null
  onUpload?: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pageFrameRef = useRef<HTMLDivElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const panRef = useRef({ x: 0, y: 0 })
  const zoomRef = useRef(1)
  const cropCacheRef = useRef(new Map<number, PageCrop | null>())
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(1)
  const [pageCount, setPageCount] = useState(0)
  const [zoomStep, setZoomStep] = useState(0)
  const [full, setFull] = useState(false)
  const [paintFailed, setPaintFailed] = useState(false)
  const zoom = 1 + zoomStep * 0.25
  zoomRef.current = zoom
  const [questionData, setQuestionData] = useState<SlideQuestionList | null>(null)
  const [asking, setAsking] = useState(false)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [questionBusy, setQuestionBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    let loaded: PDFDocumentProxy | null = null
    cropCacheRef.current = new Map()
    setZoomStep(0)
    setFull(false)
    panRef.current = { x: 0, y: 0 }
    fetch(`/api/meetings/${meetingId}/slides/${slide.id}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('pdf')
        return new Uint8Array(await res.arrayBuffer())
      })
      .then(async (data) => {
        const pdfjs = await import('pdfjs-dist')
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        return pdfjs.getDocument({ data }).promise
      })
      .then((pdf) => {
        if (cancelled) {
          void pdf.cleanup()
          return
        }
        loaded = pdf
        setDoc(pdf)
        setPageCount(pdf.numPages)
        setPage(1)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      void loaded?.cleanup()
    }
  }, [meetingId, slide.id])

  useEffect(() => {
    if (!full) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [full])

  useEffect(() => {
    const canvas = canvasRef.current
    const frame = pageFrameRef.current
    const slot = slotRef.current
    if (!doc || !canvas || !frame || !slot) return
    let cancelled = false
    let generation = 0
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null
    const cache = cropCacheRef.current
    panRef.current = { x: 0, y: 0 }
    const draw = () => {
      const drawId = ++generation
      try {
        task?.cancel()
      } catch {
        // 이미 끝난 렌더는 취소하지 않는다.
      }
      task = null
      const area = full ? slot.parentElement ?? slot : slot
      const maxWidth = area.clientWidth || frame.clientWidth || 320
      const maxHeight = area.clientHeight || window.innerHeight
      void doc.getPage(page).then(async (pdfPage) => {
        if (cancelled || drawId !== generation) return
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        const base = pdfPage.getViewport({ scale: 1 })
        let crop: PageCrop | null = null
        if (cache.has(page)) {
          crop = cache.get(page) ?? null
        } else {
          const probeScale = 0.3
          const probeView = pdfPage.getViewport({ scale: probeScale })
          const probe = document.createElement('canvas')
          probe.width = Math.max(1, Math.floor(probeView.width))
          probe.height = Math.max(1, Math.floor(probeView.height))
          const probeTask = pdfPage.render({ canvas: probe, viewport: probeView })
          task = probeTask
          try {
            await probeTask.promise
          } catch (error: unknown) {
            if (cancelled || drawId !== generation || isRenderCancel(error)) return
            cache.set(page, null)
          }
          if (cancelled || drawId !== generation) return
          if (!cache.has(page)) {
            crop = slideCrop(probe, probeScale, base.width, base.height)
            cache.set(page, crop)
          } else {
            crop = cache.get(page) ?? null
          }
        }
        if (cancelled || drawId !== generation) return
        const viewW = crop ? crop.w : base.width
        const viewH = crop ? crop.h : base.height
        const phoneLandscape = !full && window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches
        const widthFit = maxWidth / viewW
        const fitBase = full
          ? Math.min(widthFit, (maxHeight > 40 ? maxHeight : window.innerHeight) / viewH)
          : phoneLandscape
            ? Math.min(widthFit, window.innerHeight / viewH)
            : widthFit
        const frameW = viewW * fitBase
        const frameH = viewH * fitBase
        const cssWidth = frameW * zoom
        const cssHeight = frameH * zoom
        const maxX = Math.min(0, frameW - cssWidth)
        const maxY = Math.min(0, frameH - cssHeight)
        panRef.current = {
          x: Math.min(0, Math.max(maxX, panRef.current.x)),
          y: Math.min(0, Math.max(maxY, panRef.current.y)),
        }
        const widthLimit = viewW > 0 ? 2000 / viewW : 0
        const areaLimit = viewW > 0 && viewH > 0 ? Math.sqrt(8_000_000 / (viewW * viewH)) : 0
        let scale = fitBase * zoom * ratio
        if (widthLimit > 0) scale = Math.min(scale, widthLimit)
        if (areaLimit > 0) scale = Math.min(scale, areaLimit)
        const viewport = pdfPage.getViewport({
          scale,
          offsetX: crop ? -crop.x * scale : 0,
          offsetY: crop ? -crop.y * scale : 0,
        })
        canvas.width = Math.floor(crop ? crop.w * scale : viewport.width)
        canvas.height = Math.floor(crop ? crop.h * scale : viewport.height)
        const cssFit = zoom <= 1 && !full && !phoneLandscape
        if (cssFit) {
          frame.style.boxSizing = ''
          frame.style.width = '100%'
          frame.style.height = 'auto'
          frame.style.maxWidth = '100%'
          canvas.style.width = ''
          canvas.style.height = ''
          canvas.style.maxWidth = ''
          canvas.style.transform = ''
        } else {
          frame.style.boxSizing = 'content-box'
          frame.style.width = `${frameW}px`
          frame.style.height = `${frameH}px`
          frame.style.maxWidth = ''
          canvas.style.width = `${cssWidth}px`
          canvas.style.height = `${cssHeight}px`
          canvas.style.maxWidth = zoom > 1 ? 'none' : ''
          canvas.style.transform = `translate(${panRef.current.x}px, ${panRef.current.y}px)`
        }
        setPaintFailed(false)
        const renderTask = pdfPage.render({ canvas, viewport })
        task = renderTask
        void renderTask.promise.then(
          () => {
            if (cancelled || drawId !== generation) return
            setPaintFailed(false)
          },
          (error: unknown) => {
            if (cancelled || drawId !== generation || isRenderCancel(error)) return
            setPaintFailed(true)
          },
        )
      }).catch((error: unknown) => {
        if (cancelled || drawId !== generation || isRenderCancel(error)) return
        setPaintFailed(true)
      })
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(slot)
    window.addEventListener('resize', draw)
    return () => {
      cancelled = true
      generation += 1
      try {
        task?.cancel()
      } catch {
        // 이미 끝난 렌더는 취소하지 않는다.
      }
      observer.disconnect()
      window.removeEventListener('resize', draw)
    }
  }, [doc, page, zoom, full])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return
      }
      event.preventDefault()
      if (event.key === 'ArrowLeft') setPage((current) => Math.max(1, current - 1))
      else setPage((current) => (pageCount > 0 ? Math.min(pageCount, current + 1) : current))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pageCount])

  useEffect(() => {
    const found = full ? slotRef.current : pageFrameRef.current
    if (!found) return
    const target = found
    let startX = 0
    let startY = 0
    let originX = 0
    let originY = 0
    let active = false
    let panning = false
    function movePan(x: number, y: number) {
      const frame = pageFrameRef.current
      const canvas = canvasRef.current
      if (!frame || !canvas) return
      const maxX = Math.min(0, frame.clientWidth - canvas.clientWidth)
      const maxY = Math.min(0, frame.clientHeight - canvas.clientHeight)
      const next = { x: Math.min(0, Math.max(maxX, x)), y: Math.min(0, Math.max(maxY, y)) }
      panRef.current = next
      canvas.style.transform = `translate(${next.x}px, ${next.y}px)`
    }
    function onStart(event: TouchEvent) {
      if (event.touches.length !== 1) {
        active = false
        return
      }
      active = true
      panning = false
      startX = event.touches[0].clientX
      startY = event.touches[0].clientY
      originX = panRef.current.x
      originY = panRef.current.y
    }
    function onMove(event: TouchEvent) {
      if (!active || zoomRef.current <= 1) return
      const touch = event.touches[0]
      if (!touch) return
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (!panning && Math.hypot(dx, dy) < 4) return
      panning = true
      movePan(originX + dx, originY + dy)
      event.preventDefault()
    }
    function onEnd(event: TouchEvent) {
      if (!active) return
      active = false
      if (zoomRef.current > 1 || panning) return
      const touch = event.changedTouches[0]
      if (!touch) return
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return
      if (dx < 0) setPage((current) => (pageCount > 0 ? Math.min(pageCount, current + 1) : current))
      else setPage((current) => Math.max(1, current - 1))
    }
    function onCancel() {
      active = false
    }
    function onPointerDown(event: PointerEvent) {
      if (event.pointerType === 'touch' || zoomRef.current <= 1 || event.button !== 0) return
      active = true
      panning = true
      startX = event.clientX
      startY = event.clientY
      originX = panRef.current.x
      originY = panRef.current.y
      target.setPointerCapture(event.pointerId)
    }
    function onPointerMove(event: PointerEvent) {
      if (!active || event.pointerType === 'touch' || zoomRef.current <= 1) return
      movePan(originX + event.clientX - startX, originY + event.clientY - startY)
    }
    function onPointerUp(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      active = false
    }
    target.addEventListener('touchstart', onStart, { passive: true })
    target.addEventListener('touchmove', onMove, { passive: false })
    target.addEventListener('touchend', onEnd)
    target.addEventListener('touchcancel', onCancel)
    target.addEventListener('pointerdown', onPointerDown)
    target.addEventListener('pointermove', onPointerMove)
    target.addEventListener('pointerup', onPointerUp)
    target.addEventListener('pointercancel', onPointerUp)
    return () => {
      target.removeEventListener('touchstart', onStart)
      target.removeEventListener('touchmove', onMove)
      target.removeEventListener('touchend', onEnd)
      target.removeEventListener('touchcancel', onCancel)
      target.removeEventListener('pointerdown', onPointerDown)
      target.removeEventListener('pointermove', onPointerMove)
      target.removeEventListener('pointerup', onPointerUp)
      target.removeEventListener('pointercancel', onPointerUp)
    }
  }, [pageCount, full])

  const questionAgenda = slide.agenda_id === '' ? 'all' : slide.agenda_id

  async function loadQuestions() {
    const res = await fetch(`/api/meetings/${meetingId}/agendas/${questionAgenda}/slide-questions`, {
      cache: 'no-store',
    })
    if (!res.ok) return
    setQuestionData((await res.json()) as SlideQuestionList)
  }

  useEffect(() => {
    let cancelled = false
    setQuestionData(null)
    fetch(`/api/meetings/${meetingId}/agendas/${questionAgenda}/slide-questions`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as SlideQuestionList) : null))
      .then((data) => {
        if (!cancelled && data) setQuestionData(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [meetingId, questionAgenda])

  async function download() {
    const res = await fetch(`/api/meetings/${meetingId}/slides/${slide.id}?download=1`, {
      cache: 'no-store',
    })
    if (!res.ok) return
    const url = URL.createObjectURL(await res.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = slide.file_name
    link.click()
    URL.revokeObjectURL(url)
  }

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = draft.trim()
    if (!content) return
    setQuestionBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/agendas/${questionAgenda}/slide-questions`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slide_id: slide.id, page_no: page, content }),
      })
      if (!res.ok) return
      setDraft('')
      setAsking(false)
      await loadQuestions()
    } finally {
      setQuestionBusy(false)
    }
  }

  async function saveQuestion(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault()
    const content = editContent.trim()
    if (!content) return
    setQuestionBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/slide-questions/${id}`, {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })
      if (!res.ok) return
      setEditing(null)
      await loadQuestions()
    } finally {
      setQuestionBusy(false)
    }
  }

  async function removeQuestion(id: string) {
    const res = await fetch(`/api/meetings/${meetingId}/slide-questions/${id}`, { method: 'DELETE', cache: 'no-store' })
    if (res.ok) await loadQuestions()
  }

  async function replyQuestion(id: string, status: 'open' | 'answered') {
    setQuestionBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/slide-questions/${id}`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: answers[id] ?? '', status }),
      })
      if (!res.ok) return
      setAnswers((current) => ({ ...current, [id]: '' }))
      await loadQuestions()
    } finally {
      setQuestionBusy(false)
    }
  }

  const questions = questionData?.questions ?? []
  const canWrite = questionData?.can_write === 1
  const pageCounts = new Map<number, number>()
  for (const item of questions) {
    if (item.slide_id !== slide.id) continue
    pageCounts.set(item.page_no, (pageCounts.get(item.page_no) ?? 0) + 1)
  }
  const questionChips = [...pageCounts.entries()].sort((left, right) => left[0] - right[0])
  const pageQuestions = pageCounts.get(page) ?? 0
  const currentQuestions = questions.filter((item) => item.slide_id === slide.id && item.page_no === page)
  const olderQuestions = questions.filter((item) => item.slide_id !== slide.id)

  function questionCard(item: SlideQuestion, showPage: boolean) {
    if (editing === item.id) {
      return (
        <form key={item.id} className="meeting-form q-item" onSubmit={(event) => void saveQuestion(event, item.id)}>
          <label>
            내용
            <textarea value={editContent} onChange={(event) => setEditContent(event.target.value)} required />
          </label>
          <div className="meeting-actions">
            <button type="submit" className="action" disabled={questionBusy}>
              저장
            </button>
            <button type="button" className="action secondary" onClick={() => setEditing(null)}>
              취소
            </button>
          </div>
        </form>
      )
    }
    return (
      <article key={item.id} className="q-item">
        <p className="q-meta">
          {item.author_name ?? '—'}
          {showPage ? ` · ${formatGrouped(item.page_no)}쪽` : ''} · {questionStatusLabel[item.status] ?? item.status}
        </p>
        <p>{item.content}</p>
        {item.answer ? (
          <p>
            답변 {item.answered_name ? `${item.answered_name} · ` : ''}
            {item.answer}
          </p>
        ) : null}
        {canWrite && item.mine === 1 ? (
          <div className="meeting-actions">
            <button
              type="button"
              className="action secondary"
              onClick={() => {
                setEditing(item.id)
                setEditContent(item.content)
              }}
            >
              수정
            </button>
            <button type="button" className="action secondary" onClick={() => void removeQuestion(item.id)}>
              삭제
            </button>
          </div>
        ) : null}
        {canWrite && item.can_answer === 1 ? (
          <div>
            <label>
              답변
              <textarea
                value={answers[item.id] ?? ''}
                onChange={(event) => setAnswers((current) => ({ ...current, [item.id]: event.target.value }))}
              />
            </label>
            <div className="meeting-actions">
              <button type="button" className="action secondary" disabled={questionBusy} onClick={() => void replyQuestion(item.id, 'answered')}>
                답변함
              </button>
              <button type="button" className="action secondary" disabled={questionBusy} onClick={() => void replyQuestion(item.id, 'open')}>
                미답변
              </button>
            </div>
          </div>
        ) : null}
      </article>
    )
  }

  return (
    <div className={full ? 'viewer viewer-full' : 'viewer'}>
      <div className="viewer-actions">
        {!full && uploadLabel && onUpload ? (
          <button type="button" className="action" onClick={onUpload}>
            {uploadLabel}
          </button>
        ) : null}
        {!full && !hideClose ? (
          <button type="button" className="action secondary" onClick={onClose}>
            닫기
          </button>
        ) : null}
        <button
          type="button"
          className="action secondary"
          disabled={page <= 1}
          onClick={() => setPage((current) => current - 1)}
        >
          이전
        </button>
        <button
          type="button"
          className="action secondary"
          disabled={pageCount === 0 || page >= pageCount}
          onClick={() => setPage((current) => current + 1)}
        >
          다음
        </button>
        <button
          type="button"
          className="action secondary"
          disabled={zoomStep >= 8}
          onClick={() => {
            panRef.current = { x: 0, y: 0 }
            setZoomStep((current) => Math.min(8, current + 1))
          }}
        >
          확대
        </button>
        <button
          type="button"
          className="action secondary"
          disabled={zoomStep <= 0}
          onClick={() => {
            panRef.current = { x: 0, y: 0 }
            setZoomStep((current) => Math.max(0, current - 1))
          }}
        >
          축소
        </button>
        <button
          type="button"
          className="action secondary"
          disabled={zoomStep <= 0}
          onClick={() => {
            panRef.current = { x: 0, y: 0 }
            setZoomStep(0)
          }}
        >
          맞춤
        </button>
        {!full && canWrite ? (
          <span className="viewer-pair">
            <button type="button" className="action" onClick={() => setAsking((value) => !value)}>
              이 페이지에 질문
            </button>
            <span className="screen-lead">{slideQuestionHint}</span>
          </span>
        ) : null}
        {!full && chair ? (
          <button type="button" className="action" onClick={() => void download()}>
            내려받기
          </button>
        ) : null}
        <button
          type="button"
          className="action secondary"
          onClick={() => {
            panRef.current = { x: 0, y: 0 }
            setZoomStep(0)
            setFull((current) => !current)
          }}
        >
          {full ? '전체화면 끄기' : '전체화면'}
        </button>
      </div>
      {!full && uploadLabel && onUpload ? <p className="screen-lead">{slideUploadHint}</p> : null}
      {!full && canWrite && asking ? (
        <form className="meeting-form" onSubmit={(event) => void ask(event)}>
          <label>
            질문
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} required />
          </label>
          <button type="submit" className="action" disabled={questionBusy}>
            저장
          </button>
        </form>
      ) : null}
      {!full && questionChips.length > 0 ? (
        <div className="q-chips">
          <span>질문 있는 페이지</span>
          {questionChips.map(([pageNo, count]) => (
            <button key={pageNo} type="button" className="q-chip" onClick={() => setPage(pageNo)}>
              {formatGrouped(pageNo)} · {formatGrouped(count)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="viewer-stage">
        <div className="viewer-fit" ref={slotRef}>
          {full ? null : (
            <p className="viewer-page-no">
              {pageCount ? `${page} / ${pageCount}` : ''}
              {pageCount && pageQuestions > 0 ? <span className="q-badge">{formatGrouped(pageQuestions)}</span> : null}
            </p>
          )}
          <div
            className="viewer-page"
            ref={pageFrameRef}
            style={{ touchAction: zoom > 1 ? 'none' : 'pan-y', cursor: zoom > 1 ? 'grab' : undefined }}
          >
            <canvas ref={canvasRef} hidden={paintFailed} />
            {paintFailed ? <p className="empty-note">슬라이드를 불러오지 못했습니다. 새로고침해 주세요</p> : null}
          </div>
        </div>
        {full ? null : (
          <div className="q-list">
            {currentQuestions.length === 0 ? <p className="empty-note">이 페이지에 질문이 없습니다</p> : null}
            {currentQuestions.map((item) => questionCard(item, false))}
            {olderQuestions.length > 0 ? <p className="q-old-label">이전 자료의 질문</p> : null}
            {olderQuestions.map((item) => questionCard(item, true))}
          </div>
        )}
      </div>
    </div>
  )
}

type MinuteDecision = { id: string; content: string; created_at: string; perspective: string | null }
type MinuteAction = {
  id: string
  task: string
  owner_email: string | null
  owner_name: string | null
  due_date: string | null
  status: string
  volunteered: number
  progress: number
  can_status: boolean
  can_report: boolean
}
type MinuteNote = {
  id: string
  author_name: string | null
  content: string
  created_at: string
  can_delete: boolean
}
type MinuteAgenda = {
  id: string
  order_no: number
  title: string
  summary: string | null
  decisions: MinuteDecision[]
  action_items: MinuteAction[]
  notes: MinuteNote[]
}
type MinutesDoc = {
  status: string
  confirmed_at: string | null
  agendas: MinuteAgenda[]
}

const actionStatusLabel: Record<string, string> = {
  todo: '할 일',
  doing: '진행 중',
  done: '완료',
  delayed: '지연',
}

type AiDraft = {
  id: string
  agenda_id: string
  kind: string
  content: string
  owner_email: string | null
  owner_name: string | null
  due_date: string | null
  perspective: string | null
  state: string
}
type TranscriptItem = {
  recording_id: string
  seq: number
  agenda_id: string | null
  text: string | null
  retry: boolean
  error?: string | null
  quota?: boolean
}

const draftKindLabel: Record<string, string> = {
  summary: '요점',
  decision: '결정 후보',
  action: '실행과제 후보',
  unresolved: '미결 사항',
}
const draftKindOrder = ['summary', 'decision', 'action', 'unresolved']

function orderedDrafts(rows: AiDraft[]) {
  return rows.slice().sort((left, right) => draftKindOrder.indexOf(left.kind) - draftKindOrder.indexOf(right.kind))
}
const quotaMessage = '오늘 AI 사용 한도에 도달했습니다'
const recorderChunks = new WeakMap<MediaRecorder, Blob[]>()

function segmentFailure(item: TranscriptItem) {
  if (item.text !== null) return ''
  if (item.quota) return quotaMessage
  if (item.error) return `받아쓰기 실패: ${item.error}`
  return ''
}

async function failureNotice(res: Response) {
  if (res.status === 429) return quotaMessage
  let message = ''
  try {
    const body = (await res.json()) as { message?: unknown }
    if (typeof body.message === 'string') message = body.message
  } catch {
    message = ''
  }
  return `받아쓰기 실패: ${message}`
}

function Minutes({
  meetingId,
  chair,
  onPark,
  scope = 'board',
  voteTick = 0,
  children,
}: {
  meetingId: string
  chair: boolean
  onPark?: (agendaId: string) => void
  scope?: 'board' | 'wrap'
  voteTick?: number
  children?: (board: {
    wholeCount: number
    wholeDrafts: ReactNode
    piece: (agendaId: string) => {
      count: number
      record: ReactNode
      drafts: ReactNode
      notes: ReactNode
      quick: ReactNode
    } | null
  }) => ReactNode
}) {
  const [doc, setDoc] = useState<MinutesDoc | null>(null)
  const [drafts, setDrafts] = useState<AiDraft[]>([])
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([])
  const [transcriptsReady, setTranscriptsReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [aiNotice, setAiNotice] = useState('')
  const [draftNote, setDraftNote] = useState('')
  const [draftFails, setDraftFails] = useState<{ name: string; reason: string }[]>([])
  const [meetingPeople, setMeetingPeople] = useState<ListedMember[]>([])
  const needsMeetingPeople = chair && drafts.some((draft) => draft.agenda_id === '' && draft.kind === 'action')

  async function load() {
    const res = await fetch(`/api/meetings/${meetingId}/minutes`, { cache: 'no-store' })
    if (res.ok) setDoc((await res.json()) as MinutesDoc)
    await loadDrafts()
  }

  async function loadDrafts() {
    const res = await fetch(`/api/meetings/${meetingId}/ai-drafts`, { cache: 'no-store' })
    if (res.ok) {
      const data = (await res.json()) as { drafts: AiDraft[] }
      setDrafts(data.drafts)
    }
  }

  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/minutes`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as MinutesDoc) : null))
      .then((data) => {
        if (!cancelled && data) setDoc(data)
      })
      .catch(() => {})
    fetch(`/api/meetings/${meetingId}/ai-drafts`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { drafts: AiDraft[] }) : null))
      .then((data) => {
        if (!cancelled && data) setDrafts(data.drafts)
      })
      .catch(() => {})
    if (chair) {
      const timer = window.setInterval(() => {
        void fetch(`/api/meetings/${meetingId}/transcripts`, { cache: 'no-store' })
          .then(async (res) => (res.ok ? ((await res.json()) as { items: TranscriptItem[] }) : null))
          .then((data) => {
            if (!cancelled && data) {
              setTranscripts(data.items)
              setTranscriptsReady(true)
            }
          })
          .catch(() => {})
      }, 5000)
      void fetch(`/api/meetings/${meetingId}/transcripts`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? ((await res.json()) as { items: TranscriptItem[] }) : null))
        .then((data) => {
          if (!cancelled && data) {
            setTranscripts(data.items)
            setTranscriptsReady(true)
          }
        })
        .catch(() => {})
      return () => {
        cancelled = true
        window.clearInterval(timer)
      }
    }
    return () => {
      cancelled = true
    }
  }, [meetingId, chair, voteTick])

  useEffect(() => {
    if (!needsMeetingPeople) return
    let cancelled = false
    fetch('/api/members', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as ListedMember[]) : []))
      .then((rows) => {
        if (!cancelled) setMeetingPeople(rows.filter((person) => person.status === 'active'))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [needsMeetingPeople])

  async function makeDrafts() {
    if (
      drafts.length > 0 &&
      !window.confirm(`처리하지 않은 기존 초안 ${drafts.length}건이 새 초안으로 바뀝니다`)
    ) {
      return
    }
    setBusy(true)
    setDraftNote('')
    setDraftFails([])
    let finished = false
    try {
      const res = await fetch(`/api/meetings/${meetingId}/ai-drafts`, { method: 'POST', cache: 'no-store' })
      if (!res.ok || !res.body) {
        let reason = ''
        try {
          const body = (await res.json()) as { message?: unknown }
          if (typeof body.message === 'string') reason = body.message
        } catch {
          reason = ''
        }
        setDraftNote(res.status === 429 ? quotaMessage : `AI 초안 생성 실패: ${reason || '요청에 실패했습니다'}`)
        return
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      const failures: { name: string; reason: string }[] = []
      const take = (line: string) => {
        if (!line.trim()) return
        const event = JSON.parse(line) as {
          type?: string
          total?: number
          done?: number
          name?: string
          reason?: string
          created?: number
        }
        if (event.type === 'progress') setDraftNote(`안건 ${event.total}개 중 ${event.done}개 정리 중…`)
        else if (event.type === 'fail') {
          failures.push({ name: event.name ?? '', reason: event.reason ?? '' })
          setDraftFails(failures.slice())
        } else if (event.type === 'empty') setDraftNote('정리할 받아쓰기가 없습니다')
        else if (event.type === 'quota') setDraftNote(quotaMessage)
        else if (event.type === 'done') {
          finished = true
          setDraftNote(`AI 초안 ${event.created}건이 만들어졌습니다`)
        }
      }
      while (true) {
        const step = await reader.read()
        if (step.done) break
        buffer += decoder.decode(step.value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) take(line)
      }
      if (buffer.trim()) take(buffer)
      if (finished) await loadDrafts()
    } finally {
      setBusy(false)
    }
  }

  async function retryFailed() {
    setAiNotice('')
    let notice = ''
    for (const item of transcripts.filter((row) => row.retry)) {
      const res = await fetch(`/api/meetings/${meetingId}/recordings/${item.recording_id}/transcribe`, {
        method: 'POST',
        cache: 'no-store',
      })
      if (res.ok) continue
      notice = await failureNotice(res)
      if (res.status === 429) break
    }
    const res = await fetch(`/api/meetings/${meetingId}/transcripts`, { cache: 'no-store' })
    if (res.ok) {
      const data = (await res.json()) as { items: TranscriptItem[] }
      setTranscripts(data.items)
    }
    if (notice) setAiNotice(notice)
  }

  async function setStatus(status: 'draft' | 'confirmed') {
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/minutes/status`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      if (res.ok) await load()
    } finally {
      setBusy(false)
    }
  }

  if (!doc) return children ? <div className="room-split" /> : null
  const locked = doc.status === 'confirmed' && !chair
  const doneCount = transcripts.filter((item) => item.text !== null).length
  const failedCount = transcripts.filter((item) => item.retry).length
  const hasTranscript = transcripts.some((item) => item.text?.trim())
  const meetingDrafts = drafts.filter((draft) => draft.agenda_id === '')
  const looseTexts = transcripts.filter((item) => !item.agenda_id && item.text?.trim()).map((item) => item.text ?? '')

  if (children) {
    const textsFor = (agendaId: string) =>
      transcripts.filter((item) => item.agenda_id === agendaId && item.text).map((item) => item.text ?? '')
    return (
      <div className="room-split">
        {children({
          wholeCount: meetingDrafts.length,
          wholeDrafts: (
            <>
              {chair && looseTexts.length > 0 ? <TranscriptView texts={looseTexts} /> : null}
              {meetingDrafts.length > 0 ? (
                <div className="ai-drafts">
                  <p className="minute-label">AI 초안</p>
                  {orderedDrafts(meetingDrafts).map((draft) => (
                    <DraftCard
                      key={draft.id}
                      meetingId={meetingId}
                      draft={draft}
                      chair={chair}
                      people={meetingPeople}
                      agendas={doc.agendas}
                      busy={busy}
                      onDone={load}
                    />
                  ))}
                </div>
              ) : null}
            </>
          ),
          piece(agendaId: string) {
            const agenda = doc.agendas.find((item) => item.id === agendaId)
            if (!agenda) return null
            const itemDrafts = drafts.filter((draft) => draft.agenda_id === agenda.id)
            const shared = { meetingId, agenda, chair, locked, onChange: load }
            return {
              count: itemDrafts.length,
              record: <AgendaMinutes {...shared} part="record" voteTick={voteTick} drafts={[]} transcripts={[]} />,
              drafts: <AgendaMinutes {...shared} part="drafts" drafts={itemDrafts} transcripts={textsFor(agenda.id)} />,
              notes: <AgendaMinutes {...shared} part="notes" drafts={[]} transcripts={[]} />,
              quick: (
                <AgendaMinutes
                  {...shared}
                  part="quick"
                  drafts={[]}
                  transcripts={[]}
                  onPark={onPark ? () => onPark(agenda.id) : undefined}
                />
              ),
            }
          },
        })}
      </div>
    )
  }

  if (scope === 'wrap') {
    return (
      <div className="wrap-up">
        {chair ? (
          <div>
            <p>
              조각 {transcripts.length}개 중 {doneCount}개 완료, 실패 {failedCount}개
            </p>
            {transcripts.map((item) => {
              const failure = segmentFailure(item)
              return failure ? (
                <p key={item.recording_id}>
                  {item.seq} · {failure}
                </p>
              ) : null
            })}
            {failedCount > 0 ? (
              <button type="button" className="action secondary" disabled={busy} onClick={() => void retryFailed()}>
                다시 받아쓰기
              </button>
            ) : null}
            <button type="button" className="action draft-action" disabled={busy} onClick={() => void makeDrafts()}>
              AI 회의록 초안 만들기
            </button>
            {transcriptsReady && !hasTranscript ? <p>받아쓰기 내용이 없습니다</p> : null}
            {aiNotice ? <p>{aiNotice}</p> : null}
            {draftNote ? <p>{draftNote}</p> : null}
            {draftFails.map((fail, index) => (
              <p key={`${fail.name}-${index}`}>
                {fail.name ? `${fail.name}: ` : ''}AI 초안 생성 실패: {fail.reason}
              </p>
            ))}
          </div>
        ) : null}
        {doc.status === 'confirmed' ? <p>확정</p> : null}
        {chair ? (
          <div className="meeting-actions">
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() => void setStatus(doc.status === 'confirmed' ? 'draft' : 'confirmed')}
            >
              {doc.status === 'confirmed' ? '다시 열기' : '회의록 확정'}
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="agendas">
      {chair ? (
        <div>
          <p>
            조각 {transcripts.length}개 중 {doneCount}개 완료, 실패 {failedCount}개
          </p>
          {transcripts.map((item) => {
            const failure = segmentFailure(item)
            return failure ? (
              <p key={item.recording_id}>
                {item.seq} · {failure}
              </p>
            ) : null
          })}
          {failedCount > 0 ? (
            <button type="button" className="action secondary" disabled={busy} onClick={() => void retryFailed()}>
              다시 받아쓰기
            </button>
          ) : null}
          <button type="button" className="action draft-action" disabled={busy} onClick={() => void makeDrafts()}>
            AI 회의록 초안 만들기
          </button>
          {transcriptsReady && !hasTranscript ? <p>받아쓰기 내용이 없습니다</p> : null}
          {aiNotice ? <p>{aiNotice}</p> : null}
          {draftNote ? <p>{draftNote}</p> : null}
          {draftFails.map((fail, index) => (
            <p key={`${fail.name}-${index}`}>
              {fail.name ? `${fail.name}: ` : ''}AI 초안 생성 실패: {fail.reason}
            </p>
          ))}
        </div>
      ) : null}
      {doc.status === 'confirmed' ? <p>확정</p> : null}
      {chair ? (
        <div className="meeting-actions">
          <button
            type="button"
            className="action"
            disabled={busy}
            onClick={() => void setStatus(doc.status === 'confirmed' ? 'draft' : 'confirmed')}
          >
            {doc.status === 'confirmed' ? '다시 열기' : '회의록 확정'}
          </button>
        </div>
      ) : null}
      {meetingDrafts.length > 0 || looseTexts.length > 0 ? (
        <article className="agenda">
          <p>회의 전체</p>
          {chair && looseTexts.length > 0 ? <TranscriptView texts={looseTexts} /> : null}
          {meetingDrafts.length > 0 ? (
            <div className="ai-drafts">
              <p className="minute-label">AI 초안</p>
              {orderedDrafts(meetingDrafts).map((draft) => (
                <DraftCard
                  key={draft.id}
                  meetingId={meetingId}
                  draft={draft}
                  chair={chair}
                  people={meetingPeople}
                  agendas={doc.agendas}
                  busy={busy}
                  onDone={load}
                />
              ))}
            </div>
          ) : null}
        </article>
      ) : null}
      {doc.agendas.map((agenda) => (
        <AgendaMinutes
          key={agenda.id}
          meetingId={meetingId}
          agenda={agenda}
          chair={chair}
          locked={locked}
          drafts={drafts.filter((draft) => draft.agenda_id === agenda.id)}
          transcripts={transcripts
            .filter((item) => item.agenda_id === agenda.id && item.text)
            .map((item) => item.text ?? '')}
          onChange={load}
        />
      ))}
    </div>
  )
}

function AgendaMinutes({
  meetingId,
  agenda,
  chair,
  locked,
  drafts,
  transcripts,
  onChange,
  part = 'all',
  onPark,
  voteTick = 0,
}: {
  meetingId: string
  agenda: MinuteAgenda
  chair: boolean
  locked: boolean
  drafts: AiDraft[]
  transcripts: string[]
  onChange: () => Promise<void>
  part?: 'all' | 'record' | 'drafts' | 'notes' | 'quick'
  onPark?: () => void
  voteTick?: number
}) {
  const savedSummary = agenda.summary ?? ''
  const [summaryBase, setSummaryBase] = useState(savedSummary)
  const [summary, setSummary] = useState(savedSummary)
  if (summaryBase !== savedSummary) {
    setSummaryBase(savedSummary)
    setSummary(savedSummary)
  }
  const [decisionEdit, setDecisionEdit] = useState<string | null>(null)
  const [decisionText, setDecisionText] = useState('')
  const [decisionPerspective, setDecisionPerspective] = useState('')
  const [actionEdit, setActionEdit] = useState<string | null>(null)
  const [task, setTask] = useState('')
  const [owner, setOwner] = useState('')
  const [due, setDue] = useState('')
  const [people, setPeople] = useState<ListedMember[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const needsOwners = chair && drafts.some((draft) => draft.kind === 'action')

  useEffect(() => {
    if (!needsOwners) return
    let cancelled = false
    fetch('/api/members', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as ListedMember[]) : []))
      .then((rows) => {
        if (!cancelled) setPeople(rows.filter((person) => person.status === 'active'))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [needsOwners])

  async function loadPeople() {
    if (people.length > 0) return
    const res = await fetch('/api/members', { cache: 'no-store' })
    if (!res.ok) return
    const rows = (await res.json()) as ListedMember[]
    setPeople(rows.filter((person) => person.status === 'active'))
  }

  async function send(path: string, method: string, body?: unknown) {
    const res = await fetch(path, {
      method,
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (res.ok) await onChange()
    return res.ok
  }

  async function saveSummary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      await send(`/api/meetings/${meetingId}/agendas/${agenda.id}/summary`, 'PUT', { summary })
    } finally {
      setBusy(false)
    }
  }

  function beginDecision(id: string, content: string, perspective?: string | null) {
    setDecisionEdit(id)
    setDecisionText(content)
    setDecisionPerspective(perspective ?? '')
  }

  async function saveDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const body = { content: decisionText, perspective: decisionPerspective || null }
      const ok =
        decisionEdit === 'new'
          ? await send(`/api/meetings/${meetingId}/agendas/${agenda.id}/decisions`, 'POST', body)
          : await send(`/api/meetings/${meetingId}/decisions/${decisionEdit}`, 'PUT', body)
      if (ok) setDecisionEdit(null)
    } finally {
      setBusy(false)
    }
  }

  function beginAction(item?: MinuteAction) {
    setActionEdit(item?.id ?? 'new')
    setTask(item?.task ?? '')
    setOwner(item?.owner_email ?? '')
    setDue(item?.due_date ?? '')
    void loadPeople()
  }

  async function saveAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const body = { task, owner_email: owner, due_date: due || null }
      const ok =
        actionEdit === 'new'
          ? await send(`/api/meetings/${meetingId}/agendas/${agenda.id}/action-items`, 'POST', body)
          : await send(`/api/meetings/${meetingId}/action-items/${actionEdit}`, 'PUT', body)
      if (ok) setActionEdit(null)
    } finally {
      setBusy(false)
    }
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const ok = await send(`/api/meetings/${meetingId}/agendas/${agenda.id}/notes`, 'POST', {
        content: note,
      })
      if (ok) setNote('')
    } finally {
      setBusy(false)
    }
  }

  const draftBox =
    drafts.length > 0 ? (
      <div className="ai-drafts">
        <p className="minute-label">AI 초안</p>
        {orderedDrafts(drafts).map((draft) => (
          <DraftCard
            key={draft.id}
            meetingId={meetingId}
            draft={draft}
            chair={chair}
            people={people}
            busy={busy}
            onDone={onChange}
          />
        ))}
      </div>
    ) : null
  const transcriptBox = chair && transcripts.length > 0 ? <TranscriptView texts={transcripts} /> : null
  const summaryBox = chair ? (
    <form className="meeting-form" onSubmit={(event) => void saveSummary(event)}>
      <label>
        요약
        <textarea value={summary} onChange={(event) => setSummary(event.target.value)} />
      </label>
      <div className="meeting-actions">
        <button type="submit" className="action" disabled={busy}>
          저장
        </button>
      </div>
    </form>
  ) : (
    <>
      <p className="minute-label">요약</p>
      {agenda.summary ? <p>{agenda.summary}</p> : null}
    </>
  )
  const decisionRows = agenda.decisions.map((item) =>
    decisionEdit === item.id ? (
      <DecisionForm
        key={item.id}
        value={decisionText}
        perspective={decisionPerspective}
        busy={busy}
        onChange={setDecisionText}
        onPerspective={setDecisionPerspective}
        onSubmit={(event) => void saveDecision(event)}
        onCancel={() => setDecisionEdit(null)}
      />
    ) : (
      <div key={item.id}>
        <p>
          <PerspectiveMark value={item.perspective} />
          {item.content}
        </p>
        <TakeDecision meetingId={meetingId} decisionId={item.id} preset={item.content} onDone={onChange} />
        {chair ? (
          <div className="meeting-actions">
            <button
              type="button"
              className="action secondary"
              onClick={() => beginDecision(item.id, item.content, item.perspective)}
            >
              수정
            </button>
            <button
              type="button"
              className="action secondary"
              onClick={() => void send(`/api/meetings/${meetingId}/decisions/${item.id}`, 'DELETE')}
            >
              삭제
            </button>
          </div>
        ) : null}
      </div>
    ),
  )
  const actionRows = agenda.action_items.map((item) =>
    actionEdit === item.id ? (
      <ActionForm
        key={item.id}
        people={people}
        task={task}
        owner={owner}
        due={due}
        busy={busy}
        onTask={setTask}
        onOwner={setOwner}
        onDue={setDue}
        onSubmit={(event) => void saveAction(event)}
        onCancel={() => setActionEdit(null)}
      />
    ) : (
      <div key={item.id}>
        <p>
          {item.task}
          {item.volunteered === 1 ? <span className="vol-mark">자원</span> : null} · {item.owner_name}
          {item.due_date ? ` · ${item.due_date}` : ''} · {actionStatusLabel[item.status] ?? item.status}
        </p>
        {!item.owner_email ? <ClaimAction meetingId={meetingId} actionId={item.id} onDone={onChange} /> : null}
        {item.can_report ? <ProgressReport meetingId={meetingId} actionId={item.id} onDone={onChange} /> : null}
        {item.can_status ? (
          <div className="meeting-actions">
            {(['todo', 'doing', 'done', 'delayed'] as const).map((status) => (
              <button
                key={status}
                type="button"
                className={item.status === status ? 'action' : 'action secondary'}
                onClick={() => void send(`/api/meetings/${meetingId}/action-items/${item.id}/status`, 'POST', { status })}
              >
                {actionStatusLabel[status]}
              </button>
            ))}
          </div>
        ) : null}
        {chair ? (
          <div className="meeting-actions">
            <button type="button" className="action secondary" onClick={() => beginAction(item)}>
              수정
            </button>
            <button
              type="button"
              className="action secondary"
              onClick={() => void send(`/api/meetings/${meetingId}/action-items/${item.id}`, 'DELETE')}
            >
              삭제
            </button>
          </div>
        ) : null}
      </div>
    ),
  )
  const noteBox = (
    <>
      <p className="minute-label">공동 메모</p>
      {agenda.notes.map((item) => (
        <div key={item.id}>
          <p>
            {item.author_name} · {item.content}
          </p>
          {item.can_delete ? (
            <button
              type="button"
              className="action secondary"
              onClick={() => void send(`/api/meetings/${meetingId}/notes/${item.id}`, 'DELETE')}
            >
              삭제
            </button>
          ) : null}
        </div>
      ))}
      {!locked ? (
        <form className="meeting-form" onSubmit={(event) => void addNote(event)}>
          <label>
            메모
            <textarea value={note} onChange={(event) => setNote(event.target.value)} required />
          </label>
          <div className="meeting-actions">
            <button type="submit" className="action" disabled={busy}>
              작성
            </button>
          </div>
        </form>
      ) : null}
    </>
  )

  if (part === 'drafts') {
    return (
      <div>
        {draftBox}
        {transcriptBox}
      </div>
    )
  }
  if (part === 'notes') return <div>{noteBox}</div>
  if (part === 'quick') {
    if (!chair) return null
    return (
      <div>
        <div className="meeting-actions">
          {decisionEdit === null ? (
            <button type="button" className="action" onClick={() => beginDecision('new', '')}>
              + 결정
            </button>
          ) : null}
          {actionEdit === null ? (
            <button type="button" className="action" onClick={() => beginAction()}>
              + 실행과제
            </button>
          ) : null}
          {onPark ? (
            <button type="button" className="action secondary" onClick={onPark}>
              보류
            </button>
          ) : null}
        </div>
        {decisionEdit === 'new' ? (
          <DecisionForm
            value={decisionText}
            perspective={decisionPerspective}
            busy={busy}
            onChange={setDecisionText}
            onPerspective={setDecisionPerspective}
            onSubmit={(event) => void saveDecision(event)}
            onCancel={() => setDecisionEdit(null)}
          />
        ) : null}
        {actionEdit === 'new' ? (
          <ActionForm
            people={people}
            task={task}
            owner={owner}
            due={due}
            busy={busy}
            onTask={setTask}
            onOwner={setOwner}
            onDue={setDue}
            onSubmit={(event) => void saveAction(event)}
            onCancel={() => setActionEdit(null)}
          />
        ) : null}
      </div>
    )
  }
  if (part === 'record') {
    return (
      <div>
        {summaryBox}
        <p className="minute-label">결정 사항</p>
        {decisionRows}
        <p className="minute-label">실행과제</p>
        {actionRows}
        {noteBox}
        <VoteLog meetingId={meetingId} agendaId={agenda.id} tick={voteTick} />
      </div>
    )
  }

  return (
    <article className="agenda">
      {draftBox}
      <p>{agenda.title}</p>
      {transcriptBox}
      {summaryBox}
      <p className="minute-label">결정 사항</p>
      {decisionRows}
      {chair && decisionEdit === 'new' ? (
        <DecisionForm
          value={decisionText}
          perspective={decisionPerspective}
          busy={busy}
          onChange={setDecisionText}
          onPerspective={setDecisionPerspective}
          onSubmit={(event) => void saveDecision(event)}
          onCancel={() => setDecisionEdit(null)}
        />
      ) : null}
      {chair && decisionEdit === null ? (
        <button type="button" className="action" onClick={() => beginDecision('new', '')}>
          결정 추가
        </button>
      ) : null}
      <p className="minute-label">실행과제</p>
      {actionRows}
      {chair && actionEdit === 'new' ? (
        <ActionForm
          people={people}
          task={task}
          owner={owner}
          due={due}
          busy={busy}
          onTask={setTask}
          onOwner={setOwner}
          onDue={setDue}
          onSubmit={(event) => void saveAction(event)}
          onCancel={() => setActionEdit(null)}
        />
      ) : null}
      {chair && actionEdit === null ? (
        <button type="button" className="action" onClick={() => beginAction()}>
          실행과제 추가
        </button>
      ) : null}
      {noteBox}
    </article>
  )
}

function SlideFocus({ meetingId, agendaId, chair }: { meetingId: string; agendaId: string; chair: boolean }) {
  const [slide, setSlide] = useState<SlideItem | null>(null)
  const [uploadIds, setUploadIds] = useState<string[]>([])
  const [ready, setReady] = useState(false)
  const [loadedAgenda, setLoadedAgenda] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const meetingWide = agendaId === ''
  const canUploadAgenda = !meetingWide && uploadIds.includes(agendaId)

  useEffect(() => {
    let cancelled = false
    setReady(false)
    setSlide(null)
    setUploadIds([])
    fetch(`/api/meetings/${meetingId}/slides`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as SlideList) : null))
      .then((data) => {
        if (cancelled) return
        setUploadIds(data?.upload_agenda_ids ?? [])
        setSlide(data?.slides.find((item) => item.agenda_id === agendaId) ?? null)
        setLoadedAgenda(agendaId)
        setReady(true)
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedAgenda(agendaId)
          setReady(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [meetingId, agendaId, tick])

  function pickFile() {
    if (slide && !window.confirm('기존 자료를 교체합니다')) return
    fileRef.current?.click()
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 50 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.pdf')) return
    const body = new FormData()
    body.set('file', file)
    const res = await fetch(meetingWide ? `/api/meetings/${meetingId}/slides` : `/api/meetings/${meetingId}/agendas/${agendaId}/slides`, {
      method: 'POST',
      cache: 'no-store',
      body,
    })
    if (res.ok) setTick((value) => value + 1)
  }

  if (!ready || loadedAgenda !== agendaId) return null
  if (!meetingWide && !slide && !canUploadAgenda) return <p className="empty-note">이 안건에 발표 자료가 없습니다</p>
  const showUpload = (meetingWide && chair) || canUploadAgenda
  const uploadLabel = !showUpload
    ? null
    : meetingWide
      ? slide
        ? '다시 올리기(교체)'
        : '자료 올리기'
      : slide
        ? '다시 올리기(교체)'
        : '이 안건 자료 올리기'
  return (
    <div className="slide-focus">
      {showUpload ? (
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(event) => void onFile(event)}
        />
      ) : null}
      {showUpload && !slide ? (
        <>
          <div className="viewer-actions">
            <button type="button" className="action" onClick={pickFile}>
              {uploadLabel}
            </button>
          </div>
          <p className="screen-lead">{slideUploadHint}</p>
        </>
      ) : null}
      {slide ? (
        <PdfViewer
          meetingId={meetingId}
          slide={slide}
          chair={chair}
          hideClose
          onClose={() => {}}
          uploadLabel={showUpload ? uploadLabel : null}
          onUpload={pickFile}
        />
      ) : null}
    </div>
  )
}

function TranscriptView({ texts }: { texts: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" className="action secondary" onClick={() => setOpen((value) => !value)}>
        받아쓰기 보기
      </button>
      {open
        ? texts.map((text, index) => (
            <p className="transcript" key={`${index}-${text.slice(0, 12)}`}>
              {text}
            </p>
          ))
        : null}
    </div>
  )
}

function DraftCard({
  meetingId,
  draft,
  chair,
  people,
  agendas,
  busy,
  onDone,
}: {
  meetingId: string
  draft: AiDraft
  chair: boolean
  people: ListedMember[]
  agendas?: { id: string; title: string }[]
  busy: boolean
  onDone: () => Promise<void>
}) {
  const [content, setContent] = useState(draft.content)
  const [owner, setOwner] = useState(draft.owner_email ?? '')
  const [due, setDue] = useState(draft.due_date ?? '')
  const [perspective, setPerspective] = useState(draft.perspective ?? '')
  const [target, setTarget] = useState('')
  const [notice, setNotice] = useState('')
  const needsAgenda = draft.agenda_id === ''
  const blocked = needsAgenda && !target

  async function send(body: unknown) {
    setNotice('')
    const res = await fetch(`/api/meetings/${meetingId}/ai-drafts/${draft.id}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.status === 429) {
      setNotice(quotaMessage)
      return
    }
    if (res.ok) await onDone()
  }

  return (
    <div className="draft-card">
      <p className="minute-label">{draftKindLabel[draft.kind] ?? draft.kind}</p>
      {chair ? (
        <>
          <textarea
            className="draft-input"
            rows={3}
            value={content}
            onChange={(event) => setContent(event.target.value)}
          />
          {draft.kind === 'decision' ? <PerspectiveChips value={perspective} onChange={setPerspective} /> : null}
          {draft.kind === 'action' ? (
            <div className="draft-extra">
              <label>
                담당
                <select value={owner} onChange={(event) => setOwner(event.target.value)}>
                  <option value="">선택</option>
                  {people.map((person) => (
                    <option key={person.email} value={person.email}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                기한
                <input type="date" value={due} onChange={(event) => setDue(event.target.value)} />
              </label>
            </div>
          ) : null}
          <div className="meeting-actions">
            {needsAgenda ? (
              <select aria-label="넣을 안건" value={target} onChange={(event) => setTarget(event.target.value)}>
                <option value="">넣을 안건 선택</option>
                {(agendas ?? []).map((agenda) => (
                  <option key={agenda.id} value={agenda.id}>
                    {agenda.title}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="button"
              className="action"
              disabled={busy || blocked}
              onClick={() =>
                void send(
                  needsAgenda
                    ? { action: 'apply', agenda_id: target, ...(draft.kind === 'decision' ? { perspective: perspective || null } : {}) }
                    : { action: 'apply', ...(draft.kind === 'decision' ? { perspective: perspective || null } : {}) },
                )
              }
            >
              적용
            </button>
            <button
              type="button"
              className="action"
              disabled={busy || blocked}
              onClick={() =>
                void send({
                  action: 'apply',
                  edit: true,
                  content,
                  owner_email: owner,
                  due_date: due || null,
                  ...(draft.kind === 'decision' ? { perspective: perspective || null } : {}),
                  ...(needsAgenda ? { agenda_id: target } : {}),
                })
              }
            >
              수정 후 적용
            </button>
            <button
              type="button"
              className="action secondary"
              disabled={busy}
              onClick={() => void send({ action: 'discard' })}
            >
              버리기
            </button>
          </div>
          {notice ? <p>{notice}</p> : null}
        </>
      ) : (
        <p>
          {draft.content}
          {draft.kind === 'action' && draft.owner_name ? ` · ${draft.owner_name}` : ''}
          {draft.kind === 'action' && draft.due_date ? ` · ${draft.due_date}` : ''}
        </p>
      )}
    </div>
  )
}

function DecisionForm({
  value,
  perspective,
  busy,
  onChange,
  onPerspective,
  onSubmit,
  onCancel,
}: {
  value: string
  perspective: string
  busy: boolean
  onChange: (value: string) => void
  onPerspective: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  return (
    <form className="meeting-form" onSubmit={onSubmit}>
      <label>
        내용
        <textarea value={value} onChange={(event) => onChange(event.target.value)} required />
      </label>
      <PerspectiveChips value={perspective} onChange={onPerspective} />
      <div className="meeting-actions">
        <button type="submit" className="action" disabled={busy}>
          저장
        </button>
        <button type="button" className="action secondary" onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}

function ActionForm({
  people,
  task,
  owner,
  due,
  busy,
  onTask,
  onOwner,
  onDue,
  onSubmit,
  onCancel,
}: {
  people: ListedMember[]
  task: string
  owner: string
  due: string
  busy: boolean
  onTask: (value: string) => void
  onOwner: (value: string) => void
  onDue: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  return (
    <form className="meeting-form" onSubmit={onSubmit}>
      <label>
        내용
        <textarea value={task} onChange={(event) => onTask(event.target.value)} required />
      </label>
      <label>
        담당
        <select value={owner} onChange={(event) => onOwner(event.target.value)} required>
          <option value="">선택</option>
          {people.map((person) => (
            <option key={person.email} value={person.email}>
              {person.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        기한
        <input type="date" value={due} onChange={(event) => onDue(event.target.value)} />
      </label>
      <div className="meeting-actions">
        <button type="submit" className="action" disabled={busy}>
          저장
        </button>
        <button type="button" className="action secondary" onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}

type RecordingSegment = {
  id: string
  seq: number
  agenda_id: string | null
  agenda_title: string | null
  started_at: string
  duration_sec: number
}

type RecordingInfo = {
  recording: boolean
  state?: string
  current_agenda_id?: string | null
  total_sec?: number
  segments?: RecordingSegment[]
}

type PendingSegment = {
  id: string
  blob: Blob
  agendaId: string | null
  startedAt: string
  durationSec: number
  failed: boolean
}

type RecordingView = {
  currentId: string | null
  elapsed: string
  meter: ReactNode
  mark: ReactNode
  controls: ReactNode
  segments: ReactNode
  agendas: AgendaItem[]
  shownElapsed: (agendaId: string) => number
  selectAgenda: (id: string) => void
}

function clock(total: number) {
  const sec = Math.max(0, Math.floor(total))
  return `${Math.floor(sec / 60)}분 ${sec % 60}초`
}

function hms(total: number) {
  const sec = Math.max(0, Math.floor(total))
  return `${pad2(Math.floor(sec / 3600))}:${pad2(Math.floor((sec % 3600) / 60))}:${pad2(sec % 60)}`
}

function shortClock(total: number) {
  const sec = Math.max(0, Math.floor(total))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (h > 0) return `${pad2(h)}:${pad2(m)}:${pad2(s)}`
  return `${pad2(m)}:${pad2(s)}`
}

function Recording({
  meetingId,
  chair,
  live,
  children,
}: {
  meetingId: string
  chair: boolean
  live: boolean
  children: (view: RecordingView) => ReactNode
}) {
  const [info, setInfo] = useState<RecordingInfo | null>(null)
  const [agendas, setAgendas] = useState<AgendaItem[]>([])
  const [phase, setPhase] = useState<'idle' | 'recording' | 'paused'>('idle')
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [failed, setFailed] = useState(0)
  const [pending, setPending] = useState<PendingSegment[]>([])
  const [openSec, setOpenSec] = useState(0)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([])
  const [aiNotice, setAiNotice] = useState('')
  const [level, setLevel] = useState(0)
  const meterRef = useRef<number | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const audioUrlRef = useRef<string | null>(null)
  const phaseRef = useRef(phase)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null)
  const startedAtRef = useRef('')
  const originRef = useRef(0)
  const accumulatedRef = useRef(0)
  const agendaRef = useRef<string | null>(null)
  const queueRef = useRef<PendingSegment[]>([])
  const pumpingRef = useRef(false)
  const chainRef = useRef(Promise.resolve())
  const mountedRef = useRef(true)

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  async function reload() {
    const res = await fetch(`/api/meetings/${meetingId}/recordings`, { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as RecordingInfo
    if (!mountedRef.current) return
    setInfo(data)
    if (!agendaRef.current && data.current_agenda_id) {
      agendaRef.current = data.current_agenda_id
      setCurrentId(data.current_agenda_id)
    }
  }

  useEffect(() => {
    let cancelled = false
    const load = () => {
      void fetch(`/api/meetings/${meetingId}/recordings`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? ((await res.json()) as RecordingInfo) : null))
        .then((data) => {
          if (cancelled || !data) return
          setInfo(data)
          if (!agendaRef.current && data.current_agenda_id) {
            agendaRef.current = data.current_agenda_id
            setCurrentId(data.current_agenda_id)
          }
        })
        .catch(() => {})
      if (chair) {
        void fetch(`/api/meetings/${meetingId}/transcripts`, { cache: 'no-store' })
          .then(async (res) => (res.ok ? ((await res.json()) as { items: TranscriptItem[] }) : null))
          .then((data) => {
            if (cancelled || !data) return
            setTranscripts(data.items)
          })
          .catch(() => {})
      }
    }
    load()
    const timer = window.setInterval(load, 5000)
    if (chair && live) {
      void fetch(`/api/meetings/${meetingId}/agendas`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? ((await res.json()) as AgendaItem[]) : []))
        .then((rows) => {
          if (!cancelled) setAgendas(rows)
        })
        .catch(() => {})
    }
    const retry = window.setInterval(() => {
      if (queueRef.current.some((item) => item.failed)) void pump()
    }, 5000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.clearInterval(retry)
    }
  }, [meetingId, chair, live])

  useEffect(() => {
    if (phase !== 'recording') return
    const timer = window.setInterval(() => {
      setOpenSec(Math.round(elapsedMs() / 1000))
      if (elapsedMs() >= 10 * 60 * 1000) void run(() => rotate())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [phase])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && phaseRef.current !== 'idle') void lockScreen()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  useEffect(() => {
    const id = meetingId
    return () => {
      if (phaseRef.current !== 'idle') void stopSession(id)
    }
  }, [meetingId])

  useEffect(() => {
    if (live || phaseRef.current === 'idle') return
    void stopSession(meetingId)
  }, [live, meetingId])

  function elapsedMs() {
    const running = phaseRef.current === 'recording' ? Date.now() - originRef.current : 0
    return accumulatedRef.current + running
  }

  function run(task: () => Promise<void>) {
    const next = chainRef.current.then(task, task)
    chainRef.current = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  async function postState(id: string, state: 'recording' | 'paused' | 'idle') {
    await fetch(`/api/meetings/${id}/recording`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }),
    })
  }

  async function lockScreen() {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> }
    }
    if (!nav.wakeLock) return
    try {
      wakeRef.current = await nav.wakeLock.request('screen')
    } catch {
      wakeRef.current = null
    }
  }

  function beginRecorder(stream: MediaStream) {
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm'
    const recorder = new MediaRecorder(stream, { mimeType: mime })
    const chunks: Blob[] = []
    recorderChunks.set(recorder, chunks)
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    recorder.start()
    recorderRef.current = recorder
    startedAtRef.current = new Date().toISOString()
    originRef.current = Date.now()
    accumulatedRef.current = 0
    setOpenSec(0)
  }

  function stopRecorder(recorder: MediaRecorder) {
    const chunks = recorderChunks.get(recorder) ?? []
    return new Promise<Blob>((resolve) => {
      const finish = () => resolve(new Blob(chunks, { type: 'audio/webm' }))
      recorder.onstop = finish
      if (recorder.state === 'inactive') finish()
      else recorder.stop()
    })
  }

  function startMeter(stream: MediaStream) {
    stopMeter()
    const ctx = new AudioContext()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    ctx.createMediaStreamSource(stream).connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)
    void ctx.resume()
    audioCtxRef.current = ctx
    meterRef.current = window.setInterval(() => {
      analyser.getByteTimeDomainData(samples)
      let peak = 0
      for (let index = 0; index < samples.length; index += 1) {
        peak = Math.max(peak, Math.abs(samples[index] - 128) / 128)
      }
      if (mountedRef.current) setLevel(Math.min(1, peak))
    }, 120)
  }

  function stopMeter() {
    if (meterRef.current !== null) window.clearInterval(meterRef.current)
    meterRef.current = null
    void audioCtxRef.current?.close()
    audioCtxRef.current = null
    setLevel(0)
  }

  async function upload(item: PendingSegment) {
    const body = new FormData()
    body.set('id', item.id)
    body.set('agenda_id', item.agendaId ?? '')
    body.set('started_at', item.startedAt)
    body.set('duration_sec', String(item.durationSec))
    body.set('file', new File([item.blob], `${item.id}.webm`, { type: 'audio/webm' }))
    const res = await fetch(`/api/meetings/${meetingId}/recordings`, {
      method: 'POST',
      cache: 'no-store',
      body,
    })
    return res.ok
  }

  async function pump() {
    if (pumpingRef.current) return
    pumpingRef.current = true
    try {
      while (queueRef.current.length > 0) {
        const item = queueRef.current[0]
        const ok = await upload(item)
        if (!ok) {
          item.failed = true
          publishQueue()
          break
        }
        queueRef.current.shift()
        publishQueue()
        await reload()
      }
    } finally {
      pumpingRef.current = false
    }
  }

  async function cut(agendaId: string | null) {
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') return
    if (phaseRef.current === 'recording') accumulatedRef.current += Date.now() - originRef.current
    const durationSec = Math.max(0, Math.round(accumulatedRef.current / 1000))
    const startedAt = startedAtRef.current
    const blob = await stopRecorder(recorder)
    recorderRef.current = null
    accumulatedRef.current = 0
    if (blob.size === 0) return
    queueRef.current.push({
      id: crypto.randomUUID(),
      blob,
      agendaId,
      startedAt,
      durationSec,
      failed: false,
    })
    publishQueue()
    void pump()
  }

  async function rotate() {
    if (phaseRef.current !== 'recording') return
    const agendaId = agendaRef.current
    await cut(agendaId)
    if (phaseRef.current === 'recording' && streamRef.current) beginRecorder(streamRef.current)
  }

  async function stopSession(id: string) {
    if (phaseRef.current === 'recording') accumulatedRef.current += Date.now() - originRef.current
    const agendaId = agendaRef.current
    phaseRef.current = 'idle'
    if (mountedRef.current) setPhase('idle')
    await cut(agendaId)
    stopMeter()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    try {
      await wakeRef.current?.release()
    } catch {
      wakeRef.current = null
    }
    wakeRef.current = null
    await postState(id, 'idle')
    await reload()
  }

  async function start() {
    if (phaseRef.current === 'paused') {
      if (recorderRef.current && recorderRef.current.state === 'paused') {
        originRef.current = Date.now()
        recorderRef.current.resume()
      } else if (streamRef.current) {
        beginRecorder(streamRef.current)
      }
      phaseRef.current = 'recording'
      setPhase('recording')
      await lockScreen()
      await postState(meetingId, 'recording')
      await reload()
      return
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    streamRef.current = stream
    startMeter(stream)
    beginRecorder(stream)
    phaseRef.current = 'recording'
    setPhase('recording')
    await lockScreen()
    await postState(meetingId, 'recording')
    await reload()
  }

  async function pause() {
    const recorder = recorderRef.current
    if (!recorder || recorder.state !== 'recording') return
    accumulatedRef.current += Date.now() - originRef.current
    recorder.pause()
    phaseRef.current = 'paused'
    setPhase('paused')
    await postState(meetingId, 'paused')
    await reload()
  }

  async function selectAgenda(id: string) {
    if (agendaRef.current === id) return
    const previous = agendaRef.current
    const was = phaseRef.current
    if (was !== 'idle') await cut(previous)
    agendaRef.current = id
    setCurrentId(id)
    if (was === 'recording' && streamRef.current) beginRecorder(streamRef.current)
    await fetch(`/api/meetings/${meetingId}/current-agenda`, {
      method: 'PUT',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agenda_id: id }),
    })
    await reload()
  }

  async function retryTranscript(recordingId: string) {
    setAiNotice('')
    const res = await fetch(`/api/meetings/${meetingId}/recordings/${recordingId}/transcribe`, {
      method: 'POST',
      cache: 'no-store',
    })
    if (!res.ok) setAiNotice(await failureNotice(res))
    const next = await fetch(`/api/meetings/${meetingId}/transcripts`, { cache: 'no-store' })
    if (!next.ok) return
    const data = (await next.json()) as { items: TranscriptItem[] }
    setTranscripts(data.items)
  }

  async function play(id: string) {
    const res = await fetch(`/api/meetings/${meetingId}/recordings/${id}`, { cache: 'no-store' })
    if (!res.ok) return
    const raw = await res.blob()
    const url = URL.createObjectURL(raw.type === 'audio/webm' ? raw : new Blob([raw], { type: 'audio/webm' }))
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    audioUrlRef.current = url
    setAudioUrl(url)
    setPlaying(id)
  }

  async function download(segment: RecordingSegment) {
    const res = await fetch(`/api/meetings/${meetingId}/recordings/${segment.id}?download=1`, {
      cache: 'no-store',
    })
    if (!res.ok) return
    const url = URL.createObjectURL(await res.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = `${segment.seq}.webm`
    link.click()
    URL.revokeObjectURL(url)
  }

  function publishQueue() {
    if (!mountedRef.current) return
    setPending(queueRef.current.slice())
    setFailed(queueRef.current.filter((row) => row.failed).length)
  }

  function shownElapsed(agendaId: string) {
    const saved = (info?.segments ?? [])
      .filter((segment) => segment.agenda_id === agendaId)
      .reduce((sum, segment) => sum + segment.duration_sec, 0)
    const waiting = pending
      .filter((segment) => segment.agendaId === agendaId)
      .reduce((sum, segment) => sum + segment.durationSec, 0)
    const open = currentId === agendaId && phase !== 'idle' ? openSec : 0
    return saved + waiting + open
  }

  const serverBusy = info?.state === 'recording' || info?.state === 'paused'
  const pieces = (info?.segments?.length ?? 0) + pending.length

  return children({
    currentId,
    agendas,
    elapsed: hms((info?.total_sec ?? 0) + (phase !== 'idle' ? openSec : 0)),
    shownElapsed,
    selectAgenda: (id) => void run(() => selectAgenda(id)),
    meter:
      phase !== 'idle' ? (
        <div className="mic-level" aria-hidden="true">
          <span style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
      ) : null,
    mark: info?.recording || phase !== 'idle' ? <span className="recording-live">● 녹음 중</span> : null,
    controls: (
      <div className="room-rec">
        <div className="meeting-actions">
          {phase !== 'recording' ? (
            <button type="button" className="action" onClick={() => void run(start)}>
              시작
            </button>
          ) : (
            <button type="button" className="action" onClick={() => void run(pause)}>
              일시정지
            </button>
          )}
          {phase !== 'idle' || serverBusy ? (
            <button type="button" className="action secondary" onClick={() => void run(() => stopSession(meetingId))}>
              종료
            </button>
          ) : null}
        </div>
        <p>조각 {pieces}개</p>
        {failed > 0 ? <p>업로드 실패 {failed}</p> : null}
      </div>
    ),
    segments:
      chair && info?.segments && (live || info.segments.length > 0) ? (
        <details className="rec-fold">
          <summary>
            녹음 파일 {info.segments.length}개 (총 {clock(info.total_sec ?? 0)})
          </summary>
          <div className="agendas">
          {aiNotice ? <p>{aiNotice}</p> : null}
          {info.segments.map((segment) => (
            <article className="agenda" key={segment.id}>
              <p>
                {segment.seq} · {segment.agenda_title} · {clock(segment.duration_sec)}
              </p>
              <div className="meeting-actions">
                <button type="button" className="action secondary" onClick={() => void play(segment.id)}>
                  재생
                </button>
                <button type="button" className="action secondary" onClick={() => void download(segment)}>
                  내려받기
                </button>
                {transcripts.some((item) => item.recording_id === segment.id && item.retry) ? (
                  <button type="button" className="action secondary" onClick={() => void retryTranscript(segment.id)}>
                    다시 받아쓰기
                  </button>
                ) : null}
              </div>
              {transcripts.map((item) => {
                if (item.recording_id !== segment.id) return null
                const failure = segmentFailure(item)
                return failure ? <p key={item.recording_id}>{failure}</p> : null
              })}
              {playing === segment.id && audioUrl ? <audio controls src={audioUrl} /> : null}
            </article>
          ))}
          </div>
        </details>
      ) : null,
  })
}

type VoteChoice = 'yes' | 'abstain' | 'no'
type VoteItem = {
  id: string
  agenda_id: string
  statement: string
  mode: 'live' | 'post'
  anonymous: number
  status: 'open' | 'closed'
  deadline: string | null
  outcome: 'passed' | 'rejected' | 'parked' | null
  responded: number
  total: number
  mine: VoteChoice | null
  yes?: number
  abstain?: number
  no?: number
  ballots?: { name: string; choice: VoteChoice }[]
}

const voteChoiceLabel: Record<VoteChoice, string> = { yes: '찬성', abstain: '보류', no: '반대' }
const voteModeLabel = { live: '회의 중', post: '회의 후' }
const voteOutcomeLabel = { passed: '가결', rejected: '부결', parked: '보류' }

function voteDeadlineDefault() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(Date.now() + 72 * 3600000))
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${pick('year')}-${pick('month')}-${pick('day')}T${pick('hour')}:${pick('minute')}`
}

function VoteCreate({ meetingId, agendaId, onDone }: { meetingId: string; agendaId: string; onDone: () => void }) {
  const [statement, setStatement] = useState('')
  const [mode, setMode] = useState<'live' | 'post'>('live')
  const [deadline, setDeadline] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [busy, setBusy] = useState(false)

  function chooseMode(next: 'live' | 'post') {
    setMode(next)
    if (next === 'post' && !deadline) setDeadline(voteDeadlineDefault())
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/votes`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agenda_id: agendaId,
          statement,
          mode,
          anonymous: anonymous ? 1 : 0,
          deadline: mode === 'post' ? deadline : null,
        }),
      })
      if (!res.ok) return
      setStatement('')
      setAnonymous(false)
      onDone()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="vote-card" onSubmit={(event) => void start(event)}>
      <h3>결론 투표</h3>
      <label>
        결론 문장
        <textarea value={statement} onChange={(event) => setStatement(event.target.value)} required />
      </label>
      <label>
        방식
        <select value={mode} onChange={(event) => chooseMode(event.target.value === 'post' ? 'post' : 'live')}>
          <option value="live">회의 중</option>
          <option value="post">회의 후</option>
        </select>
      </label>
      {mode === 'post' ? (
        <label>
          마감 시각
          <input type="datetime-local" value={deadline} onChange={(event) => setDeadline(event.target.value)} required />
        </label>
      ) : null}
      <label className="vote-check">
        <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
        무기명
      </label>
      <div className="vote-actions">
        <button type="submit" className="action" disabled={busy}>
          시작
        </button>
      </div>
    </form>
  )
}

function VoteCard({
  meetingId,
  vote,
  chair,
  marked,
  onDone,
  onParked,
}: {
  meetingId: string
  vote: VoteItem
  chair: boolean
  marked?: boolean
  onDone: () => void
  onParked: () => void
}) {
  const [perspective, setPerspective] = useState('')
  const [busy, setBusy] = useState(false)
  const closed = vote.status === 'closed'

  async function send(path: string, body: unknown) {
    setBusy(true)
    try {
      const res = await fetch(path, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) return
      onDone()
      if (body && typeof body === 'object' && 'outcome' in body && (body as { outcome?: string }).outcome === 'parked') onParked()
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className={marked ? 'vote-card vote-live' : 'vote-card'}>
      <h3>{vote.statement}</h3>
      <p>
        {voteModeLabel[vote.mode]}
        {vote.anonymous === 1 ? ' · 무기명' : ''}
        {vote.mode === 'post' && vote.deadline ? ` · 마감 ${vote.deadline.replace('T', ' ')}` : ''}
      </p>
      <p className="num">
        응답 {formatGrouped(vote.responded)}/{formatGrouped(vote.total)}
      </p>
      {closed ? (
        <p className="num">
          찬성 {formatGrouped(vote.yes ?? 0)} · 보류 {formatGrouped(vote.abstain ?? 0)} · 반대 {formatGrouped(vote.no ?? 0)}
        </p>
      ) : (
        <div className="vote-actions">
          {(['yes', 'abstain', 'no'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              className={vote.mine === choice ? 'action' : 'action secondary'}
              aria-pressed={vote.mine === choice}
              disabled={busy}
              onClick={() => void send(`/api/meetings/${meetingId}/votes/${vote.id}/ballot`, { choice })}
            >
              {voteChoiceLabel[choice]}
            </button>
          ))}
        </div>
      )}
      {chair && closed && vote.anonymous !== 1 && vote.ballots ? (
        <div>
          {vote.ballots.map((row, index) => (
            <p key={`${row.name}-${row.choice}-${index}`}>
              {row.name} · {voteChoiceLabel[row.choice]}
            </p>
          ))}
        </div>
      ) : null}
      {chair && !closed && vote.mode === 'live' ? (
        <div className="vote-actions">
          <button
            type="button"
            className="action secondary"
            disabled={busy}
            onClick={() => void send(`/api/meetings/${meetingId}/votes/${vote.id}/close`, {})}
          >
            마감
          </button>
        </div>
      ) : null}
      {chair && closed && !vote.outcome ? (
        <div className="vote-settle">
          <PerspectiveChips value={perspective} onChange={setPerspective} />
          <div className="vote-actions">
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() =>
                void send(`/api/meetings/${meetingId}/votes/${vote.id}/outcome`, {
                  outcome: 'passed',
                  perspective: perspective || null,
                })
              }
            >
              가결 → 결정으로 저장
            </button>
            <button
              type="button"
              className="action secondary"
              disabled={busy}
              onClick={() => void send(`/api/meetings/${meetingId}/votes/${vote.id}/outcome`, { outcome: 'rejected' })}
            >
              부결
            </button>
            <button
              type="button"
              className="action secondary"
              disabled={busy}
              onClick={() => void send(`/api/meetings/${meetingId}/votes/${vote.id}/outcome`, { outcome: 'parked' })}
            >
              보류함으로
            </button>
          </div>
        </div>
      ) : null}
    </article>
  )
}

function VoteLog({ meetingId, agendaId, tick }: { meetingId: string; agendaId: string; tick: number }) {
  const [votes, setVotes] = useState<VoteItem[]>([])

  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/votes`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { votes: VoteItem[] }) : null))
      .then((data) => {
        if (!cancelled) setVotes((data?.votes ?? []).filter((vote) => vote.agenda_id === agendaId))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [meetingId, agendaId, tick])

  if (votes.length === 0) return null
  return (
    <div>
      <p className="minute-label">투표 기록</p>
      {votes.map((vote) => (
        <article key={vote.id} className="vote-card">
          <p>{vote.statement}</p>
          <p>방식 {voteModeLabel[vote.mode]}</p>
          <p>
            결과{' '}
            {vote.status === 'closed'
              ? `찬성 ${formatGrouped(vote.yes ?? 0)} · 보류 ${formatGrouped(vote.abstain ?? 0)} · 반대 ${formatGrouped(vote.no ?? 0)}`
              : '진행 중'}
          </p>
          <p>처리 {vote.outcome ? voteOutcomeLabel[vote.outcome] : '—'}</p>
        </article>
      ))}
    </div>
  )
}

type SpeakQueueItem = { id: string; name: string | null; created_at: string; mine: number }
type SpeakData = {
  limit_sec: number | null
  can_request: number
  speaking: { id: string; name: string | null; started_at: string } | null
  queue: SpeakQueueItem[]
  mine: { id: string; place: number } | null
}

function stampSeconds(stamp: string, now: number) {
  const parsed = Date.parse(stamp.includes('T') ? stamp : `${stamp.replace(' ', 'T')}Z`)
  if (Number.isNaN(parsed)) return 0
  return Math.max(0, Math.floor((now - parsed) / 1000))
}

function SpeakButton({
  meetingId,
  data,
  onDone,
}: {
  meetingId: string
  data: SpeakData
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  async function send(method: 'POST' | 'DELETE') {
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/speak`, { method, cache: 'no-store' })
      if (res.ok) onDone()
    } finally {
      setBusy(false)
    }
  }
  if (data.mine) {
    return (
      <div className="speak-member">
        <button type="button" className="action secondary" disabled={busy} onClick={() => void send('DELETE')}>
          요청 취소
        </button>
        <p>대기 {formatGrouped(data.mine.place)}번째</p>
      </div>
    )
  }
  if (!data.can_request) return null
  return (
    <button type="button" className="action speak-member" disabled={busy} onClick={() => void send('POST')}>
      ✋ 발언 요청
    </button>
  )
}

function SpeakQueue({
  meetingId,
  data,
  now,
  onDone,
}: {
  meetingId: string
  data: SpeakData
  now: number
  onDone: () => void
}) {
  const [minutes, setMinutes] = useState(data.limit_sec ? String(Math.round(data.limit_sec / 60)) : '')
  const [busy, setBusy] = useState(false)

  async function act(id: string, action: 'start' | 'done' | 'skip') {
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/speak/${id}`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (res.ok) onDone()
    } finally {
      setBusy(false)
    }
  }

  async function saveLimit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/speak/limit`, {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes: minutes.trim() === '' ? null : Number(minutes) }),
      })
      if (res.ok) onDone()
    } finally {
      setBusy(false)
    }
  }

  const speaking = data.speaking

  return (
    <div className="speak-queue">
      <p className="minute-label">발언 대기열</p>
      {data.queue.length === 0 ? <p className="empty-note">대기 중인 발언이 없습니다</p> : null}
      {data.queue.map((item) => (
        <div key={item.id}>
          <p>
            {item.name ?? '—'} · <span className="num">{shortClock(stampSeconds(item.created_at, now))}</span>
          </p>
          <div className="meeting-actions">
            <button type="button" className="action" disabled={busy} onClick={() => void act(item.id, 'start')}>
              발언 시작
            </button>
            <button type="button" className="action secondary" disabled={busy} onClick={() => void act(item.id, 'skip')}>
              건너뛰기
            </button>
          </div>
        </div>
      ))}
      {speaking ? (
        <button type="button" className="action" disabled={busy} onClick={() => void act(speaking.id, 'done')}>
          완료
        </button>
      ) : null}
      <form className="meeting-form" onSubmit={(event) => void saveLimit(event)}>
        <label>
          1인당 발언 시간(분)
          <input
            aria-label="1인당 발언 시간"
            type="number"
            min={1}
            step={1}
            value={minutes}
            placeholder="제한 없음"
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <div className="meeting-actions">
          <button type="submit" className="action secondary" disabled={busy}>
            저장
          </button>
        </div>
      </form>
    </div>
  )
}

function SpeakLog({ meetingId }: { meetingId: string }) {
  const [rows, setRows] = useState<{ name: string | null; count: number; seconds: number }[] | null>(null)
  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/speak-log`, { cache: 'no-store' })
      .then(async (res) =>
        res.ok ? ((await res.json()) as { members: { name: string | null; count: number; seconds: number }[] }) : null,
      )
      .then((data) => {
        if (!cancelled) setRows(data?.members ?? [])
      })
      .catch(() => {
        if (!cancelled) setRows([])
      })
    return () => {
      cancelled = true
    }
  }, [meetingId])
  return (
    <section className="room-card">
      <h3>발언 기록</h3>
      {!rows || rows.length === 0 ? <p className="empty-note">아직 데이터가 없습니다</p> : null}
      {rows?.map((row) => (
        <p key={row.name ?? '—'}>
          {row.name ?? '—'} · {formatGrouped(row.count)}회 · <span className="num">{shortClock(row.seconds)}</span>
        </p>
      ))}
    </section>
  )
}

function MeetingRoom({
  detail,
  chair,
  theme,
  onTheme,
  face,
  onFace,
  rec,
  onBack,
  onEdit,
  onRemove,
  onStatus,
  onRespond,
  focusAgenda,
  onFocusUsed,
}: {
  detail: MeetingDetail
  chair: boolean
  theme: ThemeName
  onTheme: (theme: ThemeName) => void
  face: 'workspace' | 'overview' | 'eval'
  onFace: (face: 'workspace' | 'overview' | 'eval') => void
  rec: RecordingView
  onBack: () => void
  onEdit: () => void
  onRemove: () => void
  onStatus: (status: string) => void
  onRespond: (response: 'yes' | 'no') => void
  focusAgenda?: string | null
  onFocusUsed?: () => void
}) {
  const [more, setMore] = useState(false)
  const [picked, setPicked] = useState('')
  const [pane, setPane] = useState<'slides' | 'comments' | 'record' | 'drafts'>('slides')
  const [rail, setRail] = useState<AgendaItem[]>([])
  const [railTick, setRailTick] = useState(0)
  const [votes, setVotes] = useState<VoteItem[]>([])
  const [voteTick, setVoteTick] = useState(0)
  const [speak, setSpeak] = useState<SpeakData | null>(null)
  const [speakTick, setSpeakTick] = useState(0)
  const [speakNow, setSpeakNow] = useState(() => Date.now())
  const pickedTouched = useRef(false)
  const ordered = [...rail].sort((a, b) => a.order_no - b.order_no)
  const active = ordered.filter((item) => item.status !== 'parked')
  const parked = ordered.filter((item) => item.status === 'parked')

  useEffect(() => {
    pickedTouched.current = false
    setPicked('')
    setRail([])
    setPane('slides')
    setMore(false)
  }, [detail.id])

  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${detail.id}/agendas`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as AgendaItem[]) : []))
      .then((rows) => {
        if (!cancelled) setRail(rows)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [detail.id, railTick])

  useEffect(() => {
    let cancelled = false
    const load = () => {
      fetch(`/api/meetings/${detail.id}/votes`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? ((await res.json()) as { votes: VoteItem[] }) : null))
        .then((data) => {
          if (!cancelled && data) setVotes(data.votes)
        })
        .catch(() => {})
    }
    load()
    const timer = window.setInterval(load, 10000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [detail.id, voteTick])

  useEffect(() => {
    if (pickedTouched.current) return
    if (focusAgenda && rail.some((item) => item.id === focusAgenda)) {
      pickedTouched.current = true
      setPicked(focusAgenda)
      onFocusUsed?.()
      return
    }
    if (rec.currentId && rail.some((item) => item.id === rec.currentId)) setPicked(rec.currentId)
  }, [rec.currentId, rail, focusAgenda])

  function choose(id: string) {
    pickedTouched.current = true
    setPicked(id)
  }

  async function park(id: string) {
    const res = await fetch(`/api/meetings/${detail.id}/agendas/${id}/status`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'parked' }),
    })
    if (res.ok) setRailTick((value) => value + 1)
  }

  function railButton(item: AgendaItem) {
    const on = picked === item.id
    const now = rec.currentId === item.id
    const elapsed = rec.shownElapsed(item.id)
    const pct = item.minutes > 0 ? Math.min(100, (elapsed / (item.minutes * 60)) * 100) : 0
    return (
      <button
        key={item.id}
        type="button"
        className={`rail-item${on ? ' is-on' : ''}${now ? ' is-current' : ''}`}
        onClick={() => choose(item.id)}
      >
        <span>
          {item.status === 'done' ? '✓ ' : ''}
          {item.title}
        </span>
        {now ? (
          <>
            <span className="rail-time">
              {shortClock(elapsed)} / {shortClock(item.minutes * 60)}
            </span>
            <span className="rail-track">
              <span style={{ width: `${pct}%` }} />
            </span>
          </>
        ) : null}
      </button>
    )
  }

  const liveCards = votes.filter((vote) => vote.mode === 'live' && (vote.status === 'open' || !vote.outcome))
  const postCards = votes.filter((vote) => vote.mode === 'post' && (vote.status === 'open' || !vote.outcome))
  const refreshVotes = () => setVoteTick((value) => value + 1)
  const refreshSpeak = () => setSpeakTick((value) => value + 1)
  const spoken = speak?.speaking ?? null
  const spokenFor = spoken ? stampSeconds(spoken.started_at, speakNow) : 0
  const speakOver = speak?.limit_sec != null && spokenFor > speak.limit_sec

  useEffect(() => {
    let cancelled = false
    const load = () => {
      fetch(`/api/meetings/${detail.id}/speak`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? ((await res.json()) as SpeakData) : null))
        .then((data) => {
          if (!cancelled && data) {
            setSpeak(data)
            setSpeakNow(Date.now())
          }
        })
        .catch(() => {})
    }
    load()
    if (detail.status !== 'live') {
      return () => {
        cancelled = true
      }
    }
    const timer = window.setInterval(load, 5000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [detail.id, detail.status, speakTick])

  useEffect(() => {
    if (!spoken) return
    const timer = window.setInterval(() => setSpeakNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [spoken?.id])

  return (
    <div className="room">
      {spoken ? (
        <p className={speakOver ? 'speak-banner is-over' : 'speak-banner'}>
          지금 발언: {spoken.name ?? '—'} · <span className="num">{shortClock(spokenFor)}</span>
        </p>
      ) : null}
      {!chair && detail.status === 'live' && speak && (speak.can_request || speak.mine) ? (
        <div className="speak-phone">
          <SpeakButton meetingId={detail.id} data={speak} onDone={refreshSpeak} />
        </div>
      ) : null}
      {liveCards.length > 0 ? (
        <div className="vote-phone">
          {liveCards.map((vote) => (
            <VoteCard
              key={vote.id}
              meetingId={detail.id}
              vote={vote}
              chair={chair}
              onDone={refreshVotes}
              onParked={() => setRailTick((value) => value + 1)}
            />
          ))}
        </div>
      ) : null}
      <header className="room-bar">
        <button type="button" className="action secondary" onClick={onBack}>
          ← 목록
        </button>
        {detail.status === 'live' ? <span className="live-pip">● LIVE</span> : null}
        <h2>
          제{detail.round}차 {detail.title}
        </h2>
        {detail.status === 'live' ? <span className="room-clock">{rec.elapsed}</span> : null}
        {rec.mark || rec.meter ? (
          <span className="room-meter">
            {rec.mark}
            {rec.meter}
          </span>
        ) : null}
        <span className="room-attend">
          참석 {detail.yes_count}/{detail.total}
        </span>
        {chair ? (
          <div className="room-more">
            <button
              type="button"
              className="room-more-btn"
              aria-expanded={more}
              aria-label="회의 메뉴"
              onClick={() => setMore((value) => !value)}
            >
              ⋯
            </button>
            {more ? (
              <>
                <button type="button" className="room-backdrop" aria-label="닫기" onClick={() => setMore(false)} />
                <div className="room-menu">
                  {(['scheduled', 'live', 'ended'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      className={detail.status === status ? 'action' : 'action secondary'}
                      onClick={() => {
                        setMore(false)
                        onStatus(status)
                      }}
                    >
                      {statusLabel[status]}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="action secondary"
                    onClick={() => {
                      setMore(false)
                      onEdit()
                    }}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    className="action secondary"
                    onClick={() => {
                      setMore(false)
                      onRemove()
                    }}
                  >
                    삭제
                  </button>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
        <ThemeSwitch theme={theme} onTheme={onTheme} />
      </header>
      <div className="room-faces">
        <button type="button" aria-current={face === 'workspace' ? 'page' : undefined} onClick={() => onFace('workspace')}>
          워크스페이스
        </button>
        <button type="button" aria-current={face === 'overview' ? 'page' : undefined} onClick={() => onFace('overview')}>
          개요·안건 편집
        </button>
        <button type="button" aria-current={face === 'eval' ? 'page' : undefined} onClick={() => onFace('eval')}>
          평가
        </button>
      </div>
      {face === 'workspace' ? (
        <div className="room-grid">
          <aside className="room-rail">
            <button type="button" className={picked === '' ? 'rail-item is-on' : 'rail-item'} onClick={() => choose('')}>
              회의 전체
            </button>
            <button
              type="button"
              className={picked === 'past' ? 'rail-item is-on' : 'rail-item'}
              onClick={() => choose('past')}
            >
              지난 결정 점검
            </button>
            {active.map(railButton)}
            {parked.length > 0 ? <p className="rail-label">보류함</p> : null}
            {parked.map(railButton)}
            {chair && detail.status === 'live' && picked && picked !== 'past' && picked !== rec.currentId ? (
              <button type="button" className="action rail-set" onClick={() => rec.selectAgenda(picked)}>
                현재 안건으로 지정
              </button>
            ) : null}
          </aside>
          <Minutes meetingId={detail.id} chair={chair} voteTick={voteTick} onPark={(id) => void park(id)}>
            {(board) => {
              const reviewing = picked === 'past'
              const piece = picked && !reviewing ? board.piece(picked) : null
              const count = reviewing ? 0 : picked ? (piece?.count ?? 0) : board.wholeCount
              const topic = reviewing
                ? '지난 결정 점검'
                : picked
                  ? (rail.find((item) => item.id === picked)?.title ?? '')
                  : '회의 전체'
              return (
                <>
                  <section className="room-stage">
                    {postCards.map((vote) => (
                      <VoteCard
                        key={vote.id}
                        meetingId={detail.id}
                        vote={vote}
                        chair={chair}
                        onDone={refreshVotes}
                        onParked={() => setRailTick((value) => value + 1)}
                      />
                    ))}
                    <h3 className="room-topic">{topic}</h3>
                    {reviewing ? (
                      <PastReview meetingId={detail.id} chair={chair} />
                    ) : (
                    <>
                    <div className="room-panes">
                      <button
                        type="button"
                        aria-current={pane === 'slides' ? 'page' : undefined}
                        onClick={() => setPane('slides')}
                      >
                        발표 자료
                      </button>
                      <button
                        type="button"
                        aria-current={pane === 'comments' ? 'page' : undefined}
                        onClick={() => setPane('comments')}
                      >
                        사전 의견
                      </button>
                      <button
                        type="button"
                        aria-current={pane === 'record' ? 'page' : undefined}
                        onClick={() => setPane('record')}
                      >
                        회의록
                      </button>
                      <button
                        type="button"
                        aria-current={pane === 'drafts' ? 'page' : undefined}
                        onClick={() => setPane('drafts')}
                      >
                        AI 초안 ({count})
                      </button>
                    </div>
                    <div className="room-pane">
                      {pane === 'slides' ? <SlideFocus meetingId={detail.id} agendaId={picked} chair={chair} /> : null}
                      {pane === 'comments' ? (
                        picked ? (
                          <PreComments
                            meetingId={detail.id}
                            agendas={[{ id: picked, title: topic }]}
                            writable={detail.status === 'scheduled'}
                          />
                        ) : (
                          <p className="empty-note">안건을 선택하세요</p>
                        )
                      ) : null}
                      {pane === 'record' ? (picked ? piece?.record : null) : null}
                      {pane === 'drafts' ? (picked ? piece?.drafts : board.wholeDrafts) : null}
                    </div>
                    </>
                    )}
                  </section>
                  {chair && (detail.status === 'live' || (picked && !reviewing)) ? (
                    <aside className="room-side">
                      {detail.status === 'live' ? rec.controls : null}
                      {detail.status === 'live' && speak ? (
                        <SpeakQueue meetingId={detail.id} data={speak} now={speakNow} onDone={refreshSpeak} />
                      ) : null}
                      {picked && !reviewing ? piece?.quick : null}
                      {picked && !reviewing ? <VoteCreate meetingId={detail.id} agendaId={picked} onDone={refreshVotes} /> : null}
                      {liveCards.map((vote) => (
                        <VoteCard
                          key={vote.id}
                          marked
                          meetingId={detail.id}
                          vote={vote}
                          chair={chair}
                          onDone={refreshVotes}
                          onParked={() => setRailTick((value) => value + 1)}
                        />
                      ))}
                    </aside>
                  ) : (detail.status === 'live' && speak && (speak.can_request || speak.mine)) || liveCards.length > 0 ? (
                    <aside className="room-side vote-desk">
                      {detail.status === 'live' && speak ? (
                        <SpeakButton meetingId={detail.id} data={speak} onDone={refreshSpeak} />
                      ) : null}
                      {liveCards.map((vote) => (
                        <VoteCard
                          key={vote.id}
                          marked
                          meetingId={detail.id}
                          vote={vote}
                          chair={chair}
                          onDone={refreshVotes}
                          onParked={() => setRailTick((value) => value + 1)}
                        />
                      ))}
                    </aside>
                  ) : null}
                </>
              )
            }}
          </Minutes>
        </div>
      ) : null}
      {face === 'overview' ? (
        <div className="room-stack">
          <section className="room-card">
            <h3>회의 정보</h3>
            <p>일시 {meetingWhen(detail.starts_at)}</p>
            <p>장소 {detail.location || '—'}</p>
            <p>
              온라인 링크{' '}
              {detail.online_url ? <a href={detail.online_url}>{detail.online_url}</a> : '—'}
            </p>
            <p>설명 {detail.description || '—'}</p>
            <div className="meeting-actions">
              <button
                type="button"
                className={detail.mine === 'yes' ? 'action' : 'action secondary'}
                onClick={() => onRespond('yes')}
              >
                참석
              </button>
              <button
                type="button"
                className={detail.mine === 'no' ? 'action' : 'action secondary'}
                onClick={() => onRespond('no')}
              >
                불참
              </button>
            </div>
          </section>
          <section className="room-card">
            <h3>안건 목록</h3>
            <Agendas meetingId={detail.id} chair={chair} />
          </section>
          <section className="room-card">
            <h3>회의 정리</h3>
            <Minutes meetingId={detail.id} chair={chair} scope="wrap" voteTick={voteTick} />
          </section>
          {rec.segments ? <section className="room-card">{rec.segments}</section> : null}
          {chair && detail.status === 'ended' ? <SpeakLog meetingId={detail.id} /> : null}
        </div>
      ) : null}
      {face === 'eval' ? (
        <div className="room-stack">
          {detail.status === 'ended' ? (
            <Evaluation meetingId={detail.id} chair={chair} />
          ) : (
            <p className="pending">준비 중</p>
          )}
        </div>
      ) : null}
    </div>
  )
}

type TrackAction = {
  id: string
  meeting_id: string
  agenda_id: string
  task: string
  owner_email: string | null
  owner_name: string | null
  due_date: string | null
  status: string
  volunteered: number
  progress: number
  last_report: string | null
  round: number
  meeting_title: string
  agenda_title: string | null
  can_status: boolean
}

type TrackDecision = {
  id: string
  meeting_id: string
  agenda_id: string
  content: string
  created_at: string
  perspective: string | null
  round: number
  meeting_title: string
  agenda_title: string | null
}

type TrackData = {
  email: string
  chair: boolean
  actions: TrackAction[]
  decisions: TrackDecision[]
}

const actionStatuses = ['todo', 'doing', 'done', 'delayed'] as const

function daySpan(today: string, due: string) {
  const start = Date.parse(`${today}T00:00:00Z`)
  const end = Date.parse(`${due.slice(0, 10)}T00:00:00Z`)
  return Math.round((end - start) / 86400000)
}

function isOverdue(item: TrackAction, today: string) {
  return item.status !== 'done' && item.due_date != null && item.due_date.slice(0, 10) < today
}

function dueText(due: string | null, today: string) {
  if (!due) return '—'
  const days = daySpan(today, due)
  if (days < 0) return `${formatGrouped(-days)}일 지남`
  return `D-${formatGrouped(days)}`
}

function sourceText(round: number, agenda: string | null) {
  return `제${round}차 회의 › ${agenda ?? '—'}`
}

function TakeDecision({
  meetingId,
  decisionId,
  preset,
  onDone,
}: {
  meetingId: string
  decisionId: string
  preset: string
  onDone: () => Promise<void> | void
}) {
  const [open, setOpen] = useState(false)
  const [task, setTask] = useState(preset)
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/decisions/${decisionId}/volunteer`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task, due_date: due }),
      })
      if (!res.ok) return
      setOpen(false)
      setDue('')
      await onDone()
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="action secondary"
        onClick={() => {
          setTask(preset)
          setOpen(true)
        }}
      >
        제가 맡겠습니다
      </button>
    )
  }
  return (
    <form className="meeting-form" onSubmit={(event) => void submit(event)}>
      <label>
        할 일
        <textarea value={task} onChange={(event) => setTask(event.target.value)} required />
      </label>
      <label>
        기한
        <input type="date" value={due} onChange={(event) => setDue(event.target.value)} required />
      </label>
      <div className="meeting-actions">
        <button type="submit" className="action" disabled={busy}>
          등록
        </button>
        <button type="button" className="action secondary" onClick={() => setOpen(false)}>
          취소
        </button>
      </div>
    </form>
  )
}

function ClaimAction({
  meetingId,
  actionId,
  onDone,
}: {
  meetingId: string
  actionId: string
  onDone: () => Promise<void> | void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      className="action secondary"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void fetch(`/api/meetings/${meetingId}/action-items/${actionId}/volunteer`, {
          method: 'POST',
          cache: 'no-store',
        })
          .then(async (res) => {
            if (res.ok) await onDone()
          })
          .finally(() => setBusy(false))
      }}
    >
      제가 맡겠습니다
    </button>
  )
}

function ProgressReport({
  meetingId,
  actionId,
  onDone,
}: {
  meetingId: string
  actionId: string
  onDone: () => Promise<void> | void
}) {
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState(0)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const complete = progress === 100 ? window.confirm('상태를 완료로 바꿀까요?') : false
    setBusy(true)
    try {
      const res = await fetch(`/api/meetings/${meetingId}/action-items/${actionId}/updates`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ progress, note, complete }),
      })
      if (!res.ok) return
      setOpen(false)
      setNote('')
      setProgress(0)
      await onDone()
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button type="button" className="action secondary" onClick={() => setOpen(true)}>
        진행 보고
      </button>
    )
  }
  return (
    <form className="meeting-form" onSubmit={(event) => void submit(event)}>
      <label>
        진척률
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={progress}
          aria-label="진척률"
          onChange={(event) => setProgress(Number(event.target.value))}
        />
      </label>
      <p className="num">{formatGrouped(progress)}%</p>
      <label>
        한 줄 보고
        <input value={note} onChange={(event) => setNote(event.target.value)} required />
      </label>
      <div className="meeting-actions">
        <button type="submit" className="action" disabled={busy}>
          등록
        </button>
        <button type="button" className="action secondary" onClick={() => setOpen(false)}>
          취소
        </button>
      </div>
    </form>
  )
}

type ReportRow = { id: string; author_name: string | null; progress: number; note: string; created_at: string }

function ReportHistory({ meetingId, actionId }: { meetingId: string; actionId: string }) {
  const [rows, setRows] = useState<ReportRow[] | null>(null)
  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/action-items/${actionId}/updates`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { updates: ReportRow[] }) : null))
      .then((data) => {
        if (!cancelled) setRows(data?.updates ?? [])
      })
      .catch(() => {
        if (!cancelled) setRows([])
      })
    return () => {
      cancelled = true
    }
  }, [meetingId, actionId])
  if (!rows) return null
  if (rows.length === 0) return <p className="empty-note">보고 이력이 없습니다</p>
  return (
    <ul className="report-list">
      {rows.map((row) => (
        <li key={row.id}>
          <span className="num">{row.created_at.slice(0, 10)}</span>
          {` · ${row.author_name ?? '—'} · ${formatGrouped(row.progress)}% · ${row.note}`}
        </li>
      ))}
    </ul>
  )
}

type PastAction = {
  id: string
  meeting_id: string
  task: string
  owner_name: string | null
  due_date: string | null
  status: string
  progress: number
  round: number
  meeting_title: string
  agenda_title: string | null
  last_at: string | null
  last_note: string | null
  delayed: number
}

function PastReview({ meetingId, chair }: { meetingId: string; chair: boolean }) {
  const [rows, setRows] = useState<PastAction[] | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    fetch(`/api/meetings/${meetingId}/past-actions`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { actions: PastAction[] }) : null))
      .then((data) => {
        if (!cancelled) setRows(data?.actions ?? [])
      })
      .catch(() => {
        if (!cancelled) setRows([])
      })
    return () => {
      cancelled = true
    }
  }, [meetingId, tick])

  async function changeStatus(item: PastAction, next: string) {
    const res = await fetch(`/api/meetings/${item.meeting_id}/action-items/${item.id}/status`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    })
    if (res.ok) setTick((value) => value + 1)
  }

  if (!rows) return null
  if (rows.length === 0) return <p className="empty-note">아직 데이터가 없습니다</p>
  return (
    <div className="past-list">
      {rows.map((item) => (
        <article key={item.id} className="past-item">
          <p>{item.task}</p>
          <p>
            {item.owner_name ?? '—'} ·{' '}
            <span className={item.delayed ? 'is-late' : undefined}>{item.due_date ?? '—'}</span>
            {item.delayed ? <span className="is-late"> · 지연</span> : null}
            {` · 진척 ${formatGrouped(item.progress)}%`}
          </p>
          <p>
            {item.last_at
              ? `최근 보고 ${item.last_at.slice(0, 10)}${item.last_note ? ` · ${item.last_note}` : ''}`
              : '최근 보고 없음'}
          </p>
          <p className="meta">
            제{item.round}차 {item.meeting_title}
            {item.agenda_title ? ` · ${item.agenda_title}` : ''}
          </p>
          {chair ? (
            <select aria-label="상태" value={item.status} onChange={(event) => void changeStatus(item, event.target.value)}>
              {actionStatuses.map((value) => (
                <option key={value} value={value}>
                  {actionStatusLabel[value]}
                </option>
              ))}
            </select>
          ) : (
            <p>{actionStatusLabel[item.status] ?? item.status}</p>
          )}
        </article>
      ))}
    </div>
  )
}

function ExecutionBoard({
  chair,
  focusPerspective,
  onFocusUsed,
  onOpen,
}: {
  chair: boolean
  focusPerspective: string | null
  onFocusUsed: () => void
  onOpen: (meetingId: string, agendaId: string) => void
}) {
  const [data, setData] = useState<TrackData | null>(null)
  const [tab, setTab] = useState<'actions' | 'decisions'>(focusPerspective ? 'decisions' : 'actions')
  const [scope, setScope] = useState(chair ? 'all' : 'mine')
  const [status, setStatus] = useState('')
  const [owner, setOwner] = useState('')
  const [meeting, setMeeting] = useState('')
  const [perspective, setPerspective] = useState(focusPerspective ?? '')
  const [historyId, setHistoryId] = useState('')
  const [tick, setTick] = useState(0)
  const today = seoulDay()

  useEffect(() => {
    if (!focusPerspective) return
    setTab('decisions')
    setPerspective(focusPerspective)
    onFocusUsed()
  }, [focusPerspective])

  useEffect(() => {
    let cancelled = false
    fetch('/api/execution', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as TrackData) : null))
      .then((payload) => {
        if (!cancelled && payload) setData(payload)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [tick])

  function refresh() {
    setTick((value) => value + 1)
  }

  async function changeStatus(item: TrackAction, next: string) {
    const res = await fetch(`/api/meetings/${item.meeting_id}/action-items/${item.id}/status`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    })
    if (!res.ok) return
    setData((current) =>
      current
        ? {
            ...current,
            actions: current.actions.map((row) => (row.id === item.id ? { ...row, status: next } : row)),
          }
        : current,
    )
  }

  const actions = data?.actions ?? []
  const decisions = data?.decisions ?? []
  const email = data?.email ?? ''
  const total = actions.length
  const done = actions.filter((item) => item.status === 'done').length
  const doing = actions.filter((item) => item.status === 'doing').length
  const todo = actions.filter((item) => item.status === 'todo').length
  const delayed = actions.filter((item) => isOverdue(item, today)).length
  const rate = total > 0 ? Math.round((done / total) * 100) : null
  const owners = [...new Map(actions.map((item) => [item.owner_email ?? '', item.owner_name ?? '—'])).entries()]
  const meetings = [
    ...new Map(actions.map((item) => [item.meeting_id, `제${item.round}차 ${item.meeting_title}`])).entries(),
  ]
  const shownDecisions = decisions.filter((item) => (perspective ? item.perspective === perspective : true))
  const rows = actions
    .filter((item) => (scope === 'mine' ? item.owner_email === email : true))
    .filter((item) => (status ? item.status === status : true))
    .filter((item) => (owner ? (item.owner_email ?? '') === owner : true))
    .filter((item) => (meeting ? item.meeting_id === meeting : true))
    .sort((a, b) => {
      const lateA = isOverdue(a, today) ? 0 : 1
      const lateB = isOverdue(b, today) ? 0 : 1
      if (lateA !== lateB) return lateA - lateB
      const distance = (item: TrackAction) =>
        item.due_date ? Math.abs(daySpan(today, item.due_date)) : Number.POSITIVE_INFINITY
      return distance(a) - distance(b)
    })

  function statusControl(item: TrackAction) {
    if (!item.can_status) return <span>{actionStatusLabel[item.status] ?? item.status}</span>
    return (
      <select aria-label="상태" value={item.status} onChange={(event) => void changeStatus(item, event.target.value)}>
        {actionStatuses.map((value) => (
          <option key={value} value={value}>
            {actionStatusLabel[value]}
          </option>
        ))}
      </select>
    )
  }

  function linked(agendaId: string) {
    const related = actions.filter((item) => item.agenda_id === agendaId)
    const finished = related.filter((item) => item.status === 'done').length
    return `완료 ${formatGrouped(finished)}/${formatGrouped(related.length)}`
  }

  return (
    <div className="track">
      <ul className="exec-summary">
        <li>
          <span>전체</span>
          <b className="num">{formatGrouped(total)}</b>
        </li>
        <li>
          <span>완료</span>
          <b className="num">{formatGrouped(done)}</b>
        </li>
        <li>
          <span>진행</span>
          <b className="num">{formatGrouped(doing)}</b>
        </li>
        <li>
          <span>할 일</span>
          <b className="num">{formatGrouped(todo)}</b>
        </li>
        <li>
          <span>지연</span>
          <b className="num">{formatGrouped(delayed)}</b>
        </li>
        <li>
          <span>실행률</span>
          <b className="num">{rate == null ? '—' : `${formatGrouped(rate)}%`}</b>
        </li>
      </ul>
      <div className="tabs">
        <button type="button" aria-current={tab === 'actions' ? 'page' : undefined} onClick={() => setTab('actions')}>
          실행과제
        </button>
        <button
          type="button"
          aria-current={tab === 'decisions' ? 'page' : undefined}
          onClick={() => setTab('decisions')}
        >
          결정 사항
        </button>
      </div>
      {tab === 'actions' ? (
        <>
          <div className="exec-filters">
            <select aria-label="범위" value={scope} onChange={(event) => setScope(event.target.value)}>
              <option value="mine">내 과제</option>
              <option value="all">전체</option>
            </select>
            <select aria-label="상태" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">상태</option>
              {actionStatuses.map((value) => (
                <option key={value} value={value}>
                  {actionStatusLabel[value]}
                </option>
              ))}
            </select>
            <select aria-label="담당자" value={owner} onChange={(event) => setOwner(event.target.value)}>
              <option value="">담당자</option>
              {owners.map(([value, label]) => (
                <option key={value || 'none'} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select aria-label="회의" value={meeting} onChange={(event) => setMeeting(event.target.value)}>
              <option value="">회의</option>
              {meetings.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {rows.length === 0 ? (
            <p className="empty-note">아직 데이터가 없습니다</p>
          ) : (
            <>
              <div className="exec-table-wrap">
                <table className="exec-table">
                  <thead>
                    <tr>
                      <th>할 일</th>
                      <th>담당</th>
                      <th>기한</th>
                      <th>진척</th>
                      <th>상태</th>
                      <th>출처</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((item) => {
                      const past = item.due_date != null && item.due_date.slice(0, 10) < today
                      return (
                        <tr key={item.id}>
                          <td>
                            {item.task}
                            {item.volunteered === 1 ? <span className="vol-mark">자원</span> : null}
                            {!item.owner_email ? (
                              <ClaimAction meetingId={item.meeting_id} actionId={item.id} onDone={refresh} />
                            ) : null}
                          </td>
                          <td>{item.owner_name ?? '—'}</td>
                          <td className={past ? 'is-late' : undefined}>{dueText(item.due_date, today)}</td>
                          <td>
                            <button
                              type="button"
                              className="progress-hit"
                              onClick={() => setHistoryId(historyId === item.id ? '' : item.id)}
                            >
                              <span className="progress-bar" aria-hidden="true">
                                <i style={{ width: `${Math.min(100, Math.max(0, item.progress))}%` }} />
                              </span>
                              <span className="progress-meta num">
                                {formatGrouped(item.progress)}% · {item.last_report ? item.last_report.slice(0, 10) : '—'}
                              </span>
                            </button>
                            {historyId === item.id ? (
                              <ReportHistory meetingId={item.meeting_id} actionId={item.id} />
                            ) : null}
                            {chair || item.owner_email === email ? (
                              <ProgressReport meetingId={item.meeting_id} actionId={item.id} onDone={refresh} />
                            ) : null}
                          </td>
                          <td>{statusControl(item)}</td>
                          <td>
                            <button
                              type="button"
                              className="source-link"
                              onClick={() => onOpen(item.meeting_id, item.agenda_id)}
                            >
                              {sourceText(item.round, item.agenda_title)}
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="exec-cards">
                {rows.map((item) => {
                  const past = item.due_date != null && item.due_date.slice(0, 10) < today
                  return (
                    <li key={item.id} className="exec-card">
                      <p>
                        {item.task}
                        {item.volunteered === 1 ? <span className="vol-mark">자원</span> : null}
                      </p>
                      {!item.owner_email ? (
                        <ClaimAction meetingId={item.meeting_id} actionId={item.id} onDone={refresh} />
                      ) : null}
                      <p>{item.owner_name ?? '—'}</p>
                      <p className={past ? 'is-late' : undefined}>{dueText(item.due_date, today)}</p>
                      <button
                        type="button"
                        className="progress-hit"
                        onClick={() => setHistoryId(historyId === item.id ? '' : item.id)}
                      >
                        <span className="progress-bar" aria-hidden="true">
                          <i style={{ width: `${Math.min(100, Math.max(0, item.progress))}%` }} />
                        </span>
                        <span className="progress-meta num">
                          {formatGrouped(item.progress)}% · {item.last_report ? item.last_report.slice(0, 10) : '—'}
                        </span>
                      </button>
                      {historyId === item.id ? <ReportHistory meetingId={item.meeting_id} actionId={item.id} /> : null}
                      {chair || item.owner_email === email ? (
                        <ProgressReport meetingId={item.meeting_id} actionId={item.id} onDone={refresh} />
                      ) : null}
                      <p>{statusControl(item)}</p>
                      <button
                        type="button"
                        className="source-link"
                        onClick={() => onOpen(item.meeting_id, item.agenda_id)}
                      >
                        {sourceText(item.round, item.agenda_title)}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </>
      ) : (
        <>
          <div className="exec-filters">
            <select aria-label="관점" value={perspective} onChange={(event) => setPerspective(event.target.value)}>
              <option value="">관점</option>
              {perspectives.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          {shownDecisions.length === 0 ? (
            <p className="empty-note">아직 데이터가 없습니다</p>
          ) : (
            <>
              <div className="exec-table-wrap">
                <table className="exec-table">
                  <thead>
                    <tr>
                      <th>내용</th>
                      <th>회의</th>
                      <th>안건</th>
                      <th>날짜</th>
                      <th>실행과제</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownDecisions.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <PerspectiveMark value={item.perspective} />
                          {item.content}
                          <TakeDecision
                            meetingId={item.meeting_id}
                            decisionId={item.id}
                            preset={item.content}
                            onDone={refresh}
                          />
                        </td>
                        <td>
                          제{item.round}차 {item.meeting_title}
                        </td>
                        <td>{item.agenda_title ?? '—'}</td>
                        <td className="num">{item.created_at.slice(0, 10)}</td>
                        <td>{linked(item.agenda_id)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="exec-cards">
                {shownDecisions.map((item) => (
                  <li key={item.id} className="exec-card">
                    <p>
                      <PerspectiveMark value={item.perspective} />
                      {item.content}
                    </p>
                    <TakeDecision
                      meetingId={item.meeting_id}
                      decisionId={item.id}
                      preset={item.content}
                      onDone={refresh}
                    />
                    <p>
                      제{item.round}차 {item.meeting_title}
                    </p>
                    <p>{item.agenda_title ?? '—'}</p>
                    <p className="num">{item.created_at.slice(0, 10)}</p>
                    <p>{linked(item.agenda_id)}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  )
}

type StrategyMetric = {
  id: string
  perspective: string
  name: string
  unit: string
  why: string | null
  auto_key: string | null
  sort_no: number
  rate: number | null
  waiting?: number
  show_amount?: number
  target?: number | null
  actual?: number | null
  shared?: number
  agg?: string
  months?: (number | null)[]
}

type StrategyData = {
  year: number
  years: number[]
  active_year: number
  chair: boolean
  metrics: StrategyMetric[]
}

function eventSpans(item: ScheduleEvent, year: number) {
  const finish = item.end_date || item.start_date
  if (item.repeat_yearly === 1) {
    const start = Number(item.start_date.slice(5, 7))
    const end = Number(finish.slice(5, 7))
    if (start <= end) return [{ start, end }]
    return [
      { start, end: 12 },
      { start: 1, end },
    ]
  }
  const startYear = Number(item.start_date.slice(0, 4))
  const endYear = Number(finish.slice(0, 4))
  if (endYear < year || startYear > year) return []
  return [
    {
      start: startYear < year ? 1 : Number(item.start_date.slice(5, 7)),
      end: endYear > year ? 12 : Number(finish.slice(5, 7)),
    },
  ]
}

function packBars(items: ScheduleEvent[], year: number) {
  const bars = items.flatMap((event) => eventSpans(event, year).map((span) => ({ event, ...span, lane: 0 })))
  bars.sort((a, b) => a.start - b.start || a.end - b.end)
  const ends: number[] = []
  for (const bar of bars) {
    let lane = ends.findIndex((end) => end < bar.start)
    if (lane < 0) {
      lane = ends.length
      ends.push(bar.end)
    } else ends[lane] = bar.end
    bar.lane = lane
  }
  return bars
}

function Roadmap({
  year,
  links,
  onOpenMeeting,
  onDecisions,
  readOnly = false,
  canEdit = false,
}: {
  year: number
  links: TrackData | null
  onOpenMeeting: (id: string) => void
  onDecisions: (perspective: string) => void
  readOnly?: boolean
  canEdit?: boolean
}) {
  const [events, setEvents] = useState<ScheduleEvent[]>([])
  const [meetings, setMeetings] = useState<MeetingItem[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [draftKey, setDraftKey] = useState(0)
  const [draft, setDraft] = useState<{ item: ScheduleEvent | null; perspective: string } | null>(null)
  const today = seoulDay()
  const nowYear = Number(today.slice(0, 4))
  const nowMonth = Number(today.slice(5, 7))

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch('/api/events', { cache: 'no-store' }).then(async (res) => (res.ok ? ((await res.json()) as { events: ScheduleEvent[] }) : null)),
      fetch('/api/meetings', { cache: 'no-store' }).then(async (res) => (res.ok ? ((await res.json()) as MeetingList) : null)),
    ])
      .then(([eventBody, meetingBody]) => {
        if (cancelled) return
        setEvents(eventBody?.events ?? [])
        setMeetings([...(meetingBody?.upcoming ?? []), ...(meetingBody?.past ?? [])])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [version])

  function openDraft(item: ScheduleEvent | null, perspective: string) {
    setDraftKey((value) => value + 1)
    setDraft({ item, perspective })
  }

  const yearMeetings = meetings.filter((item) => meetingDay(item.starts_at).startsWith(`${year}-`))
  const visible = events.filter((item) => item.perspective && eventSpans(item, year).length > 0)
  const pickedEvent = visible.find((item) => item.id === picked) ?? null

  function now(month: number) {
    return year === nowYear && month === nowMonth
  }

  return (
    <div className="roadmap">
      {canEdit && draft ? (
        <EventDrawer
          key={draftKey}
          item={draft.item}
          day={draft.item?.start_date ?? `${year}-01-01`}
          presetPerspective={draft.perspective}
          locked={false}
          chair
          onClose={() => setDraft(null)}
          onDone={() => {
            setDraft(null)
            setVersion((value) => value + 1)
          }}
        />
      ) : null}
      {canEdit ? (
        <div className="roadmap-tools">
          <button type="button" className="action small" onClick={() => openDraft(null, '')}>
            + 활동 추가
          </button>
        </div>
      ) : null}
      <div className="roadmap-layout">
      <div className="roadmap-scroll">
        <div className="roadmap-sheet">
          <div className="roadmap-head">
            <span />
            <div className="roadmap-months">
              {Array.from({ length: 12 }, (_, index) => (
                <span key={index + 1} className={now(index + 1) ? 'is-now' : undefined}>
                  {index + 1}월
                </span>
              ))}
            </div>
          </div>
          <div className="roadmap-row">
            <span className="roadmap-label tone-1">전략회의</span>
            <div className="roadmap-track">
              {Array.from({ length: 12 }, (_, index) => {
                const month = index + 1
                const rows = yearMeetings.filter((item) => Number(meetingDay(item.starts_at).slice(5, 7)) === month)
                return (
                  <div key={month} className={now(month) ? 'roadmap-cell is-now' : 'roadmap-cell'}>
                    {rows.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="roadmap-diamond"
                        aria-label={item.title}
                        onClick={() => onOpenMeeting(item.id)}
                      />
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
          {perspectives.map((item) => {
            const bars = packBars(
              visible.filter((event) => event.perspective === item.key),
              year,
            )
            const lanes = Math.max(1, ...bars.map((bar) => bar.lane + 1))
            return (
              <div key={item.key} className="roadmap-row">
                {canEdit ? (
                  <button type="button" className={`roadmap-label ${item.tone}`} onClick={() => openDraft(null, item.key)}>
                    {item.name}
                  </button>
                ) : (
                  <span className={`roadmap-label ${item.tone}`}>{item.name}</span>
                )}
                <div className="roadmap-track is-bars" style={{ height: lanes * 44 }}>
                  <div className="roadmap-shade">
                    {Array.from({ length: 12 }, (_, index) => (
                      <span
                        key={index + 1}
                        className={now(index + 1) ? 'is-now' : undefined}
                        onClick={canEdit ? () => openDraft(null, item.key) : undefined}
                      />
                    ))}
                  </div>
                  {bars.map((bar) => {
                    const fill = bar.event.progress == null ? 0 : Math.min(100, Math.max(0, bar.event.progress))
                    return (
                      <button
                        key={`${bar.event.id}-${bar.start}`}
                        type="button"
                        className={picked === bar.event.id ? `roadmap-bar is-on ${item.tone}` : `roadmap-bar ${item.tone}`}
                        style={{
                          left: `${((bar.start - 1) / 12) * 100}%`,
                          width: `${((bar.end - bar.start + 1) / 12) * 100}%`,
                          top: bar.lane * 44,
                        }}
                        onClick={() => setPicked(bar.event.id)}
                      >
                        <i style={{ width: `${fill}%` }} />
                        <span>
                          {bar.event.title}
                          {bar.event.hidden === 1 ? <em className="hidden-mark">숨김</em> : null}
                          {!readOnly && bar.event.key_plan === 1 ? <em className="key-mark">주요</em> : null}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {pickedEvent ? (
        <button type="button" className="roadmap-backdrop" aria-label="닫기" onClick={() => setPicked(null)} />
      ) : null}
      <aside className="roadmap-detail">
        {pickedEvent ? (
          readOnly ? (
            <>
              <button type="button" className="roadmap-close" onClick={() => setPicked(null)}>
                닫기
              </button>
              <h2>{pickedEvent.title}</h2>
              <p>
                기간{' '}
                {pickedEvent.end_date && pickedEvent.end_date !== pickedEvent.start_date
                  ? `${pickedEvent.start_date} ~ ${pickedEvent.end_date}`
                  : pickedEvent.start_date}
              </p>
              <p>관점 {perspectives.find((item) => item.key === pickedEvent.perspective)?.name ?? '—'}</p>
              <p>설명 {pickedEvent.memo || '—'}</p>
            </>
          ) : (
          <>
            <button type="button" className="roadmap-close" onClick={() => setPicked(null)}>
              닫기
            </button>
            <h2>{pickedEvent.title}</h2>
            {canEdit ? (
              <button type="button" className="action small" onClick={() => openDraft(pickedEvent, pickedEvent.perspective ?? '')}>
                수정
              </button>
            ) : null}
            <p>기간 {pickedEvent.end_date && pickedEvent.end_date !== pickedEvent.start_date ? `${pickedEvent.start_date} ~ ${pickedEvent.end_date}` : pickedEvent.start_date}</p>
            <p>장소 {pickedEvent.location || '—'}</p>
            <p>메모 {pickedEvent.memo || '—'}</p>
            <p className="num">진행률 {pickedEvent.progress == null ? '—' : `${formatGrouped(pickedEvent.progress)}%`}</p>
            <label className="share-switch">
              <input
                type="checkbox"
                checked={pickedEvent.shared === 1}
                onChange={() => {
                  const next = pickedEvent.shared === 1 ? 0 : 1
                  void fetch(`/api/strategy/events/${pickedEvent.id}`, {
                    method: 'POST',
                    cache: 'no-store',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ shared: next }),
                  }).then((res) => {
                    if (!res.ok) return
                    setEvents((rows) => rows.map((row) => (row.id === pickedEvent.id ? { ...row, shared: next } : row)))
                  })
                }}
              />
              위원에게 공유
            </label>
            <button
              type="button"
              className="bsc-decision-link"
              onClick={() => pickedEvent.perspective && onDecisions(pickedEvent.perspective)}
            >
              이 관점의 결정 {formatGrouped(perspectiveCounts(links, pickedEvent.perspective ?? '').decisions)}건 보기
            </button>
          </>
          )
        ) : null}
      </aside>
      </div>
    </div>
  )
}

type KeyNode = {
  id: string
  kind: 'event' | 'meeting'
  title: string
  mark: string
  when: string
  start: number
  end: number
  month: number
  tone: string
  proposed: boolean
  side: 'above' | 'below'
  lane: number
  event: ScheduleEvent | null
  meetingId: string | null
}

function yearSpan(start: string, end: string, year: number) {
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  if (end < first || start > last) return null
  return { start: start < first ? first : start, end: end > last ? last : end }
}

function monthSpan(start: string, end: string) {
  const startMonth = Number(start.slice(5, 7))
  const endMonth = Number(end.slice(5, 7))
  const days = new Date(Date.UTC(Number(start.slice(0, 4)), startMonth, 0)).getUTCDate()
  const endDays = new Date(Date.UTC(Number(end.slice(0, 4)), endMonth, 0)).getUTCDate()
  let from = startMonth - 1 + (Number(start.slice(8, 10)) - 1) / days
  let to = endMonth - 1 + Number(end.slice(8, 10)) / endDays
  if (to < from + 1) to = from + 1
  if (to > 12) {
    to = 12
    from = Math.min(from, 11)
  }
  return { from, to, month: startMonth, label: startMonth === endMonth ? `${startMonth}월` : `${startMonth}~${endMonth}월` }
}

function phoneWhen(start: string, end: string) {
  const startMonth = Number(start.slice(5, 7))
  const startDay = Number(start.slice(8, 10))
  const endMonth = Number(end.slice(5, 7))
  const endDay = Number(end.slice(8, 10))
  if (start === end) return `${startMonth}월 ${startDay}일`
  const last = new Date(Date.UTC(Number(end.slice(0, 4)), endMonth, 0)).getUTCDate()
  if (startMonth === endMonth && startDay === 1 && endDay === last) return `${startMonth}월 한 달`
  if (startMonth === endMonth) return `${startMonth}월 ${startDay}일~${endDay}일`
  return `${startMonth}월 ${startDay}일~${endMonth}월 ${endDay}일`
}

function packKeyNodes(nodes: KeyNode[]) {
  const ordered = [...nodes].sort((a, b) => a.start - b.start || a.end - b.end || a.title.localeCompare(b.title, 'ko'))
  ordered.forEach((node, index) => {
    node.side = index % 2 === 0 ? 'above' : 'below'
  })
  const lanes = { above: 0, below: 0 }
  for (const side of ['above', 'below'] as const) {
    const ends: number[] = []
    for (const node of ordered.filter((item) => item.side === side)) {
      let lane = ends.findIndex((end) => end <= node.start + 0.001)
      if (lane < 0) {
        lane = ends.length
        ends.push(node.end)
      } else ends[lane] = node.end
      node.lane = lane
    }
    lanes[side] = ends.length
  }
  return { nodes: ordered, above: lanes.above, below: lanes.below }
}

function KeyPlan({
  startYear,
  chair,
  onOpenMeeting,
}: {
  startYear: number
  chair: boolean
  onOpenMeeting: (id: string) => void
}) {
  const [year, setYear] = useState(startYear)
  const [events, setEvents] = useState<ScheduleEvent[]>([])
  const [meetings, setMeetings] = useState<MeetingItem[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  const [draft, setDraft] = useState<ScheduleEvent | null>(null)
  const [version, setVersion] = useState(0)
  const today = seoulDay()

  useEffect(() => {
    setYear(startYear)
  }, [startYear])

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch('/api/events', { cache: 'no-store' }).then(async (res) => (res.ok ? ((await res.json()) as { events: ScheduleEvent[] }) : null)),
      fetch('/api/meetings', { cache: 'no-store' }).then(async (res) => (res.ok ? ((await res.json()) as MeetingList) : null)),
    ])
      .then(([eventBody, meetingBody]) => {
        if (cancelled) return
        setEvents(eventBody?.events ?? [])
        setMeetings([...(meetingBody?.upcoming ?? []), ...(meetingBody?.past ?? [])])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [version])

  const nodes: KeyNode[] = events.flatMap((item) => {
    if (item.key_plan !== 1) return []
    if (!chair && item.hidden === 1) return []
    const endDate = item.end_date || item.start_date
    const startDate = item.repeat_yearly === 1 ? `${year}-${item.start_date.slice(5)}` : item.start_date
    const finish = item.repeat_yearly === 1 ? `${year}-${endDate.slice(5)}` : endDate
    const span = yearSpan(startDate, finish < startDate ? startDate : finish, year)
    if (!span) return []
    const place = monthSpan(span.start, span.end)
    const tone = perspectives.find((row) => row.key === item.perspective)?.tone ?? 'is-gold'
    return [
      {
        id: item.id,
        kind: 'event' as const,
        title: item.title,
        mark: place.label,
        when: phoneWhen(span.start, span.end),
        start: place.from,
        end: place.to,
        month: place.month,
        tone,
        proposed: item.plan_status === 'proposed',
        side: 'above' as const,
        lane: 0,
        event: item,
        meetingId: null,
      },
    ]
  })
  for (const meeting of meetings) {
    const day = meetingDay(meeting.starts_at)
    if (!day.startsWith(`${year}-`)) continue
    const place = monthSpan(day, day)
    nodes.push({
      id: `meeting-${meeting.id}`,
      kind: 'meeting',
      title: meeting.title,
      mark: `제${meeting.round}차`,
      when: phoneWhen(day, day),
      start: place.from,
      end: place.to,
      month: place.month,
      tone: 'is-gold',
      proposed: false,
      side: 'above',
      lane: 0,
      event: null,
      meetingId: meeting.id,
    })
  }
  const packed = packKeyNodes(nodes)
  const pickedEvent = events.find((item) => item.id === picked) ?? null
  const seoulMonth = Number(today.slice(5, 7))
  const seoulYear = Number(today.slice(0, 4))
  const todayAt = seoulYear === year ? (monthSpan(today, today).from / 12) * 100 : null
  const months = packed.nodes.reduce<Map<number, KeyNode[]>>((map, node) => {
    const rows = map.get(node.month) ?? []
    rows.push(node)
    map.set(node.month, rows)
    return map
  }, new Map())

  function nodeStyle(node: KeyNode): CSSProperties {
    return { '--x': `${(node.start / 12) * 100}%`, '--w': `${((node.end - node.start) / 12) * 100}%`, '--lane': String(node.lane) } as CSSProperties
  }

  function openNode(node: KeyNode) {
    if (node.kind === 'meeting' && node.meetingId) onOpenMeeting(node.meetingId)
    else if (node.event) setPicked(node.event.id)
  }

  return (
    <div className="key-plan">
      {draft ? (
        <EventDrawer
          key={draft.id}
          item={draft}
          day={draft.start_date}
          locked={false}
          chair
          onClose={() => setDraft(null)}
          onDone={() => {
            setDraft(null)
            setVersion((value) => value + 1)
          }}
        />
      ) : null}
      <div className="cal-nav">
        <button type="button" className="action secondary" aria-label="이전 해" onClick={() => setYear((current) => current - 1)}>
          이전
        </button>
        <h2>{year}년</h2>
        <button type="button" className="action secondary" aria-label="다음 해" onClick={() => setYear((current) => current + 1)}>
          다음
        </button>
      </div>
      <p className="key-legend">
        <i className="is-solid" /> 확정
        <i className="is-dashed" /> 제안
      </p>
      <div className="key-board">
        <div className="key-side is-above" style={{ height: packed.above * 64 + (packed.above > 0 ? 8 : 0) }}>
          {packed.nodes
            .filter((node) => node.side === 'above')
            .map((node) => (
              <KeyNodeButton key={node.id} node={node} style={nodeStyle(node)} onOpen={() => openNode(node)} />
            ))}
        </div>
        <div className="key-axis">
          {Array.from({ length: 12 }, (_, index) => (
            <span key={index + 1}>{index + 1}월</span>
          ))}
          {todayAt != null ? <i className="key-today" style={{ left: `${todayAt}%` }} /> : null}
        </div>
        <div className="key-side is-below" style={{ height: packed.below * 64 + (packed.below > 0 ? 8 : 0) }}>
          {packed.nodes
            .filter((node) => node.side === 'below')
            .map((node) => (
              <KeyNodeButton key={node.id} node={node} style={nodeStyle(node)} onOpen={() => openNode(node)} />
            ))}
        </div>
      </div>
      <div className="key-phone">
        {months.size === 0 ? <p className="empty-note">아직 데이터가 없습니다</p> : null}
        {[...months.keys()]
          .sort((a, b) => a - b)
          .map((month) => {
            const past = year < seoulYear || (year === seoulYear && month < seoulMonth)
            return (
              <section key={month} className={past ? 'key-month is-past' : 'key-month'}>
                <h3>{month}월</h3>
                {(months.get(month) ?? []).map((node) => (
                  <KeyNodeButton key={node.id} node={node} phone onOpen={() => openNode(node)} />
                ))}
              </section>
            )
          })}
      </div>
      {pickedEvent ? (
        <button type="button" className="key-backdrop" aria-label="닫기" onClick={() => setPicked(null)} />
      ) : null}
      <aside className="key-detail">
        {pickedEvent ? (
          <>
            <h2>{pickedEvent.title}</h2>
            <p>
              기간{' '}
              {pickedEvent.end_date && pickedEvent.end_date !== pickedEvent.start_date
                ? `${pickedEvent.start_date} ~ ${pickedEvent.end_date}`
                : pickedEvent.start_date}
            </p>
            <p>상태 {pickedEvent.plan_status === 'proposed' ? '제안' : '확정'}</p>
            {chair ? (
              <>
                <p>장소 {pickedEvent.location || '—'}</p>
                <p>메모 {pickedEvent.memo || '—'}</p>
                <p className="num">진행률 {pickedEvent.progress == null ? '—' : `${formatGrouped(pickedEvent.progress)}%`}</p>
                <button type="button" className="action small" onClick={() => setDraft(pickedEvent)}>
                  수정
                </button>
              </>
            ) : null}
            <button type="button" className="key-close" aria-label="닫기" onClick={() => setPicked(null)}>
              <span className="key-close-word">닫기</span>
              <span className="key-close-x" aria-hidden="true">
                ×
              </span>
            </button>
          </>
        ) : null}
      </aside>
    </div>
  )
}

function KeyNodeButton({
  node,
  style,
  phone = false,
  onOpen,
}: {
  node: KeyNode
  style?: CSSProperties
  phone?: boolean
  onOpen: () => void
}) {
  const place = node.side === 'above' ? 'is-above' : 'is-below'
  if (node.kind === 'meeting') {
    return (
      <button type="button" className={`key-node key-meet ${node.tone} ${place}`} style={style} onClick={onOpen}>
        <i className="key-diamond" aria-hidden="true" />
        <span>{phone ? `${node.mark} ${node.title} · ${node.when}` : node.mark}</span>
      </button>
    )
  }
  return (
    <button
      type="button"
      className={`key-node key-card ${node.tone} ${place}${node.proposed ? ' is-proposed' : ''}`}
      style={style}
      onClick={onOpen}
    >
      <b>{phone ? node.when : node.mark}</b>
      <span>{node.title}</span>
      {node.proposed ? <em>제안</em> : null}
      {phone ? <i className="key-phone-pad" aria-hidden="true" /> : null}
    </button>
  )
}

function perspectiveCounts(links: TrackData | null, key: string) {
  const picked = (links?.decisions ?? []).filter((item) => item.perspective === key)
  const agendas = new Set(picked.map((item) => item.agenda_id))
  const related = (links?.actions ?? []).filter((item) => agendas.has(item.agenda_id))
  return {
    decisions: picked.length,
    done: related.filter((item) => item.status === 'done').length,
    total: related.length,
  }
}

function monthDraft(months: (number | null)[] | undefined) {
  return Array.from({ length: 12 }, (_, index) => {
    const value = months?.[index]
    return value == null ? '' : groupAmount(String(value))
  })
}

function ActualQuick({ metric, onSaved }: { metric: StrategyMetric; onSaved: () => Promise<void> }) {
  const saved = metric.months ?? []
  const [values, setValues] = useState(() => monthDraft(metric.months))
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const jobs: { month: number; value: number | null }[] = []
    for (let index = 0; index < 12; index += 1) {
      const next = amountOrNull(values[index] ?? '')
      const prev = saved[index] ?? null
      if (next === prev) continue
      jobs.push({ month: index + 1, value: next })
    }
    if (jobs.length === 0) return
    setBusy(true)
    try {
      for (const job of jobs) {
        const res = await fetch(`/api/strategy/${metric.id}/monthly`, {
          method: 'PUT',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(job),
        })
        if (!res.ok) return
      }
      await onSaved()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="bsc-actual" onSubmit={(event) => void save(event)}>
      <div className="month-grid">
        {values.map((value, index) => (
          <label key={index + 1} className="month-cell">
            <span>{index + 1}월</span>
            <input
              aria-label={`${index + 1}월`}
              value={value}
              inputMode="decimal"
              onChange={(event) => {
                const next = groupAmount(event.target.value)
                setValues((current) => current.map((item, at) => (at === index ? next : item)))
              }}
            />
          </label>
        ))}
      </div>
      <button type="submit" className="action secondary" disabled={busy}>
        저장
      </button>
    </form>
  )
}

function StrategyLock({
  theme,
  onTheme,
  onDecisions,
  onOpenMeeting,
}: {
  theme: ThemeName
  onTheme: (theme: ThemeName) => void
  onDecisions: (perspective: string) => void
  onOpenMeeting: (id: string) => void
}) {
  const [status, setStatus] = useState<'loading' | 'closed' | 'pin' | 'open'>('loading')
  const [pin, setPin] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/strategy/lock', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { configured: boolean; open: boolean; retry_at: number | null }) : null))
      .then((body) => {
        if (cancelled) return
        if (!body) {
          setStatus('closed')
          return
        }
        if (!body.configured) {
          setMessage('관리자 PIN이 설정되지 않았습니다')
          setStatus('closed')
          return
        }
        if (body.open) {
          setStatus('open')
          return
        }
        setMessage(body.retry_at && body.retry_at > Date.now() ? '10분 동안 다시 시도할 수 없습니다' : '')
        setStatus('pin')
      })
      .catch(() => {
        if (!cancelled) setStatus('closed')
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/strategy/unlock', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      })
      if (res.ok) {
        setPin('')
        setMessage('')
        setStatus('open')
        return
      }
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      setMessage(body?.error || 'PIN이 올바르지 않습니다')
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  async function lock() {
    await fetch('/api/strategy/lock', { method: 'POST', cache: 'no-store' })
    setPin('')
    setMessage('')
    setStatus('pin')
  }

  return (
    <>
      <div className="screen-head">
        <h1>전략</h1>
        <div className="screen-tools">
          {status === 'open' ? (
            <button type="button" className="action secondary" onClick={() => void lock()}>
              잠그기
            </button>
          ) : null}
          <ThemeSwitch theme={theme} onTheme={onTheme} />
        </div>
      </div>
      {status === 'open' ? (
        <StrategyBoard chair onDecisions={onDecisions} onOpenMeeting={onOpenMeeting} />
      ) : status === 'pin' ? (
        <form className="pin-gate" onSubmit={(event) => void submit(event)}>
          <label>
            PIN
            <input
              value={pin}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              aria-label="PIN"
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
            />
          </label>
          <button type="submit" className="action" disabled={busy || pin.length !== 4}>
            확인
          </button>
          {message ? <p>{message}</p> : null}
        </form>
      ) : status === 'closed' ? (
        <p className="pending">{message || '관리자 PIN이 설정되지 않았습니다'}</p>
      ) : null}
    </>
  )
}

type ChairIdea = {
  id: string
  perspective: string
  title: string
  content: string
  author_name: string | null
  likes: number
  status: string
  chair_note: string | null
  linked_metric_id: string | null
  linked_event_id: string | null
  created_at: string
}

function StrategyIdeaReview() {
  const [rows, setRows] = useState<ChairIdea[]>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [dates, setDates] = useState<Record<string, string>>({})
  const [adopting, setAdopting] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    const res = await fetch('/api/strategy/ideas', { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as { ideas: ChairIdea[] }
    setRows(data.ideas)
    setNotes((current) => {
      const next = { ...current }
      for (const item of data.ideas) {
        if (next[item.id] == null) next[item.id] = item.chair_note ?? ''
      }
      return next
    })
  }

  useEffect(() => {
    let cancelled = false
    fetch('/api/strategy/ideas', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { ideas: ChairIdea[] }) : null))
      .then((data) => {
        if (cancelled || !data) return
        setRows(data.ideas)
        setNotes(Object.fromEntries(data.ideas.map((item) => [item.id, item.chair_note ?? ''])))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function act(id: string, status: 'reviewing' | 'adopted' | 'archived', mode?: 'metric' | 'event' | 'record') {
    setBusy(true)
    try {
      const res = await fetch(`/api/strategy/ideas/${id}`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          chair_note: notes[id] ?? '',
          ...(mode ? { mode } : {}),
          ...(mode === 'event' ? { start_date: dates[id] ?? '' } : {}),
        }),
      })
      if (!res.ok) return
      setAdopting(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="idea-groups">
      {perspectives.map((item) => {
        const ideas = rows
          .filter((row) => row.perspective === item.key)
          .sort((left, right) => right.likes - left.likes || left.created_at.localeCompare(right.created_at))
        return (
          <section key={item.key} className="idea-card">
            <h2>{item.name}</h2>
            {ideas.length === 0 ? <p className="empty-note">제안이 없습니다</p> : null}
            {ideas.map((idea) => (
              <article key={idea.id} className="idea-card">
                <p className="idea-meta">
                  <span>{idea.author_name ?? '—'}</span>
                  <span>공감 {formatGrouped(idea.likes)}</span>
                  <span>{ideaStatusLabel[idea.status] ?? idea.status}</span>
                  {idea.linked_metric_id ? <span>BSC 지표로 연결됨</span> : null}
                  {idea.linked_event_id ? <span>로드맵 활동으로 연결됨</span> : null}
                </p>
                <h3>{idea.title}</h3>
                <p>{idea.content}</p>
                <label>
                  한 줄 답변
                  <input
                    value={notes[idea.id] ?? ''}
                    onChange={(event) => setNotes((current) => ({ ...current, [idea.id]: event.target.value }))}
                  />
                </label>
                <div className="meeting-actions">
                  <button type="button" className="action secondary" disabled={busy} onClick={() => void act(idea.id, 'reviewing')}>
                    검토 중
                  </button>
                  <button type="button" className="action secondary" disabled={busy} onClick={() => setAdopting(idea.id)}>
                    채택
                  </button>
                  <button type="button" className="action secondary" disabled={busy} onClick={() => void act(idea.id, 'archived')}>
                    보관
                  </button>
                </div>
                {adopting === idea.id ? (
                  <div className="idea-adopt">
                    <button type="button" className="action" disabled={busy} onClick={() => void act(idea.id, 'adopted', 'metric')}>
                      BSC 지표로 만들기
                    </button>
                    <label>
                      시작일
                      <input
                        type="date"
                        value={dates[idea.id] ?? ''}
                        onChange={(event) => setDates((current) => ({ ...current, [idea.id]: event.target.value }))}
                      />
                    </label>
                    <button
                      type="button"
                      className="action"
                      disabled={busy || !dates[idea.id]}
                      onClick={() => void act(idea.id, 'adopted', 'event')}
                    >
                      로드맵 활동으로 만들기
                    </button>
                    <button type="button" className="action secondary" disabled={busy} onClick={() => void act(idea.id, 'adopted', 'record')}>
                      기록만
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </section>
        )
      })}
    </div>
  )
}

function MessageShelf() {
  const [drafts, setDrafts] = useState(() => messageTemplates.map((item) => item.body))
  const [copied, setCopied] = useState<number | null>(null)
  const copiedTimer = useRef<number | null>(null)
  const canShare = typeof navigator.share === 'function'

  useEffect(() => {
    return () => {
      if (copiedTimer.current != null) window.clearTimeout(copiedTimer.current)
    }
  }, [])

  function copyText(index: number) {
    void navigator.clipboard.writeText(drafts[index]).then(
      () => {
        setCopied(index)
        if (copiedTimer.current != null) window.clearTimeout(copiedTimer.current)
        copiedTimer.current = window.setTimeout(() => setCopied(null), 1600)
      },
      () => {},
    )
  }

  function shareText(index: number) {
    void navigator.share({ text: drafts[index] }).catch(() => {})
  }

  return (
    <div className="message-list">
      {messageTemplates.map((item, index) => (
        <article key={item.title} className="message-card">
          <h2>{item.title}</h2>
          <textarea
            value={drafts[index]}
            rows={drafts[index].split('\n').length}
            aria-label={item.title}
            onChange={(event) =>
              setDrafts((current) => current.map((text, at) => (at === index ? event.target.value : text)))
            }
          />
          <div className="meeting-actions">
            <button type="button" className="action" onClick={() => copyText(index)}>
              복사
            </button>
            {canShare ? (
              <button type="button" className="action secondary" onClick={() => shareText(index)}>
                공유
              </button>
            ) : null}
            {copied === index ? <span className="meta">복사했습니다</span> : null}
          </div>
        </article>
      ))}
    </div>
  )
}

function StrategyBoard({
  chair,
  onDecisions,
  onOpenMeeting,
}: {
  chair: boolean
  onDecisions: (perspective: string) => void
  onOpenMeeting: (id: string) => void
}) {
  const [year, setYear] = useState<number | null>(null)
  const [face, setFace] = useState<'bsc' | 'roadmap' | 'keyplan' | 'ideas' | 'messages'>('bsc')
  const [data, setData] = useState<StrategyData | null>(null)
  const [links, setLinks] = useState<TrackData | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [unit, setUnit] = useState('')
  const [why, setWhy] = useState('')
  const [showAmount, setShowAmount] = useState('1')
  const [target, setTarget] = useState('')
  const [actual, setActual] = useState('')
  const [agg, setAgg] = useState<'sum' | 'last'>('last')
  const [targetYear, setTargetYear] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    const query = year == null ? '' : `?year=${year}`
    fetch(`/api/strategy${query}`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as StrategyData) : null))
      .then((payload) => {
        if (cancelled || !payload) return
        if (year == null) {
          setYear(payload.active_year)
          if (payload.active_year !== payload.year) return
        }
        setData(payload)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [year])

  useEffect(() => {
    let cancelled = false
    fetch('/api/execution', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as TrackData) : null))
      .then((payload) => {
        if (!cancelled && payload) setLinks(payload)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function reload() {
    const query = year == null ? '' : `?year=${year}`
    const res = await fetch(`/api/strategy${query}`, { cache: 'no-store' })
    if (res.ok) setData((await res.json()) as StrategyData)
  }

  function beginEdit(metric: StrategyMetric) {
    setAdding(null)
    setEditing(metric.id)
    setName(metric.name)
    setUnit(metric.unit)
    setWhy(metric.why ?? '')
    setShowAmount(String(metric.show_amount ?? 1))
    setTarget(metric.target == null ? '' : groupAmount(String(metric.target)))
    setActual(metric.actual == null ? '' : groupAmount(String(metric.actual)))
    setAgg(metric.agg === 'sum' ? 'sum' : 'last')
  }

  function beginAdd(perspective: string) {
    setEditing(null)
    setAdding(perspective)
    setName('')
    setUnit('')
    setWhy('')
    setShowAmount(perspective === 'financial' ? '0' : '1')
    setTarget('')
    setActual('')
    setAgg('last')
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    setBusy(true)
    try {
      const res = await fetch(`/api/strategy/${editing}`, {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          unit,
          why,
          show_amount: Number(showAmount),
          target: amountOrNull(target),
          actual: amountOrNull(actual),
          agg,
        }),
      })
      if (!res.ok) return
      setEditing(null)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  async function saveAdd(event: FormEvent<HTMLFormElement>, perspective: string) {
    event.preventDefault()
    if (year == null) return
    setBusy(true)
    try {
      const res = await fetch('/api/strategy', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year,
          perspective,
          name,
          unit,
          why,
          show_amount: Number(showAmount),
          target: amountOrNull(target),
          actual: amountOrNull(actual),
        }),
      })
      if (!res.ok) return
      setAdding(null)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  async function move(id: string, direction: 'up' | 'down') {
    const res = await fetch(`/api/strategy/${id}/move`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direction }),
    })
    if (res.ok) await reload()
  }

  async function remove(id: string) {
    const res = await fetch(`/api/strategy/${id}`, { method: 'DELETE', cache: 'no-store' })
    if (res.ok) await reload()
  }

  async function setActive() {
    if (year == null) return
    setBusy(true)
    try {
      const res = await fetch('/api/strategy/active', {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year }),
      })
      if (res.ok) await reload()
    } finally {
      setBusy(false)
    }
  }

  async function transfer(mode: 'copy' | 'move', to: number | null) {
    if (year == null || to == null) return
    setBusy(true)
    setNotice('')
    try {
      const res = await fetch('/api/strategy/transfer', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: year, to, mode }),
      })
      if (!res.ok) return
      const result = (await res.json()) as { done: number; skipped: number }
      const verb = mode === 'copy' ? '복사' : '이동'
      const parts = [`${formatGrouped(result.done)}건을 ${verb}했습니다`]
      if (result.skipped > 0) parts.push(`${formatGrouped(result.skipped)}건은 같은 이름이 있어 건너뛰었습니다`)
      setNotice(parts.join('. '))
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const years = data?.years ?? []
  const metrics = data?.metrics ?? []
  const otherYears = years.filter((item) => item !== year)
  const chosenTarget = otherYears.includes(targetYear ?? -1) ? targetYear : (otherYears[0] ?? null)

  return (
    <div className="strategy">
      <div className="year-tools">
        <label className="year-row">
          연도
          <select
            value={year ?? ''}
            onChange={(event) => {
              setEditing(null)
              setAdding(null)
              setNotice('')
              setYear(Number(event.target.value))
            }}
          >
            {years.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        {chair && data ? (
          <>
            <p className="year-active">
              기준 연도 <b className="num">{data.active_year}</b>
            </p>
            <button type="button" className="action secondary" disabled={busy || year == null} onClick={() => void setActive()}>
              기준 연도로 지정
            </button>
            <label className="year-row">
              대상 연도
              <select
                value={chosenTarget ?? ''}
                onChange={(event) => setTargetYear(Number(event.target.value))}
              >
                {otherYears.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="action secondary"
              disabled={busy || chosenTarget == null}
              onClick={() => void transfer('copy', chosenTarget)}
            >
              다른 연도로 복사
            </button>
            <button
              type="button"
              className="action secondary"
              disabled={busy || chosenTarget == null}
              onClick={() => void transfer('move', chosenTarget)}
            >
              다른 연도로 이동
            </button>
          </>
        ) : null}
      </div>
      {notice ? <p className="year-notice">{notice}</p> : null}
      <div className="tabs roadmap-tabs">
        <button type="button" aria-current={face === 'bsc' ? 'page' : undefined} onClick={() => setFace('bsc')}>
          BSC 지표
        </button>
        <button type="button" aria-current={face === 'roadmap' ? 'page' : undefined} onClick={() => setFace('roadmap')}>
          연간 로드맵
        </button>
        {chair ? (
          <button type="button" aria-current={face === 'keyplan' ? 'page' : undefined} onClick={() => setFace('keyplan')}>
            연간 주요활동
          </button>
        ) : null}
        <button type="button" aria-current={face === 'ideas' ? 'page' : undefined} onClick={() => setFace('ideas')}>
          위원 제안
        </button>
        {chair ? (
          <button type="button" aria-current={face === 'messages' ? 'page' : undefined} onClick={() => setFace('messages')}>
            문구함
          </button>
        ) : null}
      </div>
      {face === 'messages' && chair ? <MessageShelf /> : null}
      {face === 'ideas' ? <StrategyIdeaReview /> : null}
      {face === 'roadmap' && year != null ? (
        <Roadmap year={year} links={links} onOpenMeeting={onOpenMeeting} onDecisions={onDecisions} canEdit />
      ) : null}
      {face === 'keyplan' && chair && year != null ? (
        <KeyPlan startYear={year} chair onOpenMeeting={onOpenMeeting} />
      ) : null}
      {face === 'bsc' ? (
      <>
      {data && year != null && year !== data.active_year ? (
        <p className="bsc-year-note">
          지금 보는 {year}년은 홈에 표시되지 않습니다 (홈은 {data.active_year}년 기준)
        </p>
      ) : null}
      <div className="bsc-grid">
        {perspectives.map((item) => {
          const rows = metrics.filter((metric) => metric.perspective === item.key)
          const counts = perspectiveCounts(links, item.key)
          return (
            <section key={item.key} className={`bsc-card ${item.tone}`}>
              <h2>{item.name}</h2>
              {rows.map((metric, index) => {
                const width = metric.rate == null ? 0 : Math.min(100, metric.rate)
                const auto = metric.auto_key === 'decision_rate'
                return (
                  <article key={metric.id} className="bsc-metric">
                    <button
                      type="button"
                      className="bsc-metric-main"
                      aria-expanded={openId === metric.id}
                      onClick={() => setOpenId((current) => (current === metric.id ? null : metric.id))}
                    >
                      <span>{metric.name}</span>
                      <b className="num">
                        {metric.rate != null ? `${formatGrouped(metric.rate)}%` : metric.waiting ? '실적 입력 대기' : '—'}
                      </b>
                      <span className="metric-bar">
                        <i style={{ width: `${width}%` }} />
                      </span>
                    </button>
                    {openId === metric.id ? <p className="bsc-why">{metric.why || '—'}</p> : null}
                    {'target' in metric ? (
                      <p className="bsc-amount">
                        목표 {amountText(metric.target, metric.unit)} · {metric.agg === 'sum' ? '누적 실적' : '최근 실적'}{' '}
                        {amountText(metric.actual, metric.unit)}
                      </p>
                    ) : null}
                    {chair && editing === metric.id ? (
                      <form className="meeting-form" onSubmit={(event) => void saveEdit(event)}>
                        <label>
                          이름
                          <input value={name} onChange={(event) => setName(event.target.value)} required />
                        </label>
                        <label>
                          단위
                          <input value={unit} onChange={(event) => setUnit(event.target.value)} required />
                        </label>
                        <label>
                          왜 중요한가
                          <input value={why} onChange={(event) => setWhy(event.target.value)} />
                        </label>
                        <label>
                          금액 공개
                          <select value={showAmount} onChange={(event) => setShowAmount(event.target.value)}>
                            <option value="1">공개</option>
                            <option value="0">숨김</option>
                          </select>
                        </label>
                        <label>
                          목표
                          <input value={target} onChange={(event) => setTarget(groupAmount(event.target.value))} inputMode="decimal" />
                        </label>
                        <label>
                          집계 방식
                          <select value={agg} onChange={(event) => setAgg(event.target.value === 'sum' ? 'sum' : 'last')}>
                            <option value="sum">누적 합산</option>
                            <option value="last">최근 값</option>
                          </select>
                        </label>
                        {auto ? null : (
                          <label>
                            실적
                            <input value={actual} onChange={(event) => setActual(groupAmount(event.target.value))} inputMode="decimal" />
                          </label>
                        )}
                        <div className="meeting-actions">
                          <button type="submit" className="action" disabled={busy}>
                            저장
                          </button>
                          <button type="button" className="action secondary" onClick={() => setEditing(null)}>
                            취소
                          </button>
                        </div>
                      </form>
                    ) : null}
                    {chair && !auto && editing !== metric.id && 'target' in metric ? (
                      <ActualQuick key={`${metric.id}-${(metric.months ?? []).join(',')}`} metric={metric} onSaved={reload} />
                    ) : null}
                    {chair ? (
                      <label className="share-switch">
                        <input
                          type="checkbox"
                          checked={metric.shared === 1}
                          onChange={() => {
                            const next = metric.shared === 1 ? 0 : 1
                            void fetch(`/api/strategy/${metric.id}/share`, {
                              method: 'POST',
                              cache: 'no-store',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ shared: next }),
                            }).then((res) => {
                              if (res.ok) void reload()
                            })
                          }}
                        />
                        위원에게 공유
                      </label>
                    ) : null}
                    {chair && editing !== metric.id ? (
                      <div className="meeting-actions">
                        <button
                          type="button"
                          className="action secondary"
                          disabled={index === 0}
                          onClick={() => void move(metric.id, 'up')}
                        >
                          위
                        </button>
                        <button
                          type="button"
                          className="action secondary"
                          disabled={index === rows.length - 1}
                          onClick={() => void move(metric.id, 'down')}
                        >
                          아래
                        </button>
                        <button type="button" className="action secondary" onClick={() => beginEdit(metric)}>
                          수정
                        </button>
                        <button type="button" className="action secondary" onClick={() => void remove(metric.id)}>
                          삭제
                        </button>
                      </div>
                    ) : null}
                  </article>
                )
              })}
              {chair && adding === item.key ? (
                <form className="meeting-form" onSubmit={(event) => void saveAdd(event, item.key)}>
                  <label>
                    이름
                    <input value={name} onChange={(event) => setName(event.target.value)} required />
                  </label>
                  <label>
                    단위
                    <input value={unit} onChange={(event) => setUnit(event.target.value)} required />
                  </label>
                  <label>
                    왜 중요한가
                    <input value={why} onChange={(event) => setWhy(event.target.value)} />
                  </label>
                  <label>
                    금액 공개
                    <select value={showAmount} onChange={(event) => setShowAmount(event.target.value)}>
                      <option value="1">공개</option>
                      <option value="0">숨김</option>
                    </select>
                  </label>
                  <label>
                    목표
                    <input value={target} onChange={(event) => setTarget(groupAmount(event.target.value))} inputMode="decimal" />
                  </label>
                  <label>
                    실적
                    <input value={actual} onChange={(event) => setActual(groupAmount(event.target.value))} inputMode="decimal" />
                  </label>
                  <div className="meeting-actions">
                    <button type="submit" className="action" disabled={busy}>
                      저장
                    </button>
                    <button type="button" className="action secondary" onClick={() => setAdding(null)}>
                      취소
                    </button>
                  </div>
                </form>
              ) : null}
              {chair && adding !== item.key && editing == null ? (
                <button type="button" className="action" onClick={() => beginAdd(item.key)}>
                  지표 추가
                </button>
              ) : null}
              <button type="button" className="bsc-decision-link" onClick={() => onDecisions(item.key)}>
                이 관점의 결정 {formatGrouped(counts.decisions)}건 · 연결 실행과제 완료 {formatGrouped(counts.done)}/
                {formatGrouped(counts.total)}
              </button>
            </section>
          )
        })}
      </div>
      </>
      ) : null}
    </div>
  )
}

type VideoMember = {
  email: string
  name: string
  role: string
  has_photo: number
  response: 'yes' | 'no' | null
}

type VideoCall = {
  id: string
  title: string
  scheduled_text: string | null
  link: string | null
  status: string
  created_by: string
  created_at: string
  my_response: 'yes' | 'no' | null
}

type VideoData = {
  call: VideoCall | null
  members: VideoMember[]
}

type VideoPast = {
  id: string
  title: string
  scheduled_text: string | null
}

function roParticle(word: string) {
  const last = [...word].pop() ?? ''
  const code = last.codePointAt(0) ?? 0
  if (code < 0xac00 || code > 0xd7a3) return '로'
  return (code - 0xac00) % 28 === 0 ? '로' : '으로'
}

function summonNotice(title: string, when: string) {
  const issue = title.trim() || '제목'
  const time = when.trim() || '일시'
  return `위원님께 APDI 대표 김종철입니다. ${issue}${roParticle(issue)} ${time}에 긴급 화상회의를 소집합니다. 회의 앱 → 화상에서 참석 여부를 알려 주시고 입장해 주십시오. APDI 대표 김종철 드림`
}

function VideoFace({ email, name, hasPhoto }: { email: string; name: string; hasPhoto: boolean }) {
  const [failed, setFailed] = useState(false)
  if (!hasPhoto || failed) {
    return <span className="video-face">{name.trim().slice(0, 1) || email.slice(0, 1)}</span>
  }
  return (
    <img
      className="video-face"
      alt=""
      src={`/api/members/photo?email=${encodeURIComponent(email)}`}
      onError={() => setFailed(true)}
    />
  )
}

function VideoCard({ person, live }: { person: VideoMember; live: boolean }) {
  const lead = person.role === 'chair'
  const tone = !live ? '' : person.response === 'yes' ? 'is-yes' : person.response === 'no' ? 'is-no' : 'is-wait'
  const label = person.response === 'yes' ? '참석' : person.response === 'no' ? '불참' : '미응답'
  return (
    <article className={['video-card', !live && lead ? 'is-chair' : '', tone].filter(Boolean).join(' ')}>
      <p className="video-card-kicker">{lead ? 'APDI · 의장' : 'APDI · 위원'}</p>
      <VideoFace email={person.email} name={person.name} hasPhoto={person.has_photo === 1} />
      <div>
        <p className="video-card-name">{person.name}</p>
        <p className="video-card-org">{lead ? 'APDI 대표' : 'APDI 최고전략회의'}</p>
      </div>
      {live ? <span className={`video-pill ${tone}`}>{label}</span> : null}
    </article>
  )
}

function VideoRoom({ chair }: { chair: boolean }) {
  const [data, setData] = useState<VideoData | null>(null)
  const [past, setPast] = useState<VideoPast[]>([])
  const [summon, setSummon] = useState(false)
  const [title, setTitle] = useState('')
  const [when, setWhen] = useState('')
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/video', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as VideoData) : null))
      .then((next) => {
        if (!cancelled && next) setData(next)
      })
      .catch(() => {})
    fetch('/api/video/history', { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as { calls: VideoPast[] }) : null))
      .then((next) => {
        if (!cancelled && next) setPast(next.calls)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [busy])

  const notice = summonNotice(title, when)

  async function copyNotice() {
    try {
      await navigator.clipboard.writeText(notice)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function shareNotice() {
    if (typeof navigator.share !== 'function') return
    try {
      await navigator.share({ text: notice })
    } catch {
      /* dismissed */
    }
  }

  async function createCall() {
    const issue = title.trim()
    if (!issue || busy) return
    setBusy(true)
    try {
      const res = await fetch('/api/video', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: issue,
          scheduled_text: when.trim(),
          link: link.trim(),
        }),
      })
      if (!res.ok) return
      setSummon(false)
    } finally {
      setBusy(false)
    }
  }

  async function answer(response: 'yes' | 'no') {
    if (busy) return
    setBusy(true)
    try {
      await fetch('/api/video/response', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response }),
      })
    } finally {
      setBusy(false)
    }
  }

  async function closeCall(id: string) {
    if (busy) return
    if (!window.confirm('소집을 종료할까요?')) return
    setBusy(true)
    try {
      await fetch(`/api/video/${id}/close`, { method: 'POST', cache: 'no-store' })
    } finally {
      setBusy(false)
    }
  }

  const call = data?.call ?? null
  const members = data?.members ?? []
  const yesCount = members.filter((person) => person.response === 'yes').length
  const noCount = members.filter((person) => person.response === 'no').length
  const waitCount = members.length - yesCount - noCount

  return (
    <section className={call ? 'video-room is-live' : 'video-room'}>
      <p className="video-kicker">STRATEGY ROOM · VIDEO</p>
      <h1>화상 전략회의실</h1>
      {call ? (
        <>
          <div className="video-live-head">
            <p className="video-live">
              <span className="video-live-dot" aria-hidden="true" />
              LIVE
            </p>
            <h2 className="video-live-title">{call.title}</h2>
            {call.scheduled_text ? <p className="video-live-when">{call.scheduled_text}</p> : null}
          </div>
          <div className="video-counts">
            <p className="video-count is-yes">
              <b>{yesCount}</b>
              <span>참석</span>
            </p>
            <p className="video-count is-no">
              <b>{noCount}</b>
              <span>불참</span>
            </p>
            <p className="video-count is-wait">
              <b>{waitCount}</b>
              <span>미응답</span>
            </p>
          </div>
          <div className="video-roster">
            {members.map((person) => (
              <VideoCard key={person.email} person={person} live />
            ))}
          </div>
          <div className="video-dock">
            <button
              type="button"
              className={call.my_response === 'yes' ? 'video-yes is-on' : 'video-yes'}
              disabled={busy}
              onClick={() => void answer('yes')}
            >
              참석합니다
            </button>
            <button
              type="button"
              className={call.my_response === 'no' ? 'video-no is-on' : 'video-no'}
              disabled={busy}
              onClick={() => void answer('no')}
            >
              불참합니다
            </button>
            {call.link ? (
              <a className="video-enter" href={call.link} target="_blank" rel="noreferrer">
                입장하기
              </a>
            ) : (
              <button type="button" className="video-enter" disabled>
                입장하기
              </button>
            )}
            {chair ? (
              <button type="button" className="video-end" disabled={busy} onClick={() => void closeCall(call.id)}>
                소집 종료
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <article className="video-idle">
            <div className="video-pulse" aria-hidden="true">
              <CameraIcon />
            </div>
            <h2>예정된 소집이 없습니다</h2>
            <p>중요한 이슈가 생기면 대표가 위원님들을 이곳으로 소집합니다</p>
          </article>
          <div className="video-roster-block">
            <h2>소속 위원</h2>
            <div className="video-roster">
              {members.map((person) => (
                <VideoCard key={person.email} person={person} live={false} />
              ))}
            </div>
          </div>
          {chair ? (
            <div className="video-summon">
              {summon ? (
                <form
                  className="video-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void createCall()
                  }}
                >
                  <label>
                    이슈 제목
                    <input value={title} onChange={(event) => setTitle(event.target.value)} required />
                  </label>
                  <label>
                    일시
                    <input value={when} onChange={(event) => setWhen(event.target.value)} placeholder="예: 오늘 21:00" />
                  </label>
                  <label>
                    화상 접속 링크
                    <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://" />
                  </label>
                  <p className="video-notice">{notice}</p>
                  <div className="video-form-actions">
                    <button type="button" className="video-side" onClick={() => void copyNotice()}>
                      복사
                    </button>
                    <button type="button" className="video-side" onClick={() => void shareNotice()}>
                      공유
                    </button>
                    {copied ? <span>복사했습니다</span> : null}
                  </div>
                  <button type="submit" className="video-go" disabled={busy || !title.trim()}>
                    소집하기
                  </button>
                </form>
              ) : (
                <button type="button" className="video-urgent" onClick={() => setSummon(true)}>
                  긴급 소집하기
                </button>
              )}
            </div>
          ) : null}
          <div className="video-history">
            <h2>지난 소집 기록</h2>
            {past.map((item) => (
              <article className="video-history-row" key={item.id}>
                <p>{item.title}</p>
                {item.scheduled_text ? <p className="video-history-when">{item.scheduled_text}</p> : null}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function JoinPage({ theme, onTheme }: { theme: ThemeName; onTheme: (theme: ThemeName) => void }) {
  const code = new URLSearchParams(window.location.search).get('code')?.trim() ?? ''
  const [view, setView] = useState<JoinView>(code ? 'loading' : 'invalid')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!code) return
    let cancelled = false
    fetch(`/api/join?code=${encodeURIComponent(code)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null
        return (await res.json()) as { state: JoinView }
      })
      .then((data) => {
        if (cancelled) return
        if (!data) {
          setView('invalid')
          return
        }
        setView(data.state)
      })
      .catch(() => {
        if (!cancelled) setView('invalid')
      })
    return () => {
      cancelled = true
    }
  }, [code])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/join', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, name, phone }),
      })
      if (!res.ok) {
        setView('invalid')
        return
      }
      const data = (await res.json()) as { state: JoinView }
      setView(data.state)
    } catch {
      setView('invalid')
    } finally {
      setBusy(false)
    }
  }

  if (view === 'loading') return <main />
  if (view === 'active') return <HomeScreen theme={theme} onTheme={onTheme} />

  return (
    <main className="join">
      <p className="notice">{joinNotice}</p>
      {view === 'waiting' ? (
        <>
          <p className="pending">승인 대기 중입니다</p>
          <p>가입 신청이 접수되었습니다. 대표가 승인하면 이 주소로 다시 들어오실 수 있습니다. 승인 전에는 다른 화면을 볼 수 없습니다.</p>
        </>
      ) : view === 'form' ? (
        <>
          <p className="join-hint">
            이메일로 온 인증번호로 로그인한 뒤, 이름과 연락처를 적고 '가입 신청'을 눌러 주세요. 대표가 확인해 승인하면 같은
            이메일로 다시 접속해 이용할 수 있습니다.
          </p>
          <form onSubmit={(event) => void submit(event)}>
          <label>
            이름
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            연락처
            <input value={phone} onChange={(event) => setPhone(event.target.value)} required />
          </label>
          <button type="submit" className="action" disabled={busy}>
            가입 신청
          </button>
        </form>
        </>
      ) : (
        <p className="pending">초대 링크로 먼저 가입해야 이용할 수 있습니다. 초대 링크는 대표에게 요청해 주세요.</p>
      )}
    </main>
  )
}
