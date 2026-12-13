import { useEffect } from 'react'
import { Icon, type IconName } from './components/Icons'
import { useStudyTracker } from './lib/studyTime'
import { useLibrary } from './lib/library'
import { useAutoSync } from './lib/sync'
import { useRoute } from './lib/router'
import { Home } from './screens/Home'
import { Import } from './screens/Import'
import { Library } from './screens/Library'
import { ItemView } from './screens/ItemView'
import { Nonstop } from './screens/Nonstop'
import { Practice } from './screens/Practice'
import { Records } from './screens/Records'
import { Shadow } from './screens/Shadow'
import { Start } from './screens/Start'

const TABS: { path: string; icon: IconName; name: string }[] = [
  { path: '/', icon: 'home', name: 'ホーム' },
  { path: '/library', icon: 'book', name: 'ライブラリ' },
  { path: '/records', icon: 'chart', name: '記録' },
]

export default function App() {
  const { path, params } = useRoute()
  useEffect(() => { scrollTo(0, 0) }, [path, params.toString()])
  const studying = path === '/practice' || path === '/nonstop' || path === '/item' || (path === '/shadow' && params.has('id'))
  useStudyTracker(studying)
  const { lib, reload } = useLibrary()
  useAutoSync(reload)
  if (!lib) return <div className="empty">読み込み中…</div>

  // a session screen is remounted per URL so its queue is fixed at start
  const key = `${path}?${params.toString()}`
  let screen: React.ReactNode
  switch (path) {
    case '/import': screen = <Import reload={reload} />; break
    case '/start': screen = <Start key={key} lib={lib} params={params} />; break
    case '/practice': screen = <Practice key={key} lib={lib} params={params} reload={reload} />; break
    case '/nonstop': screen = <Nonstop key={key} lib={lib} params={params} reload={reload} />; break
    case '/shadow': screen = <Shadow key={key} lib={lib} params={params} reload={reload} />; break
    case '/item': screen = <ItemView key={key} lib={lib} params={params} reload={reload} />; break
    case '/library': screen = <Library key={key} lib={lib} params={params} />; break
    case '/records': screen = <Records lib={lib} reload={reload} />; break
    default: screen = <Home lib={lib} />
  }
  const inSession = path === '/practice' || path === '/nonstop'
  return (
    <>
      {screen}
      {!inSession && (
        <nav className="tabs">
          {TABS.map(t => (
            <a key={t.path} href={`#${t.path}`} className={path === t.path || (t.path === '/library' && (path === '/start' || path === '/shadow')) ? 'on' : ''}>
              <Icon name={t.icon} size={22} />{t.name}
            </a>
          ))}
        </nav>
      )}
    </>
  )
}
