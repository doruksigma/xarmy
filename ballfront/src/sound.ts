import type { Game, Kind } from './contract'

// The score, Foley and battle sounds are generated locally. One context and
// reusable noise buffers keep a large volley from spawning a mixer per unit.
type Mode = 'menu' | 'game' | 'off'
let mode: Mode = 'off'
let ctx: AudioContext | undefined
let master: GainNode,
  bed: GainNode,
  effects: GainNode,
  noise: AudioBuffer,
  horn: PeriodicWave,
  limiter: DynamicsCompressorNode
let level = 0.48,
  timer: number | undefined,
  beat = 0,
  next = 0
let elapsed = -1,
  lastShot = 0,
  lastOffer = 0,
  winner = '',
  own = ''
let nextTread = 0,
  nextPlane = 0,
  nextGun = 0,
  nextClick = 0
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

function gain(bus: AudioNode, at: number, peak: number, attack: number, life: number) {
  const node = ctx!.createGain()
  node.gain.setValueAtTime(0.00001, at)
  node.gain.exponentialRampToValueAtTime(peak, at + attack)
  node.gain.exponentialRampToValueAtTime(0.00001, at + life)
  node.connect(bus)
  return node
}

function note(
  bus: AudioNode,
  at: number,
  start: number,
  end: number,
  peak: number,
  attack: number,
  life: number,
  wave: OscillatorType | 'horn' = 'sine',
) {
  const o = ctx!.createOscillator()
  if (wave === 'horn') o.setPeriodicWave(horn)
  else o.type = wave
  o.frequency.setValueAtTime(start, at)
  o.frequency.exponentialRampToValueAtTime(end, at + life)
  o.connect(gain(bus, at, peak, attack, life))
  o.start(at)
  o.stop(at + life + 0.03)
}

function hiss(
  bus: AudioNode,
  at: number,
  peak: number,
  life: number,
  frequency: number,
  attack = 0.002,
  q = 0.7,
) {
  const s = ctx!.createBufferSource(),
    f = ctx!.createBiquadFilter()
  s.buffer = noise
  s.loop = true
  f.type = 'bandpass'
  f.Q.value = q
  f.frequency.setValueAtTime(frequency, at)
  f.frequency.exponentialRampToValueAtTime(Math.max(40, frequency * 0.32), at + life)
  s.connect(f)
  f.connect(gain(bus, at, peak, attack, life))
  s.start(at, Math.random() * 1.8)
  s.stop(at + life + 0.015)
}

function brass(bus: AudioNode, at: number, midi: number, volume: number, duration: number) {
  const f = hz(midi)
  note(bus, at, f * 0.996, f, volume, 0.085, duration, 'horn')
  note(bus, at + 0.032, f * 1.007, f * 1.004, volume * 0.46, 0.116, duration * 1.07, 'horn')
}
const harmony = [
  [38, 45, 53, 57],
  [34, 41, 50, 53],
  [41, 48, 53, 57],
  [36, 43, 52, 55],
  [38, 45, 53, 60],
  [34, 41, 50, 57],
  [33, 40, 49, 55],
  [33, 40, 49, 52],
]
const theme = [
  [62, 69, 65, 64],
  [62, 65, 69, 70],
  [69, 72, 69, 65],
  [67, 64, 60, 64],
  [65, 69, 74, 72],
  [70, 69, 65, 62],
  [64, 69, 67, 64],
  [61, 64, 69, 57],
]
function score() {
  if (!ctx || ctx.state !== 'running' || mode === 'off' || !level || document.hidden) return
  const now = ctx.currentTime,
    tempo = mode === 'menu' ? 0.694 : 0.94
  if (next < now - 0.05) next = now + 0.025
  while (next < now + 0.23) {
    const bar = Math.floor(beat / 4) % 8,
      i = beat % 4,
      chord = harmony[bar],
      t = next
    if (i === 0) {
      for (const n of chord) brass(bed, t, n, mode === 'menu' ? 0.081 : 0.031, 5 * tempo)
      // Low filtered wind and distant rumble join the game score.
      if (mode === 'game') hiss(bed, t, 0.36, 7, 302, 0.82)
    }
    if (mode === 'menu') {
      const pitch = theme[bar][i]
      if (i !== 3 || bar % 2 === 1) brass(bed, t, pitch, 0.066, i === 2 ? 1.63 : 1.04)
      note(bed, t, 124, 42, 0.118, 0.006, 0.48)
      if (i % 2) {
        hiss(bed, t, 0.09, 0.22, 3100)
        hiss(bed, t + tempo * 0.73, 0.052, 0.1, 2700)
      }
    } else {
      note(bed, t, hz(chord[i] + 12), hz(chord[i] + 12), 0.038, 0.074, 2.26, 'triangle')
      if (i === 0 && bar % 2 === 0) hiss(bed, t + 0.36, 0.088, 2.76, 100, 0.17)
    }
    beat++
    next += tempo
  }
}

function refresh() {
  if (!ctx) return
  window.clearInterval(timer)
  timer = undefined
  const audible = level > 0 && mode !== 'off' && !document.hidden
  master.gain.setTargetAtTime(audible ? level : 0, ctx.currentTime, 0.036)
  if (audible) {
    void ctx
      .resume()
      .then(score)
      .catch(() => {})
    timer = window.setInterval(score, 130)
  }
}

/** Unlock only from a trusted keyboard/pointer gesture. */
export function unlock() {
  if (typeof window === 'undefined' || !window.AudioContext) return
  if (ctx) {
    if (ctx.state !== 'running' && mode !== 'off' && level) void ctx.resume().catch(() => {})
    return
  }
  try {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0
    bed = ctx.createGain()
    effects = ctx.createGain()
    limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -14
    limiter.knee.value = 15
    limiter.ratio.value = 5
    bed.connect(limiter)
    effects.connect(limiter)
    limiter.connect(master)
    master.connect(ctx.destination)
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    horn = ctx.createPeriodicWave(
      new Float32Array(8),
      Float32Array.of(0, 1, 0.43, 0.23, 0.13, 0.07, 0.036, 0.012),
    )
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pagehide', () => {
      window.clearInterval(timer)
      if (ctx) void ctx.suspend().catch(() => {})
    })
    window.addEventListener('pageshow', refresh)
    refresh()
  } catch {
    ctx = undefined
  }
}

export function volume(value: number) {
  if (!Number.isFinite(value)) return
  level = Math.min(1, Math.max(0, value))
  refresh()
}

export function music(value: Mode) {
  if (mode === value) return
  mode = value
  beat = 0
  next = 0
  elapsed = -1
  lastOffer = 0
  lastShot = 0
  winner = ''
  if (ctx) {
    // A mode change cuts off only the outgoing score. A pending click or
    // confirmation sound may finish while the new view is opening.
    bed.disconnect()
    bed = ctx.createGain()
    bed.connect(limiter)
  }
  refresh()
}
function allowed() {
  return ctx && ctx.state === 'running' && mode !== 'off' && level > 0 && !document.hidden
}

export function click() {
  if (!allowed()) return
  const t = ctx!.currentTime
  if (t < nextClick) return
  nextClick = t + 0.042
  hiss(effects, t, 0.177, 0.067, 2750)
  note(effects, t, 740, 319, 0.075, 0.002, 0.059, 'triangle')
  note(effects, t + 0.027, 218, 119, 0.079, 0.001, 0.072)
}

function volley(kind: Kind, t: number) {
  const heavy = kind === 'artillery' || kind === 'heavy' || kind === 'bomber' || kind === 'battleship'
  const burst = kind === 'infantry' || kind === 'motor' || kind === 'fighter'
  for (let i = 0; i < (burst ? 3 : 1); i++) {
    const at = t + i * 0.073
    hiss(effects, at, burst ? 0.36 : 0.6, 0.135, 2150 + Math.random() * 1650)
    note(effects, at, burst ? 223 : 149, heavy ? 27 : 52, burst ? 0.14 : 0.38, 0.005, heavy ? 0.87 : 0.264)
    hiss(effects, at + 0.015, heavy ? 1.4 : 0.62, heavy ? 1.83 : 0.51, 460)
    hiss(effects, at + 0.18, heavy ? 0.69 : 0.21, 1.2, 840, 0.035)
  }
  if (heavy) {
    note(effects, t + 0.12, 76, 29, 0.17, 0.042, 1.7)
    hiss(effects, t + 0.261, 0.36, 1.65, 142, 0.081)
  }
}
function engine(t: number, plane: boolean) {
  if (plane) {
    for (const f of [78, 126, 157]) note(effects, t, f * 1.43, f * 0.87, 0.05, 0.32, 1.63, 'horn')
    hiss(effects, t, 0.31, 1.65, 970, 0.34)
  } else {
    note(effects, t, 59, 55, 0.115, 0.102, 1.52, 'horn')
    hiss(effects, t, 0.26, 1.32, 208, 0.09)
    for (let i = 0; i < 7; i++) hiss(effects, t + i * 0.094, 0.071, 0.102, 1640 + i * 11)
  }
}

/** Feed only the player's visibility-filtered snapshot. Fixed budgets bound
 * simultaneous salvos and engines even when a fleet or army moves together. */
export function audioGame(game: Game, country: string) {
  if (!allowed() || mode !== 'game') return
  const t = ctx!.currentTime
  if (own !== country || game.elapsed < elapsed) {
    lastShot = 0
    lastOffer = 0
    winner = ''
    own = country
  }
  elapsed = game.elapsed
  if (game.winners?.includes(country) && !winner) {
    winner = country
    for (const [i, midi] of [50, 57, 62, 65, 69, 74].entries())
      brass(effects, t + i * 0.182, midi, 0.27, 1.66)
  }
  let offer = 0
  for (const o of game.offers) if (o.to === country) offer = Math.max(offer, o.id)
  if (offer > lastOffer) {
    lastOffer = offer
    for (const [i, midi] of [74, 81].entries()) {
      note(effects, t + i * 0.115, hz(midi), hz(midi), 0.151, 0.003, 0.91)
      note(effects, t + i * 0.115, hz(midi) * 2.012, hz(midi) * 2.012, 0.042, 0.002, 0.34)
    }
  }
  let fired: Kind | undefined
  for (const s of game.shots)
    if (s.id > lastShot) {
      lastShot = s.id
      if (game.elapsed - s.time < 1.35) fired = s.kind
    }
  if (fired && t >= nextGun) {
    nextGun = t + 0.294
    volley(fired, t)
  }
  if (t < nextPlane && t < nextTread) return
  for (const u of game.units) {
    if (u.owner !== country) continue
    if (t >= nextTread && (u.kind === 'tank' || u.kind === 'heavy' || u.kind === 'motor') && u.path.length) {
      nextTread = t + 1.014
      engine(t, false)
    }
    if (t >= nextPlane && (u.kind === 'fighter' || u.kind === 'bomber') && u.mission) {
      nextPlane = t + 1.32
      engine(t, true)
    }
    if (t < nextPlane && t < nextTread) break
  }
}

export function frontChime() {
  if (!allowed() || mode !== 'game') return
  const t = ctx!.currentTime
  brass(effects,t,62,0.1,0.3)
  brass(effects,t+0.16,57,0.13,0.45)
}
