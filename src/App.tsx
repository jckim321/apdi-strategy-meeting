import { useEffect, useState } from 'react'

const sections = [
  '홈',
  '회의',
  '안건함',
  '결정 추적판',
  '자료실',
  '회의록 보관소',
] as const

type Section = (typeof sections)[number]
type Gate = 'loading' | 'denied' | 'ready'

export default function App() {
  const [gate, setGate] = useState<Gate>('loading')
  const [name, setName] = useState('')
  const [section, setSection] = useState<Section>('홈')
  const [menuOpen, setMenuOpen] = useState(false)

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
        setGate('ready')
      })
      .catch(() => {
        if (!cancelled) setGate('denied')
      })

    return () => {
      cancelled = true
    }
  }, [])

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
        </nav>
      </aside>
      <main className="content">
        {section === '홈' ? (
          <>
            <h1>좋은 하루입니다, {name}님</h1>
            <div className="cards">
              <section className="card" />
              <section className="card" />
              <section className="card" />
            </div>
          </>
        ) : (
          <p className="pending">준비 중</p>
        )}
      </main>
    </div>
  )
}
