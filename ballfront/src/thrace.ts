import { regions } from './atlas'
import { ballAction } from './balls'
import { landBall } from './balls-view'
import type { Game } from './contract'
import { diplomacyAction } from './diplomacy'
import { missionRecruits } from './mission-recruits'
import { landAt, landPath, pauseEntity } from './ground-routes'

const player = 'turkey',
  rival = 'bulgaria'
export const defenseDuration = 300
export const recoveryDuration = 45

function city(owner: string, name: string) {
  const site = regions.find((r) => r.home === owner && r.city === name)
  if (!site) throw new Error('Trakya · ' + name)
  return site.id
}

// A cached path is a witness, never a supply flag. Search the land graph
// again as soon as a tile on it is taken. No sea or foreign transit edges.
const corridors = new WeakMap<Game, number[]>()
export function connectedThrace(g: Game) {
  const { edirne, istanbul } = g.thrace!
  const controlled = (id: number) => g.provinces[id].owner === player
  if (!controlled(edirne) || !controlled(istanbul)) return false
  if (corridors.get(g)?.every(controlled)) return true
  const parents = new Map([[edirne, edirne]])
  for (const i of parents.keys()) {
    for (const n of regions[i].neighbors) {
      if (parents.has(n) || !landAt(n) || !controlled(n)) continue
      parents.set(n, i)
      if (n === istanbul) {
        const path = [n]
        for (let id = i; id !== edirne; id = parents.get(id)!) path.push(id)
        corridors.set(g, path)
        return true
      }
    }
  }
  return false
}

export function setupThrace(g: Game) {
  delete g.chronicle
  const edirne = city(player, 'Edirne'),
    istanbul = city(player, 'İstanbul'),
    burgaz = city(rival, 'Burgaz')
  g.thrace = { edirne, istanbul, burgaz, cuts: 0 }
  if (
    !connectedThrace(g) ||
    !regions[edirne].neighbors.some((n) => g.provinces[n].owner === rival && landPath(g, rival, burgaz, n))
  )
    throw new Error('Trakya · Kara yolu bulunamadı')
  // Keep two Bulgarian reserves in Sofia. The assault detachment must
  // actually march from Burgaz along the ordinary terrain and battle routes.
  const vanguard = g.units.filter((u) => u.owner === rival && landBall(u)).slice(0, 8)
  for (const unit of [
    ...g.units.filter((u) => u.owner === player && landBall(u)),
    ...vanguard,
    ...g.commanders,
  ]) {
    const site = unit.owner === player ? istanbul : unit.owner === rival ? burgaz : undefined
    if (site === undefined) continue
    pauseEntity(unit)
    unit.region = site
    unit.x = regions[site].x
    unit.y = regions[site].y
  }
  const failed = diplomacyAction(g, rival, { type: 'diplomacy', action: 'justify', target: player })
  if (failed) throw new Error(failed)
}

export function attackThrace(g: Game) {
  const m = g.thrace!
  let ids = missionRecruits(g, rival, m.burgaz)
  const opening = m.warAt === undefined
  if (opening) {
    const plan = g.justifications.find((j) => j.from === rival && j.to === player)
    if (!plan || g.elapsed + 1e-7 < plan.ready) return
    if (diplomacyAction(g, rival, { type: 'diplomacy', action: 'war', target: player })) return
    m.warAt = plan.ready
    ids = g.units.filter((u) => u.owner === rival && u.region === m.burgaz && landBall(u)).map((u) => u.id)
  }
  if (!ids?.length) return
  const failed = ballAction(g, rival, {
    type: 'balls',
    ids,
    order: 'attack',
    border: player,
    region: m.edirne,
  })
  if (failed && opening) throw new Error(failed)
}

export function resolveThrace(g: Game) {
  const m = g.thrace!
  if (m.warAt === undefined) return
  const deadline = g.elapsed + 1e-7 >= m.warAt + defenseDuration
  if (g.provinces[m.istanbul].owner !== player) m.loss = 'istanbul'
  else if (!connectedThrace(g)) {
    if (m.cutAt === undefined) {
      m.cutAt = g.elapsed
      m.cuts++
    }
    if (g.elapsed + 1e-7 >= m.cutAt + recoveryDuration) m.loss = 'cut'
    else if (deadline) m.loss = 'deadline'
  } else delete m.cutAt
  if (m.loss) g.winners = [rival]
  else if (deadline) g.winners = [player]
}
