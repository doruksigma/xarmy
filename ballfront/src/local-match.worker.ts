import { setupOperation } from './operations'
import { operationByCode, type OperationCode } from './operation-list'
import { changes } from '../server/delta'
import { finished, readSnapshot, serialize, type Snapshot } from './local-snapshot'
import type { Slot } from './local-saves'
import { upgradeDiary } from './chronicle'
import { world as globalMap, nation, nations } from './atlas'
import type { Command, Difficulty } from './contract'
import { command, createGame, step } from './engine'
import type { Campaign, Patch, RoomInfo } from './protocol'
import { visionFor } from './vision'
import { claimGarrison } from './garrison'
import { setupThrace } from './thrace'
import { restoreTutorial } from './tutorial'
import { assignSquads } from './squads'

// Private sessions run entirely in this worker. No local state or results are
// accepted by the multiplayer service. Only a save includes the AI's full state.
type Request =
  | {
      op: 'start'
      mission?: 'THRACE' | OperationCode
      scenario?: 'barbarossa'
      name: string
      country: string
      difficulty: Difficulty
      training: boolean
    }
  | { op: 'cmd'; data: Command }
  | { op: 'switch'; data: string }
  | { op: 'resume'; data: string; code: Slot }
  | { op: 'pause'; data?: boolean }
  | { op: 'speed'; data: number }
  | { op: 'save' | 'replay' | 'ready' | 'leave' | 'resync' }

type Events = {
  world: Campaign
  delta: Patch
  save: { code: Slot; raw: string; exit: boolean }
  saveError: true
  notice: string
  expired: undefined
  paused: boolean
  speed: number
  ok: Command['type']
}
function emit<K extends keyof Events>(event: K, data: Events[K]) {
  self.postMessage({ event, data })
}

let session: Snapshot | undefined
let ready = false
let freshMatch = true
let localRound = 0
let delta = changes()
let frame = 0
let clock = 0
let speed = 1
let nextSave = 0
let timer: ReturnType<typeof setTimeout> | undefined

function save(s: Snapshot, exit = false) {
  if (!ready) return
  s.room.elapsed = s.game.elapsed
  // Serialization stays on the worker to avoid a large main-thread clone
  // and JSON walk at each autosave.
  try {
    emit('save', { code: s.room.code as Slot, raw: serialize(s), exit })
  } catch {
    emit('saveError', true)
  }
  nextSave = s.game.elapsed + 15
}

// Match the server's 100 ms integration steps (scaled by 1x-5x speed in solo mode).
// Never simulate a whole tab suspension in a single frame on return.
function tick() {
  const s = session
  if (!s || s.paused || finished(s)) return
  const stepMs = 100 / speed
  const now = performance.now()
  clock = Math.max(clock, now - Math.min(500, stepMs * 6))
  let publish = false
  let steps = 0
  while (now - clock >= stepMs && !finished(s) && steps < 6) {
    step(s.game, 0.1)
    clock += stepMs
    steps++
    if (++frame % 2 === 0) publish = true
  }
  if (publish || finished(s)) emit('delta', delta(visionFor(s.game, s.country)))
  if (finished(s) || s.game.elapsed >= nextSave) save(s)
  if (!finished(s)) timer = setTimeout(tick, Math.max(4, clock + stepMs - performance.now()))
}

function restartClock(s: Snapshot) {
  clearTimeout(timer)
  frame = 0
  clock = performance.now()
  emit('paused', s.paused)
  emit('speed', speed)
  if (ready && !s.paused && !finished(s)) timer = setTimeout(tick, Math.max(4, 100 / speed))
}

function world(s: Snapshot) {
  const game = visionFor(s.game, s.country)
  delta = changes()
  const { seq } = delta(game)
  s.room.elapsed = game.elapsed
  emit('world', { localRound, game, country: s.country, room: s.room, seq })
}

function open(s: Snapshot) {
  session = s
  world(s)
  restartClock(s)
  save(s)
}

self.onmessage = ({ data: req }: MessageEvent<Request>) => {
  if (req.op === 'replay') {
    if ((!session?.game.thrace && !session?.game.operation) || !finished(session)) return
    req = {
      op: 'start',
      name: session.game.players[session.country],
      country: session.country,
      difficulty: 'easy',
      training: false,
      mission: session.game.operation?.code ?? 'THRACE',
    }
  }
  if (req.op === 'start') {
    const operation = operationByCode(req.mission ?? '')
    if (
      req.mission &&
      (req.country !== (req.mission === 'THRACE' ? 'turkey' : operation?.country) || req.training)
    )
      return emit('notice', 'Geçersiz ülke')
    ready = false
    freshMatch = true
    localRound++
    if (!nations.some((n) => n.id === req.country)) return emit('notice', 'Geçersiz ülke')
    const difficulty = req.training || req.mission ? 'easy' : (req.difficulty ?? 'normal')
    if (req.scenario && (req.training || req.mission || !['germany', 'ussr'].includes(req.country)))
      return emit('notice', 'Geçersiz ülke')
    if (globalMap && (req.training || req.mission || req.scenario)) return emit('notice', 'Geçersiz istek')
    const game = createGame(difficulty, req.scenario, req.training || req.mission ? 'legacy' : undefined)
    game.players[req.country] = req.name || nation[req.country].tr
    const room: RoomInfo = {
      scenario: req.scenario,
      code: req.mission ?? (req.scenario ? 'EAST' : req.training ? 'TRAIN' : 'SOLO'),
      name: req.scenario ? 'Barbarossa 1941' : req.training ? 'Academy' : 'Ballfront 1936',
      difficulty,
      elapsed: 0,
      private: true,
      training: true,
      locked: false,
      count: 1,
      free: [],
    }
    const fresh = { game, country: req.country, room, paused: false }
    claimGarrison(fresh, req.country)
    if (room.code === 'THRACE') setupThrace(game)
    if (operation) setupOperation(game, operation.code)
    if (room.code === 'TRAIN') restoreTutorial(game, req.country)
    return open(fresh)
  }
  if (req.op === 'resume') {
    try {
      const saved = readSnapshot(req.data, req.code)
      if (saved && !finished(saved)) {
        freshMatch = false
        if (req.code === 'SOLO') upgradeDiary(saved.game)
        assignSquads(saved.game)
        if (saved.room.code === 'TRAIN') restoreTutorial(saved.game, saved.country)
        return open(saved)
      }
    } catch {
      // An invalid local save must not take down the menu's worker bridge.
    }
    return emit('expired', undefined)
  }
  const s = session
  if (!s) return
  if (req.op === 'ready' && !ready) {
    // The first working battle frame is the commit point for a new slot.
    // Neither simulation time nor autosaves can run during a failed GL startup.
    ready = true
    nextSave = s.game.elapsed + 15
    restartClock(s)
    if (freshMatch) save(s)
    return
  }
  if (req.op === 'switch') {
    if (s.room.code !== 'SOLO') return emit('notice', 'Geçersiz ülke')
    if (!Object.hasOwn(s.game.countries, req.data)) return emit('notice', 'Geçersiz ülke')
    if (finished(s)) return emit('notice', 'Oyun sona erdi')
    if (s.game.countries[req.data].fallen) return emit('notice', 'Ülke teslim oldu')
    const player = s.game.players[s.country]
    delete s.game.players[s.country]
    s.country = req.data
    claimGarrison(s, s.country)
    s.game.players[s.country] = player
    s.paused = false
    return open(s)
  }
  if (req.op === 'save') return save(s)
  if (req.op === 'resync') return world(s)
  if (req.op === 'speed') {
    const next = Math.max(1, Math.min(5, Math.round(Number(req.data) || 1)))
    if (next !== speed) {
      speed = next
      restartClock(s)
    } else emit('speed', speed)
    return
  }
  if (req.op === 'pause' || req.op === 'leave') {
    if (req.op === 'leave') speed = 1
    s.paused = req.op === 'pause' ? (req.data ?? !s.paused) : true
    restartClock(s)
    if (s.paused) save(s, req.op === 'leave')
    return
  }
  if (req.op === 'cmd') {
    if (!ready || s.paused || finished(s)) return emit('notice', 'Oyun duraklatıldı')
    const error = command(s.game, s.country, req.data)
    if (error) emit('notice', error)
    else {
      if (req.data.type === 'produce') emit('delta', delta(visionFor(s.game, s.country)))
      emit('ok', req.data.type)
    }
  }
}
