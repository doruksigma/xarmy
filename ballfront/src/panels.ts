import type { Game } from './contract'
export type Lang = 'tr' | 'en'
export type Aim = 'patrol' | 'escort' | 'bomb' | 'factory' | 'airfield' | 'sail' | 'landing'
export type Common = {
  game: Game
  country: string
  selected: number
  focus: (id: number) => void
  select: (id: number) => void
  lang: Lang
}
export type ForcesProps = Common & {
  mode: 'air' | 'navy'
  landingId?: number
  setLandingId: (id: number) => void
  ids: number[]
  setIds: (ids: number[]) => void
  target?: Aim
  setTarget: (t?: Aim) => void
}
export type EconomyProps = Common & { mode: 'produce' | 'build' | 'tech' }
