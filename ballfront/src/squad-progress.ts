import {
  land,
  skills,
  type Command,
  type Commander,
  type Game,
  type SquadProgress,
  type Unit,
} from './contract'
import { notify } from './diplomacy'

export const levelCap = 10
export const xpPerLevel = 100
const rank = (xp: number) => Math.min(levelCap, 1 + Math.floor(xp / xpPerLevel))

export function newProgress(name: string): SquadProgress {
  return {
    name,
    xp: 0,
    level: 1,
    points: 0,
    skills: { attack: 0, defense: 0, speed: 0, morale: 0, artillery: 0, armor: 0 },
  }
}

// A temporary controller may include several armies and can disappear while
// soldiers wait in a city. Never borrow the controller's bonuses in either case.
export function leadership(g: Game, u: Unit, route?: Commander): SquadProgress | undefined {
  if (u.squad) return g.countries[u.owner].squadProgress?.[u.squad]
  return route?.manual ? undefined : route
}

function record(g: Game, owner: string, squad: number | undefined, p: SquadProgress) {
  const stats = g.countries[owner].stats
  if (p.xp && p.xp >= (stats.best?.xp ?? 0))
    stats.best = { ...(squad ? { squad } : {}), name: p.name, xp: p.xp, level: p.level }
}

export function earn(g: Game, u: Unit, route: Commander | undefined, value: number) {
  const p = leadership(g, u, route)
  if (!p) return
  p.xp += value
  const previous = p.level
  p.level = rank(p.xp)
  record(g, u.owner, u.squad, p)
  if (p.level <= previous) return
  p.points += p.level - previous
  notify(g, p.name + ' seviye ' + p.level + ' oldu.', p.name + ' reached level ' + p.level + '.', u.owner)
}

export function spend(g: Game, owner: string, cmd: Extract<Command, { type: 'squadSkill' }>) {
  const p = g.countries[owner].squadProgress?.[cmd.id]
  if (
    !Number.isSafeInteger(cmd.id) ||
    !p ||
    !skills.includes(cmd.skill) ||
    !g.units.some(
      (u) =>
        u.owner === owner && u.hp > 0 && u.squad === cmd.id && (land as readonly string[]).includes(u.kind),
    )
  )
    return 'Geçersiz emir'
  // Number of points spent only increases, even after the next level-up.
  if (p.points < 1 || cmd.spent !== p.level - 1 - p.points) return 'Özellik puanı yok'
  p.points--
  p.skills[cmd.skill]++
  return null
}

export function validProgress(p: SquadProgress) {
  return (
    p &&
    Number.isSafeInteger(p.xp) &&
    p.xp >= 0 &&
    rank(p.xp) === p.level &&
    typeof p.name === 'string' &&
    Number.isInteger(p.points) &&
    p.points >= 0 &&
    skills.every((s) => Number.isInteger(p.skills?.[s]) && p.skills[s] >= 0) &&
    skills.reduce((sum, s) => sum + p.skills[s], p.points) === p.level - 1
  )
}

// Old campaigns stored XP on route controllers. Only credit a controller if
// every surviving member identifies the same army. Do not sum split snapshots
// or copy a mixed controller's skills into several armies. An existing ledger
// is conclusive even if empty, so repeated reloads never grant extra points.
export function restoreProgress(g: Game) {
  const missing = new Set(Object.keys(g.countries).filter((id) => !g.countries[id].squadProgress))
  if (!missing.size) return
  for (const id of missing) g.countries[id].squadProgress = {}
  const match = new Map<number, number | undefined>()
  for (const u of g.units) {
    if (!missing.has(u.owner) || u.hp <= 0 || !(land as readonly string[]).includes(u.kind)) continue
    if (u.squad && u.squadName) g.countries[u.owner].squadProgress![u.squad] ??= newProgress(u.squadName)
    if (u.commander) {
      const shared = !match.has(u.commander) || match.get(u.commander) === u.squad
      match.set(u.commander, shared ? u.squad : undefined)
    }
  }
  for (const c of g.commanders) {
    if (!missing.has(c.owner) || !c.xp) continue
    const id = match.get(c.id)
    if (!id) continue
    const army = g.countries[c.owner].squadProgress![id]
    if (!army || !validProgress(c)) continue
    if (c.xp > army.xp) {
      Object.assign(army, { xp: c.xp, level: c.level, points: c.points, skills: { ...c.skills } })
      record(g, c.owner, id, army)
    }
    Object.assign(c, newProgress(c.name))
  }
}
