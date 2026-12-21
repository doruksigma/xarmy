import type { Game, Province } from '../src/contract'
import type { Patch } from '../src/protocol'
function diff<T extends { id: number }>(old: Map<number, string>, current: T[]) {
  const lost: number[] = [],
    changes: T[] = [],
    seen = new Set<number>()
  for (const record of current) {
    seen.add(record.id)
    const s = JSON.stringify(record)
    if (old.get(record.id) !== s) {
      changes.push(record)
      old.set(record.id, s)
    }
  }
  for (const id of old.keys())
    if (!seen.has(id)) {
      lost.push(id)
      old.delete(id)
    }
  return { changes, lost }
}
export function changes() {
  let seq = 0
  const fields = new Map<string, string>(),
    prev: (string | Province)[] = [],
    army = new Map<number, string>(),
    leaders = new Map<number, string>()
  return (v: Game): Patch => {
    const { units, commanders, provinces, ...meta } = v
    const state: Patch['state'] = {}
    for (const key of new Set([...Object.keys(meta), ...fields.keys()])) {
      const value = meta[key as keyof typeof meta] ?? null
      const next = JSON.stringify(value)
      if (fields.get(key) !== next) {
        Reflect.set(state, key, value)
        fields.set(key, next)
      }
    }
    const moves = diff(army, units),
      orders = diff(leaders, commanders)
    const dirt: Patch['provinces'] = []
    for (let i = 0; i < provinces.length; i++) {
      const p = provinces[i]
      // Most projections are shared immutable views. Compare their identities
      // first and only serialize changing cells and mutable building records.
      if (prev[i] === p) continue
      const next = Object.isFrozen(p) && Object.isFrozen(p.build) ? p : JSON.stringify(p)
      if (prev[i] !== next) {
        prev[i] = next
        dirt.push([i, p])
      }
    }
    return {
      seq: ++seq,
      state,
      provinces: dirt,
      units: moves.changes,
      lost: moves.lost,
      commanders: orders.changes,
      gone: orders.lost,
    }
  }
}
