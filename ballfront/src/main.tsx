import { useShallow } from 'zustand/react/shallow'
import { createRoot } from 'react-dom/client'
import { useEffect, useRef } from 'react'
import { probeGraphics, useGraphicsStatus } from './graphics'
import { tr } from './labels'
import { get, site, socket, useStore } from './store'
import Menu from './Menu'
import Battle from './Battle'
import { translate } from './errors'
import { unlock, volume, music, audioGame, click } from './sound'
import './styles.css'
import './battle.css'
import './command.css'
import './graphics.css'
import './field.css'

document.addEventListener('pointerdown', unlock)
document.addEventListener('keydown', unlock)
document.addEventListener('click', (e) => {
  if ((e.target as Element)?.closest('button')) click()
})
function App() {
  const { lang, session, toast, paused, volume: level } = useStore(
    useShallow(({ lang, session, toast, paused, volume }) => ({ lang, session, toast, paused, volume })),
  )
  const status = useGraphicsStatus()
  const t = tr(lang)
  const room = session?.room.code
  const resync = useRef<string>(undefined)
  useEffect(() => {
    if (status === 'failed' && room) {
      const current = get()
      if (current.session?.room.training) {
        if (site) site.emit('pause', true)
        else if (!current.paused) socket.emit('pause')
      } else resync.current = room
      // Battle registers global shortcuts. Escape must not unpause behind this overlay.
      const stop = (e: KeyboardEvent) => e.stopPropagation()
      window.addEventListener('keydown', stop, true)
      return () => window.removeEventListener('keydown', stop, true)
    }
    if (status === 'ready' && resync.current) {
      if (room === resync.current) socket.emit('resync')
      resync.current = undefined
    }
  }, [status, room])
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
      {session ? (
        <Battle
          key={session.room.code + ':' + session.country + ':' + (session.localRound ?? 0)}
          {...session}
        />
      ) : (
        <Menu />
      )}
      {status === 'failed' && (
        <div className={session ? 'graphicsIssue covering' : 'graphicsIssue'}>
          <div className="glass stack" role="alert">
            <p>
              {t(
                '3D görüntü başlatılamadı. Tarayıcınızda WebGL 2 ve donanım hızlandırma ayarlarını kontrol edin.',
                '3D graphics could not start. Check your browser’s WebGL 2 and hardware acceleration settings.',
              )}
            </p>
            <button className="gold" onClick={probeGraphics}>
              {t('Yeniden dene', 'Retry')}
            </button>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="toast">
          {translate(toast, lang)}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
