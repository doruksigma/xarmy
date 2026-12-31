import type { OrthographicCamera } from 'three'
import { height, width, regions, nation } from '../atlas'
import type { Point, SceneProps } from '../contract'

export const GROUND = 0.38
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
const tau = Math.PI * 2
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
export function viewState() {
  return {
    x: width * 0.47,
    y: height * 0.52,
    angle: 0,
    az: 0,
    zoom: 20,
    sw: 0,
    sh: 0,
    pitch: 0.93,
    sin: 0,
    cos: 1,
    elevation: 1,
    lift: 1,
    focus: -1,
    increment: -1,
    mode: '',
    keys: new Set<string>(),
    reported: 0,
    lastX: -1,
    lastY: -1,
    drag: false,
    tx: 0,
    ty: 0,
    tz: 20,
  }
}
export type View = ReturnType<typeof viewState>
export function locate(x: number, y: number, view: View, altitude = GROUND) {
  const xx = x - view.x,
    yy = y - view.y
  return {
    x: view.sw * 0.5 + view.zoom * (xx * view.cos - yy * view.sin),
    y:
      view.sh * 0.5 +
      view.zoom * ((xx * view.sin + yy * view.cos) * view.elevation - (altitude - GROUND) * view.lift),
  }
}
export function unproject(p: Point, v: View) {
  const xx = (p.x - v.sw * 0.5) / v.zoom,
    yy = (p.y - v.sh * 0.5) / (v.zoom * v.elevation)
  return { x: v.x + xx * v.cos + yy * v.sin, y: v.y - xx * v.sin + yy * v.cos }
}
export function menuComposition(v: View) {
  const narrow = v.sw / v.sh < 1.1
  const aspect = v.sw / v.sh
  return {
    x: narrow ? 0.51 : 0.692,
    y: narrow ? Math.min(0.342, 0.225 + aspect * 0.18) : 0.774,
    scale: Math.min(narrow ? 0.78 : 1.08, aspect / (narrow ? 1.06 : 1.42)),
  }
}
function minZoom(v: View) {
  if (width === 360 && v.mode === 'select') return Math.min(v.sw / width, v.sh / height) * 0.5
  if (v.mode === 'play') return (Math.min(v.sw, v.sh) * 0.72) / Math.hypot(width, height)
  return Math.max(2.35, Math.min(v.sw / (width * 0.84), v.sh / (height * 0.72)))
}
function maxZoom(v: View) {
  if (v.mode === 'play') return Math.max(150, v.sh * 0.8)
  return Math.max(115, v.sh / 4.5)
}
function confine(v: View) {
  const margin = v.mode === 'select' ? (Math.max(v.sw, v.sh) * 0.31) / v.zoom : 0
  v.x = clamp(v.x, -margin, width)
  v.y = clamp(v.y, 0, height + margin)
  v.tx = clamp(v.tx, -margin, width)
  v.ty = clamp(v.ty, 0, height + margin)
  v.tz = clamp(v.tz, minZoom(v), maxZoom(v))
  v.zoom = clamp(v.zoom, minZoom(v), maxZoom(v))
}

export function cameraTick(
  v: View,
  props: SceneProps,
  cam: OrthographicCamera,
  w: number,
  h: number,
  clock: number,
  dt: number,
) {
  const mode = props.mode
  const changed = mode !== v.mode
  const resized = v.sw !== w || v.sh !== h
  v.sw = w
  v.sh = h
  v.mode = mode
  // The picker is a bottom sheet in portrait and a side panel in landscape.
  // Center the camera in the unoccluded area, both initially and on country focus.
  const portrait = w / h <= 1.1
  const panel = mode !== 'select' ? 0 : portrait ? h * 0.51 + 10 : Math.min(328, w * 0.94) + w * 0.03
  const panelX = portrait ? 0 : panel
  const panelY = portrait ? panel : 0
  const recenter = mode === 'select' && (changed || resized)
  if (changed || recenter) {
    const base = regions[nation[props.country]?.capital]
    v.zoom = v.tz =
      mode === 'play'
        ? clamp(Math.min(w / 19, h / 12), 24, 74)
        : Math.max(
            minZoom(v),
            Math.min(
              (w - panelX) / (width === 360 ? width * 1.02 : 97),
              (h - panelY) / (width === 360 ? height : 62),
            ),
          )
    v.x = v.tx = mode === 'play' && base ? base.x : (width === 360 ? 180 : 69) - panelX / (2 * v.zoom)
    v.y = v.ty = mode === 'play' && base ? base.y : (width === 360 ? 75 : 52) + panelY / (1.9 * v.zoom)
    v.angle = v.az = 0
    v.keys.clear()
    v.drag = false
  }
  if (mode === 'menu') {
    const t = reduceMotion() ? 0 : clock
    const center = menuComposition(v)
    v.zoom = clamp(h / 22, 13, 97)
    v.pitch = 0.312 + 0.008 * Math.cos(t * 0.11)
    v.angle = -0.14 + 0.12 * Math.sin(t * 0.12)
    v.sin = Math.sin(v.angle)
    v.cos = Math.cos(v.angle)
    v.elevation = Math.sin(v.pitch)
    v.lift = Math.cos(v.pitch)
    v.x = 0
    v.y = 0
    const d = unproject({ x: w * center.x, y: h * center.y }, v)
    v.x = 58 - d.x
    v.y = 55.5 - d.y
  } else {
    if (props.focus && (v.focus !== props.focus.key || changed || recenter)) {
      v.focus = props.focus.key
      v.tx = props.focus.x
      v.ty = props.focus.y
      if (props.focus.zoom) v.tz = props.focus.zoom
      if (mode === 'select') {
        v.az = 0
        v.tx -= panelX / (2 * v.tz)
        v.ty += panelY / (1.87 * v.tz)
      }
      v.drag = false
    }
    if (props.zoom && v.increment !== props.zoom.key) {
      v.increment = props.zoom.key
      v.tz *= props.zoom.by
    }
    v.az += (Number(v.keys.has('KeyE')) - Number(v.keys.has('KeyQ'))) * dt * 1.7
    confine(v)
    const k = v.drag || reduceMotion() ? 1 : 1 - Math.exp(-dt * 14)
    v.x += (v.tx - v.x) * k
    v.y += (v.ty - v.y) * k
    v.zoom += (v.tz - v.zoom) * k
    v.angle += (v.az - v.angle) * k
    v.pitch = 1.25 - clamp((v.zoom - 8) / 58, 0, 1) * 0.41
    v.sin = Math.sin(v.angle)
    v.cos = Math.cos(v.angle)
    v.elevation = Math.sin(v.pitch)
    v.lift = Math.cos(v.pitch)
    if (
      props.onCamera &&
      clock - v.reported > 0.12 &&
      Math.abs(v.lastX - v.x) + Math.abs(v.lastY - v.y) > 0.01
    ) {
      props.onCamera({ x: v.x, y: v.y })
      v.reported = clock
      v.lastX = v.x
      v.lastY = v.y
    }
  }
  if (cam.zoom !== v.zoom || cam.right !== w * 0.5 || cam.top !== h * 0.5) {
    cam.left = -w * 0.5
    cam.right = w * 0.5
    cam.top = h * 0.5
    cam.bottom = -h * 0.5
    cam.zoom = v.zoom
    cam.updateProjectionMatrix()
  }
  cam.position.set(v.x + v.lift * v.sin * 250, GROUND + v.elevation * 250, v.y + v.lift * v.cos * 250)
  cam.lookAt(v.x, GROUND, v.y)
}

export function bindControls(
  canvas: HTMLCanvasElement,
  v: View,
  click: (p: Point, touch: boolean) => void,
  cancel: () => void,
  hover: (p?: Point) => void,
  onWalk?: (p: Point) => void,
) {
  const ev = new AbortController(),
    signal = ev.signal
  // The only held inputs on the map are Q/E for rotation.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
      if (
        (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true],[aria-modal=true]')
      )
        return
      if (e.code !== 'KeyQ' && e.code !== 'KeyE') {
        if (e.code?.startsWith('Arrow')) e.preventDefault()
        return
      }
      e.preventDefault()
      if (!e.repeat) v.keys.add(e.code)
    },
    { signal },
  )
  window.addEventListener('keyup', (e) => v.keys.delete(e.code), { signal })
  const pointers = new Map<number, Point>()
  let start: Point | undefined,
    tapped = false,
    secondary = false
  function pointer(e: MouseEvent) {
    const r = canvas.getBoundingClientRect()
    return { x: ((e.clientX - r.left) * v.sw) / r.width, y: ((e.clientY - r.top) * v.sh) / r.height }
  }
  function midpoint() {
    const [a, b] = pointers.values()
    return b ? { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 } : a
  }
  function vector() {
    const [a, b] = pointers.values()
    return { length: Math.hypot(b.x - a.x, b.y - a.y), yaw: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  function adjust(anchor: Point, next: Point, ratio = 1, yaw = 0) {
    const from = unproject(anchor, v)
    v.tz = v.zoom = clamp(v.zoom * ratio, minZoom(v), maxZoom(v))
    v.pitch = 1.25 - clamp((v.zoom - 8) / 58, 0, 1) * 0.41
    v.elevation = Math.sin(v.pitch)
    v.lift = Math.cos(v.pitch)
    v.angle = v.az = (v.angle + yaw) % tau
    v.sin = Math.sin(v.angle)
    v.cos = Math.cos(v.angle)
    const to = unproject(next, v)
    v.tx = v.x += from.x - to.x
    v.ty = v.y += from.y - to.y
    confine(v)
  }
  canvas.tabIndex = 0
  canvas.style.touchAction = 'none'
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.button !== 0 && e.button !== 2) || pointers.size >= 2) return
      secondary = e.button === 2
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture?.(e.pointerId)
      const p = pointer(e)
      pointers.set(e.pointerId, p)
      start = p
      tapped = pointers.size === 1
      v.tx = v.x
      v.ty = v.y
      v.tz = v.zoom
      v.az = v.angle
      v.drag = true
    },
    { signal },
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!pointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse') hover(pointer(e))
        return
      }
      const p = pointer(e),
        base = midpoint(),
        before = pointers.size === 2 ? vector() : null
      if (tapped && start && Math.hypot(p.x - start.x, p.y - start.y) < (e.pointerType === 'mouse' ? 4 : 8))
        return
      pointers.set(e.pointerId, p)
      tapped = false
      // A left drag cancels the pending selection without moving the camera.
      if (e.pointerType === 'mouse' && !secondary) return
      const after = before ? vector() : null
      adjust(
        base,
        midpoint(),
        before && after ? after.length / Math.max(before.length, 1) : 1,
        after && before ? after.yaw - before.yaw : 0,
      )
    },
    { signal },
  )
  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return
    v.drag = pointers.size > 0
    if (e.type === 'pointerup' && tapped) {
      if (secondary && onWalk && e.pointerType === 'mouse' && !e.shiftKey) {
        onWalk(unproject(pointer(e),v))
        hover()
      } else if (secondary) cancel()
      else click(pointer(e), e.pointerType !== 'mouse')
    }
    tapped = false
    start = undefined
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(event, release, { signal })
  canvas.addEventListener('pointerleave', () => hover(), { signal })
  canvas.addEventListener(
    'contextmenu',
    (e) => {
      e.preventDefault()
    },
    { signal },
  )
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const p = pointer(e)
      adjust(p, p, Math.exp(clamp(-e.deltaY * (e.deltaMode ? 18 : 1) * 0.0015, -0.47, 0.47)))
    },
    { signal, passive: false },
  )
  const reset = () => {
    v.keys.clear()
    pointers.clear()
    start = undefined
    tapped = v.drag = false
  }
  resetOnInterrupt(reset, signal)
  return () => {
    ev.abort()
    reset()
  }
}

// Leave no held keys or pending tap after a rotation or tab switch.
export function resetOnInterrupt(reset: () => void, signal: AbortSignal, layout = reset) {
  window.addEventListener('blur', reset, { signal })
  window.addEventListener('orientationchange', reset, { signal })
  window.addEventListener('resize', layout, { signal })
  // The iframe can stay 844×390 when its parent stops rotating it.
  const page = window.frameElement?.ownerDocument
  page?.defaultView?.matchMedia?.('(orientation: portrait)')?.addEventListener?.('change', reset, { signal })
  page?.addEventListener?.('fullscreenchange', layout, { signal })
  window.screen.orientation?.addEventListener?.('change', reset, { signal })
  document.addEventListener('visibilitychange', reset, { signal })
}
