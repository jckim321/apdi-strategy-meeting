import { useEffect, useState, type FormEvent } from 'react'

const sections = [
  '홈',
  '회의',
  '안건함',
  '결정 추적판',
  '자료실',
  '회의록 보관소',
] as const

type Section = (typeof sections)[number] | '위원 관리'
type Gate = 'loading' | 'denied' | 'ready'
type JoinView = 'loading' | 'invalid' | 'form' | 'waiting' | 'active' | 'blocked'
type PendingPerson = { email: string; name: string; phone: string | null }
type ListedMember = { email: string; name: string; role: string; status: string }

const joinNotice =
  '카카오톡에서 여셨다면 오른쪽 위 메뉴 → 다른 브라우저로 열기 후 홈 화면에 추가해 주세요.'

function isJoinPath() {
  const path = window.location.pathname
  return path === '/join' || path === '/join/'
}

export default function App() {
  if (isJoinPath()) return <JoinPage />
  return <HomeScreen />
}

function HomeScreen() {
  const [gate, setGate] = useState<Gate>('loading')
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [section, setSection] = useState<Section>('홈')
  const [menuOpen, setMenuOpen] = useState(false)
  const [pendingCount, setPendingCount] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false

    fetch('/api/me')
      .then(async (res) => {
        if (!res.ok) return null
        return (await res.json()) as {
          name: string
          role: string
          status: string
        }
      })
      .then((member) => {
        if (cancelled) return
        if (!member || member.status !== 'active') {
          setGate('denied')
          return
        }
        setName(member.name)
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
    if (role !== 'chair' || section !== '홈') return
    let cancelled = false
    fetch('/api/members/pending', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null
        return (await res.json()) as PendingPerson[]
      })
      .then((rows) => {
        if (!cancelled && rows) setPendingCount(rows.length)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [role, section])

  if (gate === 'loading') return <main />

  if (gate === 'denied') {
    return (
      <main className="denied">
        <p>초대받은 분만 이용할 수 있습니다</p>
      </main>
    )
  }

  return (
    <div className="app">
      <aside className="nav">
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {section}
        </button>
        <nav className={menuOpen ? 'nav-list is-open' : 'nav-list'}>
          {sections.map((item) => (
            <button
              key={item}
              type="button"
              aria-current={section === item ? 'page' : undefined}
              onClick={() => {
                setSection(item)
                setMenuOpen(false)
              }}
            >
              {item}
            </button>
          ))}
          {role === 'chair' ? (
            <button
              type="button"
              aria-current={section === '위원 관리' ? 'page' : undefined}
              onClick={() => {
                setSection('위원 관리')
                setMenuOpen(false)
              }}
            >
              위원 관리
            </button>
          ) : null}
        </nav>
      </aside>
      <main className="content">
        {section === '홈' ? (
          <>
            <h1>좋은 하루입니다, {name}님</h1>
            {role === 'chair' && pendingCount !== null ? (
              <p className="waiting-count">가입 승인 대기 {pendingCount}명</p>
            ) : null}
            <div className="cards">
              <section className="card" />
              <section className="card" />
              <section className="card" />
            </div>
          </>
        ) : section === '위원 관리' ? (
          <ChairAdmin />
        ) : (
          <p className="pending">준비 중</p>
        )}
      </main>
    </div>
  )
}

function ChairAdmin() {
  const [link, setLink] = useState('')
  const [pending, setPending] = useState<PendingPerson[]>([])
  const [members, setMembers] = useState<ListedMember[]>([])
  const [busy, setBusy] = useState(false)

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
              <div>
                <p>{person.name}</p>
                <p className="meta">{person.email}</p>
              </div>
              {person.role !== 'chair' ? (
                <div className="actions">
                  {person.status === 'blocked' ? (
                    <button type="button" className="action" onClick={() => void act('/api/members/unblock', person.email)}>
                      차단 해제
                    </button>
                  ) : (
                    <button type="button" className="action secondary" onClick={() => void act('/api/members/block', person.email)}>
                      차단
                    </button>
                  )}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}

function JoinPage() {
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
  if (view === 'active') return <HomeScreen />

  return (
    <main className="join">
      <p className="notice">{joinNotice}</p>
      {view === 'waiting' ? (
        <p className="pending">승인 대기 중입니다</p>
      ) : view === 'form' ? (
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
      ) : (
        <p className="pending">초대받은 분만 이용할 수 있습니다</p>
      )}
    </main>
  )
}
