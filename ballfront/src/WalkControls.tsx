import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import {
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Footprints,
  Gamepad2,
  Map as MapIcon,
  Rabbit,
  RotateCcw,
  RotateCw,
  User,
} from 'lucide-react'
import type { Lang } from './panels'
import { tr } from './labels'
import { resetOnInterrupt } from './scene/camera'
import { jump, type Walk } from './scene/walk'
import './walk.css'

export function WalkButton({ lang, walking, toggle }: { lang: Lang; walking: boolean; toggle: () => void }) {
  const t = tr(lang)
  const label = walking ? t('2D Harita', '2D Map') : t('3D Karakter', '3D Character')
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
          ? t(
              '2D haritaya geç (M) · Sağ tıkla yürü · Sağ tuşla sürükleyerek döndür',
              'Switch to 2D map (M) · Right-click to walk · Right-drag to orbit',
            )
          : t('3D perspektif görünümüne dön (M)', 'Return to 3D perspective view (M)')
      }
    >
      {walking ? <MapIcon /> : <Footprints />}
      <span>{label}</span>
      <kbd>M</kbd>
    </button>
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

type PadDir = 'up' | 'down' | 'left' | 'right' | 'spinLeft' | 'spinRight'

function PadButton({
  walk,
  dir,
  label,
  icon,
}: {
  walk: Walk
  dir: PadDir
  label: string
  icon: ReactNode
}) {
  const active = useRef<number | undefined>(undefined)
  const [held, setHeld] = useState(false)

  function apply(on: boolean) {
    if (dir === 'up') walk.stick.y = on ? -1 : walk.stick.y < 0 ? 0 : walk.stick.y
    else if (dir === 'down') walk.stick.y = on ? 1 : walk.stick.y > 0 ? 0 : walk.stick.y
    else if (dir === 'left') walk.stick.x = on ? -1 : walk.stick.x < 0 ? 0 : walk.stick.x
    else if (dir === 'right') walk.stick.x = on ? 1 : walk.stick.x > 0 ? 0 : walk.stick.x
    else if (dir === 'spinLeft') walk.spin = on ? 1 : walk.spin > 0 ? 0 : walk.spin
    else if (dir === 'spinRight') walk.spin = on ? -1 : walk.spin < 0 ? 0 : walk.spin
  }

  function releaseAll() {
    if (active.current === undefined) return
    active.current = undefined
    setHeld(false)
    apply(false)
  }

  useEffect(() => {
    const controller = new AbortController()
    resetOnInterrupt(releaseAll, controller.signal)
    return () => {
      controller.abort()
      releaseAll()
    }
  }, [walk, dir])

  return (
    <button
      type="button"
      className="walkPadBtn"
      aria-label={label}
      title={label}
      data-held={held || undefined}
      onPointerDown={(e) => {
        if (active.current !== undefined || e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        active.current = e.pointerId
        setHeld(true)
        apply(true)
      }}
      onPointerUp={(e) => {
        if (active.current === e.pointerId) releaseAll()
      }}
      onPointerCancel={(e) => {
        if (active.current === e.pointerId) releaseAll()
      }}
      onLostPointerCapture={(e) => {
        if (active.current === e.pointerId) releaseAll()
      }}
      onClick={(e) => e.currentTarget.blur()}
    >
      {icon}
    </button>
  )
}

type Controls = {
  map: boolean
  walk: Walk
  lang: Lang
  showAvatar: boolean
  onToggleAvatar: () => void
}
export function WalkControls({ map, walk, lang, showAvatar, onToggleAvatar }: Controls) {
  const t = tr(lang)
  const [padOpen, setPadOpen] = useState(false)
  return (
    <section
      className={map ? 'walkControls mapWalk' : 'walkControls'}
      aria-label={t('3D kamera ve karakter kontrolleri', '3D camera and character controls')}
    >
      {!map && (
        <>
          <div className="walkSwitches">
            <button
              type="button"
              className={'walkToggle' + (showAvatar ? ' active' : '')}
              aria-label={t('Karakteri göster', 'Show avatar')}
              aria-pressed={showAvatar}
              title={
                showAvatar
                  ? t('Beyaz karakteri gizle (Serbest 3D kameraya geç)', 'Hide character (Switch to Free 3D camera)')
                  : t('Beyaz 3D karakteri tekrar göster', 'Show white 3D character')
              }
              onClick={(e) => {
                e.currentTarget.blur()
                onToggleAvatar()
              }}
            >
              {showAvatar ? <User /> : <Eye />}
            </button>
            <button
              type="button"
              className={'walkToggle walkPadToggle' + (padOpen ? ' active' : '')}
              aria-label={t('Yön tuşlarını göster', 'Show navigation pad')}
              aria-pressed={padOpen}
              title={t('Ekrandaki 3D yön tuşlarını aç/kapat', 'Toggle on-screen 3D navigation pad')}
              onClick={(e) => {
                e.currentTarget.blur()
                setPadOpen((v) => !v)
              }}
            >
              <Gamepad2 />
            </button>
          </div>
          {padOpen && (
            <div
              className="walkPad"
              role="group"
              aria-label={t('3D yön tuşları', '3D navigation buttons')}
              onContextMenu={(e) => e.preventDefault()}
            >
              <PadButton walk={walk} dir="spinLeft" label={t('Kamerayı sola döndür (Q)', 'Rotate left (Q)')} icon={<RotateCcw />} />
              <PadButton walk={walk} dir="up" label={t('İleri git (↑ / W)', 'Move forward (↑ / W)')} icon={<ChevronUp />} />
              <PadButton walk={walk} dir="spinRight" label={t('Kamerayı sağa döndür (E)', 'Rotate right (E)')} icon={<RotateCw />} />
              <PadButton walk={walk} dir="left" label={t('Sola git (← / A)', 'Move left (← / A)')} icon={<ChevronLeft />} />
              <PadButton walk={walk} dir="down" label={t('Geri git (↓ / S)', 'Move backward (↓ / S)')} icon={<ChevronDown />} />
              <PadButton walk={walk} dir="right" label={t('Sağa git (→ / D)', 'Move right (→ / D)')} icon={<ChevronRight />} />
            </div>
          )}
        </>
      )}
      <div className="walkTouch" onContextMenu={(e) => e.preventDefault()}>
        <Stick walk={walk} label={t('Hareket kolu', 'Movement stick')} />
        <div className="walkActions">
          <ActionButton walk={walk} action="run" label={t('Koş', 'Run')} />
          {showAvatar && <ActionButton walk={walk} action="jump" label={t('Zıpla', 'Jump')} />}
        </div>
      </div>
    </section>
  )
}
