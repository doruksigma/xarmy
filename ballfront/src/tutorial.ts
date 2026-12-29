import { regions } from './atlas'
import { landBall } from './balls-view'
import type { Command, Game } from './contract'
import { atWar, blocked } from './diplomacy'

function neighbors(g: Game, owner: string, target: string) {
  const c = g.countries[target]
  return !!c && !c.fallen && owner !== target && !atWar(g, owner, target) && !blocked(g, owner, target)
}

// Political ownership and treaties are visible in the player's projection.
// Require a real shared land edge, not a nearby coastline.
export function tutorialNeighbors(g: Game, owner: string): string[] {
  const available = new Set<string>()
  const pending = new Set(g.justifications.filter((j) => j.from === owner).map((j) => j.to))
  for (let i = 0; i < g.provinces.length; i++) {
    if (g.provinces[i].owner !== owner) continue
    for (const n of regions[i].neighbors) {
      const target = g.provinces[n].owner
      if (target && !pending.has(target) && neighbors(g, owner, target)) available.add(target)
    }
  }
  return [...available]
}

const edges = new WeakMap<Game, [number, number]>()
function adjacent(g: Game, owner: string, target: string) {
  const edge = edges.get(g)
  if (edge && g.provinces[edge[0]].owner === owner && g.provinces[edge[1]].owner === target) return true
  for (let i = 0; i < g.provinces.length; i++) {
    if (g.provinces[i].owner !== owner) continue
    for (const n of regions[i].neighbors)
      if (g.provinces[n].owner === target) {
        edges.set(g, [i, n])
        return true
      }
  }
  return false
}

export function reviewTutorial(g: Game) {
  const lesson = g.tutorial
  if (!lesson || (lesson.step !== 5 && lesson.step !== 6)) return
  // The academy is private. A disconnected trainer must not be replaced by
  // the bot that temporarily takes over the empty seat.
  const owner = Object.keys(g.players)[0]
  if (!owner) return
  const target = lesson.target
  const valid =
    target &&
    g.countries[target] &&
    !g.countries[target].fallen &&
    (lesson.step === 5
      ? neighbors(g, owner, target) && g.justifications.some((j) => j.from === owner && j.to === target)
      : atWar(g, owner, target)) &&
    adjacent(g, owner, target)
  if (!valid) {
    g.justifications = g.justifications.filter((j) => j.from !== owner || j.to !== target)
    g.tutorial = { step: 4 }
  }
}

export function restoreTutorial(g: Game, owner: string) {
  delete g.chronicle
  if (!g.tutorial) {
    // Legacy TRAIN snapshots had no recorded action history. Keep the board
    // but let the player perform the justification step explicitly again.
    g.tutorial = { step: 0 }
    g.justifications = g.justifications.filter((j) => j.from !== owner)
  }
  reviewTutorial(g)
}

const warning = 'Önce eğitim adımını tamamla'
export function selectTroops(g: Game, owner: string, cmd: Extract<Command, { type: 'tutorial' }>) {
  const t = g.tutorial
  if (
    !t ||
    !g.players[owner] ||
    !((cmd.action === 'select' && t.step === 0) || (cmd.action === 'all' && t.step === 1))
  )
    return 'Geçersiz emir'
  if (!Array.isArray(cmd.ids) || !cmd.ids.length) return 'Geçersiz emir'
  const ids = new Set(cmd.ids)
  if (ids.size !== cmd.ids.length) return 'Geçersiz emir'
  for (const u of g.units) {
    if (u.owner !== owner || !landBall(u)) continue
    if (!ids.delete(u.id) && cmd.action === 'all') return 'Geçersiz emir'
  }
  if (ids.size) return 'Geçersiz emir'
  t.step++
  return null
}

export function guidedCommand(
  g: Game,
  owner: string,
  cmd: Command,
  apply: (g: Game, owner: string, cmd: Command) => string | null,
) {
  reviewTutorial(g)
  const lesson = g.tutorial!
  const training = !!g.players[owner] && lesson.step < 7
  if (cmd.type === 'tutorial') return selectTroops(g, owner, cmd)
  // Avoid spending every possible justification before reaching the lesson.
  if (
    training &&
    cmd.type === 'diplomacy' &&
    cmd.action === 'justify' &&
    (lesson.step !== 4 || !tutorialNeighbors(g, owner).includes(cmd.target))
  )
    return warning

  const first = g.nextId
  const error = apply(g, owner, cmd)
  if (error) return error
  if (training) {
    if (cmd.type === 'balls' && (lesson.step === 2 || lesson.step === 6)) {
      const guard = lesson.step === 2
      const expected = guard ? 'guard' : 'attack'
      // Check a newly assigned route, not a pre-existing frontier, an
      // unrelated capture or an order that never reached the battlefield.
      if (
        cmd.order === expected &&
        (guard || cmd.region === undefined) &&
        g.commanders.some(
          (c) =>
            c.id >= first &&
            c.owner === owner &&
            c.manual &&
            c.order === expected &&
            c.border &&
            (guard || c.border === lesson.target),
        )
      )
        lesson.step++
    } else if (lesson.step === 3 && cmd.type === 'produce' && cmd.kind === 'infantry') {
      lesson.step++
    } else if (cmd.type === 'diplomacy') {
      if (lesson.step === 4 && cmd.action === 'justify') {
        lesson.target = cmd.target
        lesson.step++
      } else if (lesson.step === 5 && cmd.action === 'war' && cmd.target === lesson.target) lesson.step++
    }
  }
  reviewTutorial(g)
  return null
}
