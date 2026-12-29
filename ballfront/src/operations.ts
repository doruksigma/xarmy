import { regions } from './atlas'
import { ballAction } from './balls'
import { landBall } from './balls-view'
import type { Game } from './contract'
import { atWar, diplomacyAction, notify } from './diplomacy'
import { updateIncome } from './economy'
import { offset } from './ground-front'
import { landPath } from './ground-routes'
import { missionRecruits } from './mission-recruits'
import { operationByCode, type OperationCode } from './operation-list'
import { settle } from './stack-physics'

export type Operation = {
  code: OperationCode
  country: string
  enemy: string
  base: number
  target: number
  reserve: number
  warAt: number
  until: number
  held: number
  reservesSent?: boolean
  loss?: 'base' | 'target' | 'deadline'
}

const troops = (g: Game, country: string) => g.units.filter((u) => u.owner === country && landBall(u))

function positions(code: OperationCode) {
  const op = operationByCode(code)
  if (!op) return
  const { country, enemy, kind } = op
  const city = (home: string, name: string) => regions.find((r) => r.home === home && r.city === name)
  const base = city(country, op.base)
  const target = city(kind === 'hold' ? country : enemy, op.target)
  const reserve = city(enemy, op.reserve)
  if (base && target && reserve) return { op, base, target, reserve }
}

export function validOperation(g: Game) {
  const m = g.operation
  if (!m || g.thrace || g.scenario || g.tutorial || g.history) return false
  const sites = positions(m.code)
  if (!sites) return false
  const { op, base, target, reserve } = sites
  if (
    op.country !== m.country ||
    op.enemy !== m.enemy ||
    m.base !== base.id ||
    m.target !== target.id ||
    m.reserve !== reserve.id ||
    m.warAt !== op.prep ||
    m.until !== op.prep + op.duration ||
    !Number.isFinite(m.held) ||
    m.held < 0 ||
    m.held > op.hold ||
    (m.reservesSent !== undefined && typeof m.reservesSent !== 'boolean')
  )
    return false
  if (g.elapsed + 1e-7 < m.warAt)
    return (
      !m.held &&
      !m.reservesSent &&
      !g.wars.length &&
      g.justifications.length === 1 &&
      g.justifications[0].from === m.enemy &&
      g.justifications[0].to === m.country &&
      g.justifications[0].ready === m.warAt
    )
  return g.wars.length === 1 && atWar(g, m.enemy, m.country)
}

export function setupOperation(g: Game, code: OperationCode) {
  const sites = positions(code)
  if (!sites || g.elapsed || g.operation || g.thrace || g.tutorial || g.scenario)
    throw new Error('Geçersiz operasyon')
  const { op, base, target, reserve } = sites
  const { country, enemy } = op
  const defender = op.kind === 'hold' ? country : enemy
  const attacker = op.kind === 'hold' ? enemy : country
  const staging = attacker === country ? base : reserve
  const relief = defender === country ? base : reserve
  if (
    !landPath(g, defender, relief.id, target.id) ||
    !target.neighbors.some((n) => g.provinces[n].owner === attacker && landPath(g, attacker, staging.id, n))
  )
    throw new Error('Kara bağlantısı yok · ' + code)
  delete g.chronicle
  delete g.history
  g.operation = {
    code,
    country,
    enemy,
    base: base.id,
    target: target.id,
    reserve: reserve.id,
    warAt: op.prep,
    until: op.prep + op.duration,
    held: 0,
  }
  const defenders = troops(g, country)
  for (const u of defenders) u.region = base.id
  settle(defenders, base)
  // Split the starting roster. Paid recruits join the same two waves.
  const rival = troops(g, enemy)
  for (const [i, u] of rival.entries()) {
    delete u.stack
    delete u.commander
    u.region = op.kind === 'take' && i < op.vanguard ? target.id : reserve.id
    Object.assign(u, offset(u.region, i))
  }
  for (const c of g.commanders) {
    if (c.owner !== country && c.owner !== enemy) continue
    c.region = c.owner === country ? base.id : reserve.id
    Object.assign(c, offset(c.region, 10))
  }
  if (op.fort) g.provinces[target.id].build.fort = op.fort
  g.justifications.push({ from: enemy, to: country, ready: op.prep })
  updateIncome(g)
}

export function stepOperation(g: Game) {
  const m = g.operation!
  let ids = missionRecruits(g, m.enemy, m.reserve)
  if (g.elapsed + 1e-7 < m.warAt) return
  const op = operationByCode(m.code)!
  if (!g.wars.length) {
    if (diplomacyAction(g, m.enemy, { type: 'diplomacy', action: 'war', target: m.country })) return
    // Preserve each mission's vanguard and reserve proportions as the army
    // grows during preparation. New wartime batches head straight to the front.
    const army = troops(g, m.enemy)
    ids = army.slice(0, Math.round((army.length * op.vanguard) / 10)).map((u) => u.id)
  }
  if (ids?.length)
    ballAction(g, m.enemy, { type: 'balls', order: 'attack', border: m.country, region: m.target, ids })
  if (m.reservesSent) return
  if (
    op.kind === 'hold' ? g.elapsed < m.warAt + op.duration * 0.45 : g.provinces[m.target].owner !== m.country
  )
    return
  ids = troops(g, m.enemy)
    .filter((u) => !u.commander && u.region === m.reserve)
    .map((u) => u.id)
  m.reservesSent = true
  if (!ids.length) return
  if (!ballAction(g, m.enemy, { type: 'balls', order: 'attack', border: m.country, region: m.target, ids })) {
    notify(g, 'Düşman yedekleri harekete geçti.', 'Enemy reserves are on the move.', m.country)
  }
}

export function resolveOperation(g: Game, dt: number) {
  const m = g.operation!
  if (g.elapsed + 1e-7 < m.warAt) return
  const op = operationByCode(m.code)!
  const held = g.provinces[m.target].owner === m.country
  const deadline = g.elapsed + 1e-7 >= m.until
  if (g.provinces[m.base].owner !== m.country) m.loss = 'base'
  else if (op.kind === 'hold' && !held) m.loss = 'target'
  else {
    m.held = held ? Math.min(op.hold, m.held + Math.min(dt, Math.max(0, g.elapsed - m.warAt))) : 0
    if (m.held + 1e-7 >= op.hold) g.winners = [m.country]
    else if (deadline) m.loss = 'deadline'
  }
  if (m.loss) g.winners = [m.enemy]
}
