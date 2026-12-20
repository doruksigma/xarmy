import data from './atlas.json'
import type { Region, Nation, Point, Border } from './contract'

// Constant theater geometry shared by the renderer, order validation and AI.
// IDs are array offsets. Ownership changes live only in Game.provinces.
export const regions = data.regions as Region[]
export const nations = data.nations as Nation[]
export const nation: Record<string, Nation> = Object.fromEntries(nations.map((n) => [n.id, n]))
export const { width, height } = data
export const rivers = data.rivers as Point[][]
export const borders = data.borders as Border[]
