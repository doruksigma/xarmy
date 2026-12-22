import { regions } from './atlas'
import { aiProfiles } from './balance'
import { timeline, type HistoricalEvent, type HistoryState } from './calendar'
import type { Game, Command, Region } from './contract'
import { absorb, atWar, beginWar, blocked, notify, transfer } from './diplomacy'
import { updateIncome } from './economy'

const transylvania = new Set([
  'Satu Mare',
  'Maramures',
  'Bistrita-Nasaud',
  'Salaj',
  'Bihor',
  'Cluj',
  'Mures',
  'Harghita',
  'Covasna',
])
export function award(kind: HistoricalEvent['kind'], r: Region) {
  switch (kind) {
    case 'vienna1':
      return (
        r.home === 'czechoslovakia' &&
        (r.province === 'Slovensko' || r.province === 'Podkarpatská Rus') &&
        r.neighbors.some((i) => regions[i].home === 'hungary')
      )
    case 'vienna2':
      return r.home === 'romania' && transylvania.has(r.province ?? '')
    case 'sudeten':
      return (
        r.home === 'czechoslovakia' &&
        (r.province === 'Čechy' || r.province === 'Morava a Slezsko') &&
        r.neighbors.some((i) => regions[i].home === 'germany')
      )
    default:
      return false
  }
}
function eligible(g: Game, { from, to, kind }: HistoricalEvent) {
  if (
    [from, to].some(
      (id) => g.countries[id].fallen || g.countries[id].master || g.countries[id].surrender !== undefined,
    ) ||
    atWar(g, from, to)
  )
    return false
  if (kind === 'war' && blocked(g, from, to)) return false
  if (
    !regions.some(
      (r) => g.provinces[r.id].owner === from && r.neighbors.some((n) => g.provinces[n].owner === to),
    )
  )
    return false
  return (
    kind === 'war' ||
    kind === 'annex' ||
    kind === 'prague' ||
    regions.some((r) => g.provinces[r.id].owner === to && !g.provinces[r.id].attacker && award(kind, r))
  )
}
function complete(g: Game, outcome: HistoryState['results'][number]) {
  const h = g.history!,
    e = timeline[h.results.length]
  delete h.pending
  delete g.consentRoll
  h.results.push(outcome)
  if (outcome === 'skipped') return
  if (outcome === 'declined') {
    notify(g, e.tr + ' reddedildi.', e.en + ' declined.')
    return
  }
  if (e.kind === 'war') {
    beginWar(g, e.from, e.to)
    // Historical offensives consume the same global expansion window as AI plans.
    g.aiNextExpansion = g.elapsed + aiProfiles[g.difficulty].cooldown
  } else {
    if (e.kind === 'annex' || e.kind === 'prague') absorb(g, e.to, e.from)
    else
      for (const r of regions) {
        const p = g.provinces[r.id]
        if (p.owner === e.to && !p.attacker && award(e.kind, r)) transfer(g, r.id, e.from)
      }
    updateIncome(g)
  }
  notify(g, e.tr + ' · ' + e.detail.tr, e.en + ' · ' + e.detail.en)
}
function ask(g: Game, country: string) {
  g.history!.pending = { id: g.nextId++, country, until: g.elapsed + 45 }
}
function propose(g: Game, e: HistoricalEvent) {
  if (e.kind === 'war') return complete(g, 'accepted')
  if (g.players[e.to]) return ask(g, e.to)
  return complete(g, (g.consentRoll ?? Math.random()) < 0.9 ? 'accepted' : 'declined')
}
export function decide(g: Game, id: string, cmd: Extract<Command, { type: 'history' }>) {
  const h = g.history,
    p = h?.pending
  if (
    !h ||
    !p ||
    g.tutorial ||
    g.thrace ||
    g.scenario ||
    p.country !== id ||
    p.id !== cmd.id ||
    p.until <= g.elapsed ||
    typeof cmd.accept !== 'boolean'
  )
    return 'Geçersiz emir'
  const e = timeline[h.results.length]
  if (!eligible(g, e)) complete(g, 'skipped')
  else if (!cmd.accept) complete(g, 'declined')
  else if (id === e.from) propose(g, e)
  else complete(g, 'accepted')
  return null
}
export function stepHistory(g: Game) {
  // Old campaigns never run a backlog of historical events on first load.
  const h = (g.history ??= {
    results: timeline.filter((e) => e.at < g.elapsed).map(() => 'skipped' as const),
  })
  const e = timeline[h.results.length]
  if (!e || g.elapsed + 1e-7 < e.at) return
  if (h.pending) {
    if (h.pending.until <= g.elapsed) complete(g, 'declined')
    return
  }
  if (!eligible(g, e)) return complete(g, 'skipped')
  if (e.kind !== 'war') g.consentRoll = Math.random()
  if (g.players[e.from]) return ask(g, e.from)
  const profile = aiProfiles[g.difficulty]
  if (e.kind === 'war' && (g.wars.length >= profile.wars || g.elapsed < (g.aiNextExpansion ?? 0)))
    return complete(g, 'skipped')
  propose(g, e)
}
