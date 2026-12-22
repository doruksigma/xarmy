import { useSyncExternalStore } from 'react'

type Status = 'checking' | 'loading' | 'ready' | 'failed'
let status: Status = 'checking'
const listeners = new Set<() => void>()
function publish(value: Status) {
  if (status === value) return
  status = value
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function useGraphicsStatus() {
  return useSyncExternalStore(subscribe, () => status)
}
export function useGraphicsReady() {
  return useGraphicsStatus() === 'ready'
}
export function canStartGraphics() {
  return status === 'ready'
}
export function whenGraphicsReady(fn: () => void) {
  function check() {
    if (canStartGraphics()) {
      off()
      fn()
    }
  }
  const off = subscribe(check)
  check()
  return off
}

export function probeGraphics() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (gl && !gl.isContextLost()) {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return publish('loading')
    }
  } catch {
    // Context creation itself can throw when GPU acceleration is disabled.
  }
  publish('failed')
}
export function graphicsFailed() {
  publish('failed')
}
export function graphicsRendered() {
  if (status === 'loading') publish('ready')
}
// The menu's first frame must never authorize writes by a newly mounted campaign.
export function mountGraphics() {
  if (status === 'checking') probeGraphics()
  return () => {
    if (status === 'ready') publish('loading')
  }
}
