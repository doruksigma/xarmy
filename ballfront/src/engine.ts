import { government } from './government'
import { beginChronicle, stepChronicle, decideChronicle } from './chronicle'
import { stepHistory, decide } from './history'
import { barbarossa } from './barbarossa'
import { stepOperation, resolveOperation } from './operations'
import { attackThrace, resolveThrace } from './thrace'
import { guidedCommand, reviewTutorial } from './tutorial'
import { allNations, nations as original, regions, states1941 } from './atlas'
import { ballAction } from './balls'
import { cleanStacks } from './stack-physics'
import { aiStep } from './ai'
import { armyAction, makeCommander, stepArmy } from './army'
import type { Command, Difficulty, Game, Kind, Point } from './contract'
import { diplomacyAction, stepDiplomacy } from './diplomacy'
import { birth, economyAction, stepEconomy, updateIncome } from './economy'
import { freeSlot, offset } from './ground-front'
import { navyAction, seaSpawn, stepNavy } from './navy'
import { spend } from './squad-progress'
import { assignSquads } from './squads'

const roster: Kind[] = [
  'infantry',
  'motor',
  'tank',
  'heavy',
  'artillery',
  'infantry',
  'infantry',
  'motor',
  'tank',
  'artillery',
]

export function createGame(
  difficulty: Difficulty = 'normal',
  scenario?: Game['scenario'],
  compatibility?: 'legacy',
): Game {
  const nations = scenario === 'barbarossa' ? allNations : original
  const g: Game = {
    elapsed: 0,
    difficulty,
    nextId: 1,
    players: {},
    countries: Object.fromEntries(nations.map((n) => [n.id, government()])),
    provinces: regions.map((r) => ({
      owner: r.home,
      build: {
        ...(r.city ? { barracks: 1 } : {}),
        ...(r.capital ? { barracks: 1, factory: 1, armor: 1, airfield: 1 } : {}),
        ...(r.port && seaSpawn(r.id) !== undefined ? { port: 1 } : {}),
      },
    })),
    units: [],
    commanders: [],
    wars: [],
    alliances: [],
    pacts: [],
    access: [],
    justifications: [],
    offers: [],
    settlements: [],
    events: [],
    shots: [],
  }
  if (scenario === 'barbarossa')
    for (const { capital } of states1941)
      Object.assign(g.provinces[capital].build, { barracks: 1, factory: 1, armor: 1, airfield: 1 })
  for (const { id, capital } of nations) {
    const commander = makeCommander(g, id, capital, '1. Ordu')
    const occupied: Point[] = [commander]
    for (let i = 0; i < roster.length; i++) {
      const unit = birth(g, id, capital, roster[i])
      Object.assign(unit, freeSlot(capital, offset(capital, i), occupied))
      occupied.push(unit)
      if (i < 5) unit.commander = commander.id
    }
    for (const [i, kind] of (['fighter', 'bomber'] as const).entries()) {
      const plane = birth(g, id, capital, kind)
      Object.assign(plane, offset(capital, roster.length + i))
    }
    const coast =
      regions.find((r) => r.home === id && g.provinces[r.id].build.port) ??
      regions.find((r) => r.home === id && seaSpawn(r.id) !== undefined)
    if (coast) {
      g.provinces[coast.id].build.port = 1
      birth(g, id, coast.id, 'destroyer')
    }
  }
  if (scenario === 'barbarossa') barbarossa(g, roster)
  else if (compatibility === 'legacy') g.history = { results: [] }
  else beginChronicle(g)
  assignSquads(g)
  updateIncome(g)
  return g
}

// Socket and AI actions use the same dispatcher. Identity comes from the
// authenticated seat, never from the body of a command.
export function command(g: Game, id: string, cmd: Command): string | null {
  if (g.winners) return 'Oyun sona erdi'
  if (!Object.hasOwn(g.countries, id) || g.countries[id].fallen) return 'Geçersiz ülke'
  if (!cmd || typeof cmd !== 'object') return 'Geçersiz emir'
  const participant = g.operation?.country ?? (g.thrace && 'turkey')
  if (participant && (id !== participant || ['diplomacy', 'respond', 'settle', 'history'].includes(cmd.type)))
    return 'Geçersiz emir'
  if (
    g.operation &&
    (cmd.type === 'balls' || cmd.type === 'order') &&
    ['guard', 'attack', 'advance'].includes(cmd.order) &&
    !cmd.border &&
    cmd.region === undefined
  )
    cmd = { ...cmd, border: g.operation.enemy }
  return g.tutorial ? guidedCommand(g, id, cmd, apply) : apply(g, id, cmd)
}

function apply(g: Game, id: string, cmd: Command): string | null {
  switch (cmd.type) {
    case 'history':
      return g.chronicle ? decideChronicle(g, id, cmd) : decide(g, id, cmd)
    case 'squadSkill':
      return spend(g, id, cmd)
    case 'squad':
    case 'disband':
    case 'balls':
    case 'split':
    case 'embark':
      return ballAction(g, id, cmd)
    case 'create':
    case 'rename':
    case 'assign':
    case 'remove':
    case 'order':
    case 'skill':
    case 'reinforce':
      return armyAction(g, id, cmd)
    case 'build':
    case 'research':
    case 'autoRecruit':
    case 'produce':
      return economyAction(g, id, cmd)
    case 'diplomacy':
    case 'respond':
    case 'settle':
      return diplomacyAction(g, id, cmd)
    case 'autoAir':
    case 'sortie':
    case 'fleet':
    case 'sail':
    case 'landing':
      return navyAction(g, id, cmd)
    default:
      return 'Geçersiz emir'
  }
}

function removeCasualties(g: Game) {
  let count = 0
  for (const u of g.units) {
    if (u.hp > 0) g.units[count++] = u
    else g.countries[u.owner].stats.lost++
  }
  g.units.length = count
}

// No independent timers. Long frame intervals are split so that a delayed
// callback cannot skip combat or complete an entire occupation in one tick.
export function step(g: Game, dt: number) {
  if (!Number.isFinite(dt)) return
  while (!g.winners && dt > 1e-8) {
    const quantum = Math.min(0.2, dt)
    dt -= quantum
    g.elapsed += quantum
    if (!g.operation && !g.thrace && !g.tutorial && !g.scenario) {
      if (g.chronicle) stepChronicle(g)
      else stepHistory(g)
    }
    stepEconomy(g, quantum)
    if (g.operation) stepOperation(g)
    else if (g.thrace) attackThrace(g)
    else aiStep(g, quantum, command)
    stepNavy(g, quantum)
    stepArmy(g, quantum)
    removeCasualties(g)
    cleanStacks(g)
    if (g.operation) resolveOperation(g, quantum)
    else if (g.thrace) resolveThrace(g)
    else stepDiplomacy(g, quantum)
    if (g.tutorial) reviewTutorial(g)
    if (g.shots.length) g.shots = g.shots.filter((s) => s.time >= g.elapsed - 1.5).slice(-300)
  }
}
