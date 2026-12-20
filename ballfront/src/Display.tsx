import { useSyncExternalStore } from 'react'
import { Maximize, Minimize } from 'lucide-react'
import { tr } from './labels'
import type { Lang } from './panels'
import { toast } from './store'

// Fullscreen the same-origin page's stage, not the child document. A child
// fullscreen element bypasses the parent's landscape transform on phones.
const host = window.frameElement?.closest<HTMLElement>('[data-ballfront-stage]')
const target = host ?? document.documentElement
const doc = target.ownerDocument
const screenOrientation = doc.defaultView?.screen.orientation as
  (ScreenOrientation & { lock?: (direction: 'landscape') => Promise<void> }) | undefined
const webkit = doc as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }
const safariTarget = target as HTMLElement & { webkitRequestFullscreen?: () => void }
const native = () => (doc.fullscreenElement ?? webkit.webkitFullscreenElement) === target
const expanded = () => native() || target.hasAttribute('data-expanded')
const events = new EventTarget()
let pending = false
let locked = false

function notify() {
  events.dispatchEvent(new Event('change'))
}
function subscribe(render: () => void) {
  events.addEventListener('change', render)
  return () => events.removeEventListener('change', render)
}
function release() {
  if (locked) {
    try {
      screenOrientation?.unlock()
    } catch {
      /* The browser may already have unlocked. */
    }
    locked = false
  }
  target.removeAttribute('data-expanded')
  target.setAttribute('data-windowed', '')
  notify()
}
function syncFullscreen() {
  if (!native()) release()
  else notify()
}
function watch() {
  doc.addEventListener('fullscreenchange', syncFullscreen)
  doc.addEventListener('webkitfullscreenchange', syncFullscreen)
}
watch()
window.addEventListener('pageshow', watch)
window.addEventListener('pagehide', () => {
  doc.removeEventListener('fullscreenchange', syncFullscreen)
  doc.removeEventListener('webkitfullscreenchange', syncFullscreen)
  release()
})

async function toggleDisplay(lang: Lang) {
  if (pending) return
  const t = tr(lang)
  pending = true
  try {
    if (expanded()) {
      if (native()) {
        if (doc.exitFullscreen) await doc.exitFullscreen()
        else webkit.webkitExitFullscreen?.()
      }
      release()
      return
    }
    target.removeAttribute('data-windowed')
    if (host) target.setAttribute('data-expanded', '')
    notify()
    try {
      if (target.requestFullscreen) await target.requestFullscreen()
      else if (safariTarget.webkitRequestFullscreen) safariTarget.webkitRequestFullscreen()
      else throw new Error('No native fullscreen')
    } catch {
      toast(
        host
          ? t(
              'Oyun sayfayı kaplıyor. Tarayıcı çubuğu görünür kalabilir.',
              'Page expanded. Browser controls may remain visible.',
            )
          : t('Tarayıcı tam ekranı desteklemiyor.', 'Fullscreen is unavailable.'),
      )
    }
    if (expanded() && matchMedia('(pointer: coarse)').matches && screenOrientation?.lock) {
      try {
        await screenOrientation.lock('landscape')
        locked = true
        if (!expanded()) release()
      } catch {
        /* The host keeps a landscape viewport through CSS. */
      }
    }
  } catch {
    toast(t('Tam ekrandan çıkmak için cihazın geri tuşunu kullan.', 'Use Back to exit fullscreen.'))
  } finally {
    pending = false
    notify()
  }
}

// Only called from a direct gesture. Never bounce back into fullscreen
// after someone has explicitly closed it or when a session reconnects.
export function expandForPlay(lang: Lang) {
  if (host && !expanded() && !target.hasAttribute('data-windowed') && matchMedia('(pointer: coarse)').matches)
    void toggleDisplay(lang)
}

export function DisplayButton({ lang, text = false }: { lang: Lang; text?: boolean }) {
  const full = useSyncExternalStore(subscribe, expanded)
  const t = tr(lang)
  const title = full ? t('Tam ekrandan çık', 'Exit fullscreen') : t('Tam ekran', 'Fullscreen')
  return (
    <button
      className={text ? 'displaySetting' : 'ico displayToggle'}
      onClick={() => void toggleDisplay(lang)}
      title={title}
      aria-label={title}
      aria-pressed={full}
    >
      {full ? <Minimize /> : <Maximize />}
      {text && title}
    </button>
  )
}
