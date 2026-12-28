import { randomBytes } from 'node:crypto'
import type { Game, Unit } from '../src/contract'
import { pack, type Reply, type SitePatch } from '../src/site-protocol'
import { changes } from './delta'

// A short-lived optimization on a warm instance, never a source of authority.
// Lost packets, a different seat, or a cold start all result in a full board.
type Frame = {
  revision: string
  seen: number
  diff: ReturnType<typeof changes>
  units: Map<number, Unit>
  countries: Game['countries']
}

// The route is often much longer than the rest of a moving army's data.
// Reuse identical paths. Send a replacement on property removal (notably
// losing allied vision) so no old mission or commander can linger.
function compact(patch: SitePatch, prior: Frame) {
  const edits: NonNullable<SitePatch['edits']> = []
  patch.units = patch.units.filter((unit) => {
    const old = prior.units.get(unit.id)
    if (!old || old.owner !== unit.owner) return true
    for (const key of Object.keys(old) as (keyof Unit)[])
      if (old[key] !== undefined && unit[key] === undefined) return true
    const edit: Partial<Unit> & { id: number } = { id: unit.id }
    for (const key of Object.keys(unit) as (keyof Unit)[]) {
      if (unit[key] === old[key]) continue
      if (
        key === 'path' &&
        unit.path.length === old.path.length &&
        unit.path.every((r, i) => old.path[i] === r)
      )
        continue
      Reflect.set(edit, key, unit[key])
    }
    edits.push(edit)
    return false
  })
  if (edits.length) patch.edits = edits
  const countries = patch.state.countries
  if (countries && Object.keys(prior.countries).every((id) => Object.hasOwn(countries, id))) {
    patch.nations = {}
    for (const [id, c] of Object.entries(countries))
      if (JSON.stringify(c) !== JSON.stringify(prior.countries[id])) patch.nations[id] = c
    delete patch.state.countries
  }
  return patch
}
const frames = new Map<string, Frame>()
const lifetime = 30000
const capacity = 64
export function sendView(reply: Reply, view: Game, key: string, revision?: string) {
  if (!revision) {
    reply.game = pack(view)
    return
  }
  const now = Date.now()
  for (const [k, frame] of frames) {
    if (now - frame.seen < lifetime) break
    frames.delete(k)
  }
  const prior = frames.get(key)
  frames.delete(key)
  const reuse = prior?.revision === revision
  const diff = reuse ? prior.diff : changes()
  const patch = diff(view)
  if (reuse && patch.provinces.length < 512) reply.patch = compact(patch, prior)
  else reply.game = pack(view)
  reply.revision = randomBytes(12).toString('hex')
  if (frames.size >= capacity) frames.delete(frames.keys().next().value!)
  // The site restores a fresh game on every transaction. The filtered
  // records retained here cannot be mutated by any later simulation step.
  frames.set(key, {
    seen: now,
    revision: reply.revision,
    diff,
    units: new Map(view.units.map((u) => [u.id, u])),
    countries: view.countries,
  })
}
