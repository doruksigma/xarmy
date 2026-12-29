import { width, world } from './atlas'

// Ocean lanes may cross the 180° meridian on the global chart. Only naval
// movement, rendering and its ETA use these coordinates. The European board
// remains bounded, as do all supply, combat and ordinary ground distances.
export function seaDelta(from: number, to: number) {
  const dx = to - from
  return world && Math.abs(dx) > width / 2 ? dx - Math.sign(dx) * width : dx
}

export function oceanX(x: number) {
  if (!world) return x
  return x < 0 ? x + width : x > width ? x - width : x
}
