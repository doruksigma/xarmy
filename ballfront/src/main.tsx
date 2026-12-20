import { createRoot } from 'react-dom/client'
import { useEffect } from 'react'
import { useStore } from './store'
import Menu from './Menu'
import Battle from './Battle'
import { translate } from './errors'
import { unlock, volume, music, audioGame, click } from './sound'
import './styles.css'
import './battle.css'
import './command.css'

document.addEventListener('pointerdown', unlock)
document.addEventListener('keydown', unlock)
document.addEventListener('click', (e) => {
  if ((e.target as Element)?.closest('button')) click()
})
function App() {
  const { lang, session, toast, paused, volume: level } = useStore()
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  useEffect(() => {
    volume(level)
  }, [level])
  useEffect(() => {
    music(paused ? 'off' : session ? 'game' : 'menu')
  }, [!!session, paused])
  useEffect(() => {
    if (session && !paused) audioGame(session.game, session.country)
  }, [session, paused])
  return (
    <>
      {session ? <Battle key={session.room.code + ':' + session.country} {...session} /> : <Menu />}
      {toast && (
        <div role="status" className="toast">
          {translate(toast, lang)}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
