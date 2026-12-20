import type { Building, Kind, Tech } from './contract'
export const config = {
  capacity: 10,
  commander: 250,
  justify: 60,
  victory: 60,
  threshold: 0.75,
  day: 10,
  players: 30,
}
function spec(
  hp: number,
  attack: number,
  defense: number,
  speed: number,
  cost: number,
  armor: number,
  range: number,
  duration: number,
  people: number,
  oil: number,
  building: Building,
  tech: Tech,
) {
  return { hp, attack, defense, speed, cost, armor, range, duration, people, oil, building, tech }
}
export const stats = {
  infantry: spec(100, 15, 20, 3, 100, 0, 1.6, 8, 100, 0, 'barracks', 'infantry'),
  motor: spec(110, 18, 18, 7, 180, 4, 1.7, 12, 100, 8, 'barracks', 'infantry'),
  tank: spec(200, 40, 30, 5, 400, 22, 2.2, 22, 50, 25, 'armor', 'armor'),
  heavy: spec(300, 55, 50, 2, 650, 45, 2.5, 34, 60, 40, 'armor', 'armor'),
  artillery: spec(80, 45, 8, 2, 300, 0, 6, 18, 65, 4, 'barracks', 'artillery'),
  fighter: spec(120, 35, 20, 15, 450, 4, 3, 24, 15, 35, 'airfield', 'air'),
  bomber: spec(160, 60, 15, 10, 600, 7, 2.5, 32, 25, 45, 'airfield', 'air'),
  destroyer: spec(250, 40, 30, 8, 500, 18, 4, 30, 120, 35, 'port', 'navy'),
  battleship: spec(500, 85, 65, 4, 1200, 55, 7, 55, 300, 90, 'port', 'navy'),
  submarine: spec(150, 65, 15, 6, 700, 8, 4, 36, 65, 24, 'port', 'navy'),
} satisfies Record<Kind, ReturnType<typeof spec>>
