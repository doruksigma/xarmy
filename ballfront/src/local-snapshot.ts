import { validChronicle } from './chronicle'
import { timeline } from './calendar'
import { nation, countriesFor, regions } from './atlas'
import { archive, restore } from './campaign-storage'
import { kinds } from './contract'
import type { GarrisonHistory } from './garrison'
import { slots, type Slot } from './local-saves'
import { validOperation } from './operations'
import { operationByCode } from './operation-list'
import type { Campaign } from './protocol'
import { validProgress } from './squad-progress'

export type Snapshot = GarrisonHistory & Pick<Campaign, 'country' | 'room'> & { paused: boolean }

export function finished({ game, country }: Snapshot) {
  return (
    !!game.winners?.length ||
    (!!game.countries[country].fallen && !game.settlements.some((s) => s.loser === country))
  )
}

function validMode(s: Snapshot) {
  const { thrace: m, tutorial } = s.game
  if (s.game.chronicle && (s.room.code !== 'SOLO' || s.game.history || !validChronicle(s.game))) return false
  const h = s.game.history
  if (
    h &&
    (!Array.isArray(h.results) ||
      h.results.length > timeline.length ||
      !h.results.every((v) => ['accepted', 'declined', 'skipped'].includes(v)))
  )
    return false
  if (h?.pending) {
    const p = h.pending,
      e = timeline[h.results.length]
    if (!e || !Number.isSafeInteger(p.id) || !Number.isFinite(p.until) || ![e.from, e.to].includes(p.country))
      return false
  }
  if (operationByCode(s.room.code) || s.game.operation) {
    const op = s.game.operation
    return (
      !!op &&
      !m &&
      !tutorial &&
      !s.game.scenario &&
      !s.room.scenario &&
      !h &&
      s.room.code === op.code &&
      s.country === op.country &&
      validOperation(s.game)
    )
  }
  if (s.room.code === 'EAST' || s.game.scenario || s.room.scenario)
    return (
      s.room.code === 'EAST' &&
      s.room.scenario === 'barbarossa' &&
      s.game.scenario === 'barbarossa' &&
      !m &&
      !tutorial &&
      !h &&
      ['germany', 'ussr'].includes(s.country)
    )
  if (s.room.code === 'THRACE') {
    if (!m || tutorial || s.country !== 'turkey') return false
    return (
      regions[m.edirne]?.city === 'Edirne' &&
      regions[m.edirne].home === 'turkey' &&
      regions[m.istanbul]?.city === 'İstanbul' &&
      regions[m.istanbul].home === 'turkey' &&
      regions[m.burgaz]?.city === 'Burgaz' &&
      regions[m.burgaz].home === 'bulgaria' &&
      Number.isSafeInteger(m.cuts) &&
      m.cuts >= 0 &&
      [m.warAt, m.cutAt].every(
        (v) => v === undefined || (Number.isFinite(v) && v >= 0 && v <= s.game.elapsed + 1e-6),
      ) &&
      (m.warAt !== undefined
        ? s.game.wars.some((pair) => pair.includes('bulgaria') && pair.includes('turkey'))
        : s.game.justifications?.some(
            (j) => j.from === 'bulgaria' && j.to === 'turkey' && Number.isFinite(j.ready),
          ))
    )
  }
  return (
    !m &&
    (!tutorial ||
      (s.room.code === 'TRAIN' &&
        Number.isInteger(tutorial.step) &&
        tutorial.step >= 0 &&
        tutorial.step <= 7 &&
        (!tutorial.target || Object.hasOwn(nation, tutorial.target))))
  )
}

function validSave(s: Snapshot) {
  const g = s?.game
  return (
    g &&
    s.room?.training &&
    slots.some((code) => code === s.room.code) &&
    (!g.tutorial ||
      (s.room.code === 'TRAIN' &&
        Number.isInteger(g.tutorial.step) &&
        g.tutorial.step >= 0 &&
        g.tutorial.step <= 7)) &&
    validMode(s) &&
    Object.hasOwn(g.countries, s.country) &&
    !!g.players?.[s.country] &&
    typeof s.paused === 'boolean' &&
    Number.isFinite(g.elapsed) &&
    g.elapsed >= 0 &&
    ['easy', 'normal', 'hard'].includes(g.difficulty) &&
    Array.isArray(g.provinces) &&
    g.provinces.length === regions.length &&
    g.provinces.every((p) => p?.build && typeof p.owner === 'string') &&
    countriesFor(g).every((n) => {
      const c = g.countries?.[n.id]
      return Array.isArray(c?.queue) && c.stats && Object.values(c.squadProgress ?? {}).every(validProgress)
    }) &&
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
    g.units.every((u) => kinds.includes(u.kind) && Number.isFinite(u.hp)) &&
    [...g.units, ...g.commanders].every(
      (u) =>
        regions[u.region] &&
        Object.hasOwn(nation, u.owner) &&
        Number.isFinite(u.x) &&
        Number.isFinite(u.y) &&
        Array.isArray(u.path) &&
        u.path.every((id) => regions[id]),
    )
  )
}

export function readSnapshot(raw: string, slot?: Slot): Snapshot | undefined {
  try {
    const s = restore<Snapshot>(JSON.parse(raw))
    if (validSave(s) && (!slot || slot === s.room.code)) return s
  } catch {
    // Unknown atlases, corrupt JSON and incomplete records may still have a valid backup.
  }
}

export function serialize(s: Snapshot) {
  return JSON.stringify(archive(s))
}
