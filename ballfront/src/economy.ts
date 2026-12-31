import { air, buildings, kinds, land, sea, techs, type RecruitPlan } from './contract'
import type { Building, Command, Country, Game, Kind, Production, Unit } from './contract'
import { affordableBatch, isSoldier, maxBatch } from './recruit'
import { regions, sectorValue } from './atlas'
import { config, stats } from './balance'
import { seaSpawn } from './navy'
import { notify } from './diplomacy'
import { arrive, mergeArrivals } from './stack-physics'
import { offset } from './ground-front'
import { assignSquads, retryRecruits } from './squads'

const basicCost: Record<Building, number> = {
  barracks: 160,
  armor: 380,
  factory: 300,
  fort: 180,
  airfield: 410,
  port: 300,
}
const payPeriod = config.day
export const maxQueue = 24
export { maxBatch }
export const autoRecruitPeriod = payPeriod
export const buildingCost = (building: Building, currentLevel: number) =>
  currentLevel >= 5 ? 0 : Math.round(basicCost[building] * (1 + currentLevel * 0.55))
export const researchCost = (currentLevel: number) => (currentLevel >= 5 ? 0 : 250 * currentLevel)
export const researchDuration = (currentLevel: number) => (currentLevel >= 5 ? 0 : 12 + 12 * currentLevel)
export function productionDuration(g: Game, country: string, region: number, kind: Kind) {
  const level = g.provinces[region]?.build[stats[kind].building] ?? 1
  const industry = g.countries[country].tech.industry
  return Math.ceil(stats[kind].duration / (1 + 0.18 * (level - 1) + 0.08 * (industry - 1)))
}

// The factory bonus is based on current ownership, even in occupied territory.
// Landlocked or oil-poor nations still have a small domestic reserve each day.
type Yield = { money: number; people: number; oil: number }
function yields(g: Game) {
  const result: Record<string, Yield> = {}
  for (const id of Object.keys(g.countries)) result[id] = { money: 65, people: 45, oil: 8 }
  for (let id = 0; id < g.provinces.length; id++) {
    const p = g.provinces[id]
    if (!p.owner) continue
    const r = regions[id],
      y = result[p.owner]
    const factory = p.build.factory ?? 0
    y.money += sectorValue + (r.city ? 9 : 0) + 17 * factory
    y.people += 0.12 * sectorValue + (r.city ? 2.88 : 0) + (p.build.barracks ?? 0)
    y.oil += (r.oil ? 6 : 0) + factory * 0.5
  }
  for (const id of Object.keys(result)) {
    const y = result[id],
      c = g.countries[id]
    if (c.fallen) {
      y.money = y.oil = y.people = 0
      continue
    }
    y.money = Math.floor(y.money * (1 + (c.tech.industry - 1) * 0.08) + 1e-8)
    y.oil = Math.floor(y.oil)
    y.people = Math.floor(y.people + 1e-8)
  }
  // A puppet sends a share of its income, never a share of existing savings.
  for (const [id, c] of Object.entries(g.countries))
    if (c.master && !g.countries[c.master].fallen) {
      const tax = Math.floor(result[id].money * 0.2)
      result[id].money -= tax
      result[c.master].money += tax
    }
  return result
}
export const income = (g: Game, country: string) => yields(g)[country]
export function updateIncome(g: Game, collect = false) {
  for (const [id, y] of Object.entries(yields(g))) {
    const country = g.countries[id]
    country.income = y.money
    if (collect) {
      country.money += y.money
      country.people += y.people
      country.oil += y.oil
    }
  }
}

export function birth(g: Game, country: string, region: number, kind: Kind): Unit {
  const naval = (sea as readonly Kind[]).includes(kind)
  const needsBase = naval || (air as readonly Kind[]).includes(kind)
  const spawn = naval ? seaSpawn(region) : region
  if (spawn === undefined) throw new Error('No navigable water beside port')
  const { x, y } = naval ? regions[spawn] : offset(spawn, g.nextId % 15)
  const u: Unit = {
    id: g.nextId++,
    owner: country,
    kind,
    region: spawn,
    x,
    y,
    hp: stats[kind].hp,
    morale: 100,
    cooldown: 0,
    path: [],
    ...(needsBase ? { base: region } : {}),
  }
  g.units.push(u)
  return u
}

function deliver(g: Game, id: string, region: number, kind: Kind, qty: number) {
  for (let i = 0; i < qty; i++) {
    const recruit = birth(g, id, region, kind)
    if (g.players[id]) arrive(g, recruit)
  }
  g.countries[id].stats.produced += qty
}

function owned(g: Game, id: string, region: number) {
  return Number.isSafeInteger(region) && g.provinces[region]?.owner === id && !g.provinces[region].attacker
}

function siteError(g: Game, id: string, kind: Kind, region: number) {
  if (!owned(g, id, region)) return 'Güvenli bir bölgeni seç'
  const { building } = stats[kind]
  if (!g.provinces[region].build[building]) return 'Gerekli bina yok'
  if (building === 'port' && seaSpawn(region) === undefined) return 'Denize kıyısı olan bir bölge seç'
}

export function autoRecruitError(g: Game, id: string, kind: Kind, region: number) {
  if (!isSoldier(kind)) return 'Geçersiz emir'
  return (
    siteError(g, id, kind, region) ??
    (affordableBatch(g.countries[id], kind) ? undefined : 'Kaynaklar yetersiz')
  )
}

function charge(c: Country, kind: Kind, qty: number) {
  const { cost, people, oil } = stats[kind]
  c.money -= cost * qty
  c.people -= people * qty
  c.oil -= oil * qty
}

// A target is per type, not per building. Changing the base or setting a
// target twice never replenishes the already filled part of this period.
function fillPlan(g: Game, id: string, kind: Kind, plan: RecruitPlan) {
  if (g.elapsed + 1e-7 >= plan.next) {
    // Disconnected seats can spend many days under AI control. Never charge
    // a backlog when a player returns or a siege lifts.
    plan.next += (1 + Math.floor((g.elapsed + 1e-7 - plan.next) / autoRecruitPeriod)) * autoRecruitPeriod
    plan.filled = 0
  }
  plan.remaining = Math.max(0, plan.qty - plan.filled)
  if (!plan.remaining || siteError(g, id, kind, plan.region)) return
  const c = g.countries[id]
  const batch = Math.min(plan.remaining, affordableBatch(c, kind))
  if (!batch) return
  charge(c, kind, batch)
  deliver(g, id, plan.region, kind, batch)
  plan.remaining -= batch
  plan.filled += batch
}

function assignNew(g: Game, first: number) {
  if (first === g.units.length) return
  assignSquads(g, first)
  mergeArrivals(g)
}

export function economyAction(g: Game, id: string, cmd: Command): string | null {
  const c = g.countries[id]
  switch (cmd.type) {
    case 'build': {
      const { building, region } = cmd
      if (!buildings.includes(building) || !owned(g, id, region)) return 'Güvenli bir bölgeni seç'
      if (building === 'port' && seaSpawn(region) === undefined) return 'Denize kıyısı olan bir bölge seç'
      const p = g.provinces[region],
        level = p.build[building] ?? 0
      if (level >= 5) return 'En yüksek seviye'
      const cost = buildingCost(building, level)
      if (c.money < cost) return 'Para yetersiz'
      c.money -= cost
      p.build[building] = level + 1
      updateIncome(g)
      return null
    }
    case 'autoRecruit': {
      const { kind, qty, region } = cmd
      if (
        !g.players[id] ||
        !isSoldier(kind) ||
        !Number.isSafeInteger(qty) ||
        qty < 0 ||
        qty > maxBatch ||
        !Number.isSafeInteger(region) ||
        !g.provinces[region]
      )
        return 'Geçersiz emir'
      if (!qty) {
        if (c.autoRecruit) delete c.autoRecruit[kind]
        return null
      }
      const existing = c.autoRecruit?.[kind]
      const error = siteError(g, id, kind, region)
      if (error && !(existing && existing.region === region && qty < existing.qty)) return error
      const plans = (c.autoRecruit ??= {})
      const plan = (plans[kind] = {
        region,
        qty,
        filled: existing?.filled ?? 0,
        remaining: 0,
        next: existing?.next ?? g.elapsed + autoRecruitPeriod,
      })
      const first = g.units.length
      fillPlan(g, id, kind, plan)
      assignNew(g, first)
      return null
    }
    case 'produce': {
      const { kind, qty, region } = cmd
      if (!kinds.includes(kind) || !Number.isSafeInteger(qty) || qty < 1 || qty > maxBatch)
        return 'Geçersiz emir'
      const error = siteError(g, id, kind, region)
      if (error) return error
      const duration = productionDuration(g, id, region, kind)
      if (duration && c.queue.length >= maxQueue) return 'Üretim kuyruğu dolu'
      if (affordableBatch(c, kind) < qty) return 'Kaynaklar yetersiz'
      charge(c, kind, qty)
      if (duration) {
        c.queue.push({ kind, qty, region, duration, remaining: duration })
      } else {
        // Attach the full batch to its squads and standing orders before the
        // command response, even if a save follows without a simulation step.
        const first = g.units.length
        deliver(g, id, region, kind, qty)
        assignNew(g, first)
      }
      return null
    }
    case 'research': {
      const tech = cmd.tech
      if (!techs.includes(tech)) return 'Geçersiz emir'
      if (c.research) return 'Araştırma sürüyor'
      const level = c.tech[tech]
      if (level >= 5) return 'En yüksek seviye'
      const cost = researchCost(level),
        duration = researchDuration(level)
      if (c.money < cost) return 'Para yetersiz'
      c.money -= cost
      c.research = { tech, remaining: duration, duration }
      return null
    }
    default:
      return 'Geçersiz emir'
  }
}

export function jobState(g: Game, id: string, job: Production): 'active' | 'waiting' | 'blocked' {
  const region = g.provinces[job.region],
    facility = stats[job.kind].building
  if (!region || region.owner !== id || !region.build[facility] || region.attacker) return 'blocked'
  for (const entry of g.countries[id].queue) {
    if (entry === job) return 'active'
    if (entry.region === job.region && stats[entry.kind].building === facility) return 'waiting'
  }
  return 'waiting'
}

function production(g: Game, id: string, c: Country, dt: number) {
  // Independent lines advance in parallel. A completed batch can pass only
  // its unused fraction of this tick to the following job at the same site.
  const budgets = new Map<string, number>(),
    keep: Production[] = []
  for (const job of c.queue) {
    const site = g.provinces[job.region],
      building = stats[job.kind].building
    if (site.owner !== id) continue
    if (!site.build[building] || site.attacker) {
      keep.push(job)
      continue
    }
    // Older saves may contain paid ground orders. Finish the outstanding
    // quantity once, on the first active tick the original site is secure.
    if (stats[job.kind].duration === 0) {
      if (Number.isSafeInteger(job.qty) && job.qty > 0 && job.qty <= maxBatch)
        deliver(g, id, job.region, job.kind, job.qty)
      continue
    }
    const line = job.region + ':' + building
    let available = budgets.get(line) ?? dt
    while (job.qty && available + 1e-7 >= job.remaining) {
      available = Math.max(0, available - job.remaining)
      deliver(g, id, job.region, job.kind, 1)
      job.qty--
      job.remaining = job.duration
    }
    if (job.qty) {
      job.remaining -= available
      keep.push(job)
      available = 0
    }
    budgets.set(line, available)
  }
  c.queue = keep
}

export function stepEconomy(g: Game, dt: number) {
  const firstRecruit = g.units.length
  const day = Math.floor((g.elapsed + 1e-7) / payPeriod)
  if (day !== Math.floor((g.elapsed - dt + 1e-7) / payPeriod)) updateIncome(g, true)
  for (const [id, c] of Object.entries(g.countries)) {
    if (c.fallen) continue
    if (c.research) {
      c.research.remaining -= dt
      if (c.research.remaining <= 1e-7) {
        const tech = c.research.tech
        c.tech[tech]++
        delete c.research
        if (tech === 'industry') updateIncome(g)
        notify(g, 'Araştırma tamamlandı.', 'Research completed.', id)
      }
    }
    if (c.waitingRecruits && Math.floor((g.elapsed + 1e-7) / 5) !== Math.floor((g.elapsed - dt + 1e-7) / 5))
      retryRecruits(g, id)
    if (c.autoRecruit && g.players[id]) {
      for (const kind of land) {
        const plan = c.autoRecruit[kind]
        if (plan && (plan.remaining || g.elapsed + 1e-7 >= plan.next)) fillPlan(g, id, kind, plan)
      }
    }
    if (c.queue.length) production(g, id, c, dt)
  }
  assignNew(g, firstRecruit)
}
