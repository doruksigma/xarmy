import type { Country } from './contract'
export function government(): Country {
  return {
    money: 2500,
    people: 1800,
    oil: 350,
    income: 0,
    tech: { infantry: 1, armor: 1, artillery: 1, navy: 1, air: 1, industry: 1, supply: 1 },
    stats: { produced: 0, lost: 0, captured: 0, wins: 0 },
    queue: [],
  }
}
