import { changes } from '../server/delta'
import { archive, restore } from './campaign-storage'
import { nation, nations, regions } from './atlas'
import type { Command, Difficulty, Game } from './contract'
import { command, createGame, step } from './engine'
import type { Campaign, Patch, RoomInfo } from './protocol'
import { visionFor } from './vision'
import { claimGarrison, type GarrisonHistory } from './garrison'
import { assignSquads } from './squads'

// Private sessions run entirely in this worker. No local state or results are
// accepted by the multiplayer service. Only a save includes the AI's full state.
type Snapshot = GarrisonHistory & Pick<Campaign, 'country' | 'room'> & { paused: boolean }
type Request =
  | { op: 'start'; name: string; country: string; difficulty: Difficulty; training: boolean }
  | { op: 'cmd'; data: Command }
  | { op: 'switch'; data: string }
  | { op: 'resume'; data: string | null }
  | { op: 'save' | 'pause' | 'resync' }

type Events = {
  world: Campaign
  delta: Patch
  save: string
  notice: string
  expired: undefined
  paused: boolean
  ok: Command['type']
}
function emit<K extends keyof Events>(event: K, data: Events[K]) {
  self.postMessage({ event, data })
}

let session: Snapshot | undefined
let delta = changes()
let frame = 0
let clock = 0
let nextSave = 0
let timer: ReturnType<typeof setTimeout> | undefined

function save(s: Snapshot) {
  s.room.elapsed = s.game.elapsed
  // Serialization stays on the worker to avoid a large main-thread clone
  // and JSON walk at each autosave.
  emit('save', JSON.stringify(archive(s)))
  nextSave = s.game.elapsed + 15
}

// Match the server's 100 ms integration steps and 200 ms network cadence.
// Never simulate a whole tab suspension in a single frame on return.
function tick() {
  const s = session
  if (!s || s.paused || s.game.winners) return
  const now = performance.now()
  clock = Math.max(clock, now - 500)
  let publish = false
  while (now - clock >= 100 && !s.game.winners) {
    step(s.game, 0.1)
    clock += 100
    if (++frame % 2 === 0) publish = true
  }
  if (publish || s.game.winners) emit('delta', delta(visionFor(s.game, s.country)))
  if (s.game.winners || s.game.elapsed >= nextSave) save(s)
  if (!s.game.winners) timer = setTimeout(tick, Math.max(0, clock + 100 - performance.now()))
}

function restartClock(s: Snapshot) {
  clearTimeout(timer)
  frame = 0
  clock = performance.now()
  emit('paused', s.paused)
  if (!s.paused && !s.game.winners) timer = setTimeout(tick, 100)
}

function world(s: Snapshot) {
  const game = visionFor(s.game, s.country)
  delta = changes()
  const { seq } = delta(game)
  s.room.elapsed = game.elapsed
  emit('world', { game, country: s.country, room: s.room, seq })
}

function open(s: Snapshot) {
  session = s
  world(s)
  restartClock(s)
  save(s)
}

function validSave(s: Snapshot) {
  const g = s?.game
  return (
    g &&
    s.room?.training &&
    (s.room.code === 'SOLO' || s.room.code === 'TRAIN') &&
    Object.hasOwn(nation, s.country) &&
    !!g.players?.[s.country] &&
    typeof s.paused === 'boolean' &&
    Number.isFinite(g.elapsed) &&
    g.elapsed >= 0 &&
    ['easy', 'normal', 'hard'].includes(g.difficulty) &&
    Array.isArray(g.provinces) &&
    g.provinces.length === regions.length &&
    nations.every((n) => g.countries?.[n.id]?.queue && g.countries[n.id].stats) &&
    [
      g.units,
      g.commanders,
      g.events,
      g.shots,
      g.offers,
      g.wars,
      g.alliances,
      g.pacts,
      g.access,
      g.justifications,
      g.settlements,
    ].every(Array.isArray) &&
    [...g.units, ...g.commanders].every(
      (u) =>
        regions[u.region] &&
        Object.hasOwn(nation, u.owner) &&
        Number.isFinite(u.x) &&
        Number.isFinite(u.y) &&
        Array.isArray(u.path),
    )
  )
}

self.onmessage = ({ data: req }: MessageEvent<Request>) => {
  if (req.op === 'start') {
    if (!Object.hasOwn(nation, req.country)) return emit('notice', 'Geçersiz ülke')
    const difficulty = req.training ? 'easy' : (req.difficulty ?? 'normal')
    const game = createGame(difficulty)
    game.players[req.country] = req.name || nation[req.country].tr
    const room: RoomInfo = {
      code: req.training ? 'TRAIN' : 'SOLO',
      name: req.training ? 'Academy' : 'Ballfront 1936',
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
    return open(fresh)
  }
  if (req.op === 'resume') {
    try {
      const saved = restore<Snapshot>(JSON.parse(req.data ?? 'null'))
      if (validSave(saved)) {
        assignSquads(saved.game)
        return open(saved)
      }
    } catch {
      // An invalid local save must not take down the menu's worker bridge.
    }
    return emit('expired', undefined)
  }
  const s = session
  if (!s) return
  if (req.op === 'switch') {
    if (!Object.hasOwn(nation, req.data)) return emit('notice', 'Geçersiz ülke')
    if (s.game.winners) return emit('notice', 'Oyun sona erdi')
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
  if (req.op === 'pause') {
    s.paused = !s.paused
    restartClock(s)
    return save(s)
  }
  if (req.op === 'cmd') {
    if (s.paused) return emit('notice', 'Oyun duraklatıldı')
    const error = command(s.game, s.country, req.data)
    if (error) emit('notice', error)
    else emit('ok', req.data.type)
  }
}
