export type Point = { x: number; y: number }
export type Region = Point & {
  id: number
  home: string
  polygon: Point[]
  neighbors: number[]
  terrain: 'plain' | 'forest' | 'mountain' | 'desert' | 'sea'
  parent?: number // Original district ID for subdivisions added to the 1936 atlas.
  province?: string
  towns?: (Point & { name: string })[]
  city?: string
  capital?: boolean
  port?: boolean
  oil?: boolean
  river?: boolean
  europe?: boolean
}
export type Nation = {
  subjectOf?: string
  id: string
  tr: string
  en: string
  flag: string
  color: string
  capital: number
}
export type Border = { a: number; b: number; points: Point[] }
export const land = ['infantry', 'motor', 'tank', 'heavy', 'artillery'] as const
export const air = ['fighter', 'bomber'] as const
export const sea = ['destroyer', 'battleship', 'submarine'] as const
export const kinds = [...land, ...air, ...sea] as const
export type Kind = (typeof kinds)[number]
export const buildings = ['factory', 'barracks', 'armor', 'airfield', 'port', 'fort'] as const
export type Building = (typeof buildings)[number]
export const techs = ['infantry', 'armor', 'artillery', 'air', 'navy', 'industry', 'supply'] as const
export type Tech = (typeof techs)[number]
export const skills = ['attack', 'defense', 'speed', 'morale', 'artillery', 'armor'] as const
export type Skill = (typeof skills)[number]
export type Order = 'attack' | 'defend' | 'advance' | 'stop' | 'retreat' | 'guard' | 'move'
export type Difficulty = 'easy' | 'normal' | 'hard'
export type Entity = Point & {
  id: number
  owner: string
  region: number
  path: number[]
  tx?: number
  ty?: number
}
export type SquadProgress = {
  name: string
  level: number
  xp: number
  points: number
  skills: Record<Skill, number>
}
export type Commander = Entity &
  SquadProgress & {
    manual?: boolean
    regroup?: boolean
    order: Order
    target?: number
    border?: string
    voyage?: { port: number; target: number; path: number[]; embarked: boolean }
    eta?: number
  }
export type Unit = Entity & {
  stack?: number
  separate?: boolean // A deliberate split stays selectable until the next deployment.
  squad?: number
  squadName?: string
  kind: Kind
  hp: number
  morale: number
  cooldown: number
  commander?: number
  supplied?: boolean
  base?: number
  stationUntil?: number
  mission?: string
  target?: number
  fleet?: number
  embarked?: boolean
  returning?: boolean
}
export type Province = {
  owner: string
  build: Partial<Record<Building, number>>
  capture?: number
  attacker?: string
  supplied?: boolean
  visible?: boolean
  observed?: number
  estimated?: number
}
export type Production = { kind: Kind; region: number; qty: number; remaining: number; duration: number }
export type Stats = {
  best?: { squad?: number; name: string; xp: number; level: number }
  produced: number
  lost: number
  captured: number
  wins: number
}
// A squad is persistent. Its temporary route controllers may be replaced as
// columns split, arrive or move to different parts of the same front.
export type SquadOrder = {
  order: 'guard' | 'attack' | 'advance' | 'move'
  border?: string
  region?: number
}
export type RecruitPlan = {
  region: number
  qty: number
  filled: number // keep the high-water mark when a player lowers a target mid-period
  remaining: number
  next: number
}
export type Country = {
  autoRecruit?: Partial<Record<Kind, RecruitPlan>>
  squadProgress?: Record<number, SquadProgress>
  squadOrders?: Record<number, SquadOrder>
  reinforcementOrder?: SquadOrder
  waitingRecruits?: Record<number, number> // unit ID → original squad while its land route is closed
  autoAir?: boolean
  money: number
  people: number
  oil: number
  income: number
  tech: Record<Tech, number>
  research?: { tech: Tech; remaining: number; duration: number }
  queue: Production[]
  stats: Stats
  fallen?: boolean
  master?: string
  surrender?: number
}
export type Treaty = 'alliance' | 'nap' | 'access' | 'peace' | 'demand'
export type Offer = { id: number; from: string; to: string; treaty: Treaty; region?: number; expires: number }
export type Deal = 'annex' | 'puppet' | 'peace' | 'take' | 'release'
export type Notice = { id: number; tr: string; en: string; to?: string; time: number }
export type Shot = { id: number; from: Point; to: Point; damage: number; time: number; kind: Kind }
export type Game = {
  chronicle?: import('./chronicle-types').Chronicle
  operation?: import('./operations').Operation
  scenario?: import('./calendar').Scenario
  history?: import('./calendar').HistoryState
  consentRoll?: number
  thrace?: {
    edirne: number
    istanbul: number
    burgaz: number
    warAt?: number
    cutAt?: number
    cuts: number
    loss?: 'istanbul' | 'cut' | 'deadline'
  }
  tutorial?: { step: number; target?: string }
  elapsed: number
  squadsReady?: true
  difficulty: Difficulty
  nextId: number
  players: Record<string, string>
  countries: Record<string, Country>
  provinces: Province[]
  units: Unit[]
  commanders: Commander[]
  wars: [string, string][]
  alliances: [string, string][]
  pacts: [string, string][]
  access: [string, string][]
  justifications: { from: string; to: string; ready: number }[]
  offers: Offer[]
  settlements: { winner: string; loser: string }[]
  events: Notice[]
  shots: Shot[]
  victory?: { countries: string[]; held: number }
  winners?: string[]
}
export type Command =
  | { type: 'history'; id: number; accept: boolean }
  | { type: 'tutorial'; action: 'select' | 'all'; ids: number[] }
  | { type: 'squad'; ids: number[]; name: string; rename?: number }
  | { type: 'squadSkill'; id: number; skill: Skill; spent: number }
  | { type: 'disband'; id: number }
  | {
      type: 'balls'
      ids: number[]
      members?: number[]
      squad?: number
      merge?: boolean
      order: Order
      region?: number
      border?: string
    }
  | { type: 'split'; id: number; percent: 25 | 50 | 75 }
  | { type: 'embark'; id: number; region: number }
  | { type: 'create'; name: string; region: number }
  | { type: 'rename'; id: number; name: string }
  | { type: 'assign'; id: number; unit: number }
  | { type: 'remove'; unit: number }
  | { type: 'skill'; id: number; skill: Skill }
  | { type: 'reinforce'; id: number }
  | { type: 'order'; id: number; order: Order; region?: number; border?: string }
  | { type: 'build'; building: Building; region: number }
  | { type: 'produce'; region: number; kind: Kind; qty: number }
  | { type: 'autoRecruit'; region: number; kind: Kind; qty: number }
  | { type: 'research'; tech: Tech }
  | {
      type: 'diplomacy'
      target: string
      action: Treaty | 'justify' | 'war' | 'leave' | 'breakNap' | 'revokeAccess' | 'money' | 'join' | 'surrender'
      amount?: number
      region?: number
    }
  | { type: 'respond'; id: number; accept: boolean }
  | { type: 'settle'; target: string; deal: Deal; regions?: number[] }
  | {
      type: 'sortie'
      ids: number[]
      region: number
      mission: 'patrol' | 'escort' | 'bomb' | 'factory' | 'airfield'
    }
  | { type: 'autoAir'; enabled: boolean }
  | { type: 'fleet'; ids: number[] }
  | { type: 'sail'; ids: number[]; region: number }
  | { type: 'landing'; id: number; region: number }
export type Layer = 'sovereignty' | 'political' | 'terrain' | 'diplomacy' | 'military' | 'economy' | 'supply'
export type SceneProps = {
  mode: 'menu' | 'select' | 'play'
  game?: Game
  previewOwners?: readonly string[]
  country: string
  commander?: number
  selected?: number
  unitIds?: number[]
  pickingRegion?: boolean
  layer: Layer
  quality: 0 | 1 | 2 | 3
  lang: 'tr' | 'en'
  onRegion: (id: number, border?: string) => void
  onCommander: (id: number) => void
  onCancel: () => void
  onUnit: (id: number) => void
  focus?: { x: number; y: number; zoom?: number; key: number }
  zoom?: { by: number; key: number }
  onCamera?: (center: Point) => void
}
