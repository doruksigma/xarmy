import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowUp, Footprints, Map as MapIcon, Navigation2, Rabbit } from 'lucide-react'
import { nation, provinceLabel, regions } from './atlas'
import type { Lang } from './panels'
import { tr } from './labels'
import { resetOnInterrupt } from './scene/camera'
import { jump, type Walk } from './scene/walk'
import { groundRegion } from './scene/walkground'
import type { Game } from './contract'
import './walk.css'

export function WalkButton({ lang, walking, toggle }: { lang: Lang; walking: boolean; toggle: () => void }) {
  const t = tr(lang)
  const label = walking ? t('2D Harita', '2D Map') : t('Roblox 3D', 'Roblox 3D')
  return (
    <button
      className={walking ? 'walkExit' : 'walkEnter'}
      aria-label={label}
      onClick={(e) => {
        e.currentTarget.blur()
        toggle()
      }}
      aria-keyshortcuts="M"
      title={
        walking
          ? t('2D haritaya geç (M) · WASD: Yürü · Sağ tık sürükle: Kamera', 'Switch to 2D map (M) · WASD: Walk · Right-drag: Orbit')
          : t('Roblox 3D karakter kamerasına dön (M)', 'Return to Roblox 3D character view (M)')
      }
    >
      {walking ? <MapIcon /> : <Footprints />}
      <span>{label}</span>
      <kbd>M</kbd>
    </button>
  )
}

function Bearing({ walk }: { walk: Walk }) {
  const text = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let previous = -1
    const update = () => {
      const angle = ((Math.round((-walk.azimuth * 180) / Math.PI) % 360) + 360) % 360
      if (!text.current || previous === angle) return
      previous = angle
      text.current.textContent = String(angle).padStart(3, '0') + '°'
      text.current.parentElement?.style.setProperty('--north', -angle + 'deg')
    }
    update()
    const timer = window.setInterval(update, 85)
    return () => window.clearInterval(timer)
  }, [walk])
  return (
    <span className="heading">
      <Navigation2 />
      <span className="walkBearing" ref={text} />
    </span>
  )
}

function Stick({ walk, label }: { walk: Walk; label: string }) {
  const active = useRef<number | undefined>(undefined)
  const nub = useRef<HTMLSpanElement>(null)
  function move(e: PointerEvent<HTMLDivElement>) {
    if (active.current !== e.pointerId || !nub.current) return
    const rect = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - rect.left - rect.width / 2
    const dy = e.clientY - rect.top - rect.height / 2
    const radius = rect.width * 0.32
    const len = Math.hypot(dx, dy)
    const factor = len < 5 ? 0 : 1 / Math.max(radius, len)
    walk.stick.x = dx * factor
    walk.stick.y = dy * factor
    nub.current.style.transform = `translate(${radius * walk.stick.x}px,${radius * walk.stick.y}px)`
  }
  function reset() {
    active.current = undefined
    walk.stick.x = walk.stick.y = 0
    if (nub.current) nub.current.style.transform = ''
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    if (active.current === e.pointerId) reset()
  }
  useEffect(() => {
    const controller = new AbortController()
    resetOnInterrupt(reset, controller.signal)
    return () => {
      controller.abort()
      reset()
    }
  }, [walk])
  return (
    <div
      className="walkStick"
      role="group"
      aria-label={label}
      onPointerDown={(e) => {
        if (active.current !== undefined || e.button !== 0) return
        e.preventDefault()
        active.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <span ref={nub} />
    </div>
  )
}

function ActionButton({ walk, action, label }: { walk: Walk; action: 'run' | 'jump'; label: string }) {
  const active = useRef<number | 'keyboard' | undefined>(undefined)
  const [held, setHeld] = useState(false)
  const run = action === 'run'
  function press(source: number | 'keyboard') {
    active.current = source
    setHeld(true)
    if (run) walk.sprint = true
    else jump(walk)
  }
  function reset() {
    if (active.current === undefined) return
    active.current = undefined
    setHeld(false)
    if (run) walk.sprint = false
  }
  function release(e: PointerEvent<HTMLButtonElement>) {
    if (active.current === e.pointerId) reset()
  }
  useEffect(() => {
    const controller = new AbortController()
    resetOnInterrupt(reset, controller.signal)
    return () => {
      controller.abort()
      reset()
    }
  }, [walk, run])
  return (
    <button
      type="button"
      aria-label={label}
      aria-keyshortcuts={run ? 'Shift' : 'Space'}
      data-held={held || undefined}
      onPointerDown={(e) => {
        if (active.current !== undefined || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        press(e.pointerId)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        e.preventDefault()
        if (!e.repeat && active.current === undefined) press('keyboard')
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' && active.current === 'keyboard') reset()
      }}
      onBlur={() => {
        if (active.current === 'keyboard') reset()
      }}
    >
      {run ? <Rabbit /> : <ArrowUp />}
      <span>{label}</span>
    </button>
  )
}

type Controls = { map: boolean; walk: Walk; lang: Lang; game: Game }
export function WalkControls({ map, walk, lang, game }: Controls) {
  const t = tr(lang)
  const id = map ? undefined : groundRegion(walk.pose)
  const water = id !== undefined && regions[id].terrain === 'sea'
  const owner = id !== undefined && nation[game.provinces[id].owner]
  const place = id !== undefined && (provinceLabel(id) || regions[id].province)
  return (
    <section
      className={map ? 'walkControls mapWalk' : 'walkControls'}
      aria-label={t('Karakter kontrolleri', 'Character controls')}
    >
      {!map && (
        <>
          <div className="walkBar">
            <Bearing walk={walk} />
            {water && <span className="walkPlace">{t('Deniz', 'Sea')}</span>}
            {!water && owner && (
              <span className="walkPlace">
                {place && place !== owner[lang] ? place + ' · ' : ''}
                {owner[lang]}
              </span>
            )}
          </div>
          <div className="walkHelp glass">
            <span>
              <kbd>WASD</kbd> {t('Yürü', 'Walk')}
            </span>
            <span>
              <kbd>{t('Sağ tuş', 'RMB')}</kbd> {t('Basılı tut ve sürükle', 'Hold and drag')}
            </span>
            <span>
              <kbd>Shift</kbd> {t('Koş', 'Run')}
            </span>
            <span>
              <kbd>Boşluk</kbd> {t('Zıpla', 'Jump')}
            </span>
          </div>
        </>
      )}
      <div className="walkTouch" onContextMenu={(e) => e.preventDefault()}>
        <Stick walk={walk} label={t('Hareket kolu', 'Movement stick')} />
        <div className="walkActions">
          <ActionButton walk={walk} action="run" label={t('Koş', 'Run')} />
          <ActionButton walk={walk} action="jump" label={t('Zıpla', 'Jump')} />
        </div>
      </div>
    </section>
  )
}
