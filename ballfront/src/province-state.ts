import type { Province } from './contract'

export const emptyBuildings = Object.freeze({})
export function hasBuilding(p: Province) {
  for (const _ in p.build) return true
  return false
}

// Immutable province templates are safe to share between views, never
// between authoritative cells. An absent supply flag is distinct from false.
const templates = Array.from({ length: 4 }, () => new Map<string, Province>())
export function emptyProvince(owner: string, visible: boolean, supplied?: boolean) {
  const index = !visible ? 0 : supplied === undefined ? 1 : supplied ? 2 : 3
  const bucket = templates[index]
  let p = bucket.get(owner)
  if (!p) {
    p = Object.freeze({
      owner,
      build: emptyBuildings,
      visible,
      ...(supplied === undefined ? {} : { supplied }),
    })
    bucket.set(owner, p)
  }
  return p
}
