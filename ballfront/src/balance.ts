import type { Building, Kind, Tech } from './contract'
export const config = {
  capacity: 10,
  commander: 250,
  justify: 60,
  supportPercent: 20,
  supportSeconds: 12,
  victory: 60,
  threshold: 0.75,
  day: 10,
  players: 30,
}

// Difficulty changes decisions and spending ambition only. Costs, recruitment
// times, damage, health and income remain identical for humans and every bot.
export const aiProfiles = {
  easy: {
    period: 16, support: 0.3, caution: 1.45, mobilize: 5, grace: 162, cooldown: 162, wars: 1,
    armyBase: 12, armySize: 1, warReserve: 4, armyMax: 22, queue: 1, researchEvery: 4, researchMax: 2,
  },
  normal: {
    period: 10, support: 0.45, caution: 1.15, mobilize: 4, grace: 108, cooldown: 108, wars: 2,
    armyBase: 14, armySize: 1.5, warReserve: 8, armyMax: 38, queue: 2, researchEvery: 3, researchMax: 3,
  },
  hard: {
    period: 6, support: 0.65, caution: 1, mobilize: 3, grace: 68, cooldown: 81, wars: 3,
    armyBase: 16, armySize: 2, warReserve: 12, armyMax: 60, queue: 3, researchEvery: 2, researchMax: 5,
  },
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
// A zero duration deploys the entire paid batch in the production command.
export const stats = {
  infantry: spec(100, 15, 20, 3, 100, 0, 1.6, 0, 100, 0, 'barracks', 'infantry'),
  motor: spec(110, 18, 18, 7, 180, 4, 1.7, 0, 100, 8, 'barracks', 'infantry'),
  tank: spec(200, 40, 30, 5, 400, 22, 2.2, 0, 50, 25, 'armor', 'armor'),
  heavy: spec(300, 55, 50, 2, 650, 45, 2.5, 0, 60, 40, 'armor', 'armor'),
  artillery: spec(80, 45, 8, 2, 300, 0, 6, 0, 65, 4, 'barracks', 'artillery'),
  fighter: spec(120, 35, 20, 15, 450, 4, 3, 24, 15, 35, 'airfield', 'air'),
  bomber: spec(160, 60, 15, 10, 600, 7, 2.5, 32, 25, 45, 'airfield', 'air'),
  destroyer: spec(250, 40, 30, 8, 500, 18, 4, 30, 120, 35, 'port', 'navy'),
  battleship: spec(500, 85, 65, 4, 1200, 55, 7, 55, 300, 90, 'port', 'navy'),
  submarine: spec(150, 65, 15, 6, 700, 8, 4, 36, 65, 24, 'port', 'navy'),
} satisfies Record<Kind, ReturnType<typeof spec>>
