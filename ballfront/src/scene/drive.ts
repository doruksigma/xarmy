// Keyboard state lives with the avatar, not the camera or the current UI panel.
const directions = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD'])
const arrowMap: Record<string, string> = {
  ArrowUp: 'KeyW',
  ArrowDown: 'KeyS',
  ArrowLeft: 'KeyA',
  ArrowRight: 'KeyD',
}
const legacy: Record<number, string> = {
  37: 'KeyA',
  38: 'KeyW',
  39: 'KeyD',
  40: 'KeyS',
  65: 'KeyA',
  68: 'KeyD',
  69: 'KeyE',
  81: 'KeyQ',
  83: 'KeyS',
  87: 'KeyW',
}

export function movementCode(e: Pick<KeyboardEvent, 'code' | 'key' | 'keyCode'>) {
  // Support Arrow keys alongside WASD so speed-controller extensions hijacking A/S/D never block movement.
  if (e.code && arrowMap[e.code]) return arrowMap[e.code]
  if (e.key && arrowMap[e.key]) return arrowMap[e.key]
  // Support both a physical WASD cluster and the actual letters on remapped keyboards.
  if (directions.has(e.code)) return e.code
  if (e.code === 'KeyQ' || e.code === 'KeyE') return e.code
  if (/^[wasdqe]$/i.test(e.key)) return 'Key' + e.key.toUpperCase()
  if (e.code === 'Space' || e.key === ' ') return 'Space'
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.key === 'Shift') return 'ShiftLeft'
  if (!e.code || e.code === 'Unidentified') return legacy[e.keyCode] ?? e.key
  return e.code
}

export class Drive {
  readonly held = new Set<string>()
  private readonly unread = new Map<string, number>()
  private readonly taps = new Map<string, number>()
  x = 0
  y = 0

  press(code: string, time: number) {
    if (directions.has(code) && !this.held.has(code)) this.unread.set(code, time)
    this.held.add(code)
  }

  release(code: string, time: number) {
    this.held.delete(code)
    const start = this.unread.get(code)
    if (start === undefined) return
    this.unread.delete(code)
    // A press and release may both arrive between rendered frames. Count it once.
    const duration = Math.max(1 / 30, (time - start) / 1000)
    this.taps.set(code, Math.min(0.1, (this.taps.get(code) ?? 0) + duration))
  }

  clear() {
    this.held.clear()
    this.unread.clear()
    this.taps.clear()
    this.x = this.y = 0
  }

  private seconds(code: string, dt: number) {
    return this.held.has(code) ? dt : (this.taps.get(code) ?? 0)
  }

  // Integrate in camera-local space. The stick stays analog and diagonals
  // are bounded by the same speed as straight-line movement.
  sample(dt: number, stick: { x: number; y: number }, angle: number) {
    const x = this.seconds('KeyD', dt) - this.seconds('KeyA', dt) + stick.x * dt
    const y = this.seconds('KeyS', dt) - this.seconds('KeyW', dt) + stick.y * dt
    let limit = dt
    for (const seconds of this.taps.values()) limit = Math.max(limit, seconds)
    this.taps.clear()
    this.unread.clear()
    const distance = Math.hypot(x, y)
    const scale = distance > limit ? limit / distance : 1
    const sin = Math.sin(angle),
      cos = Math.cos(angle)
    this.x = (x * cos + y * sin) * scale
    this.y = (y * cos - x * sin) * scale
    return distance > 0
  }
}
