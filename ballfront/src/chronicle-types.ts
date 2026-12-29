import { daysPerSecond } from './calendar'

export const categories = {
  war: ['Savaş ilanı', 'Declaration of war'],
  operation: ['Askerî harekât', 'Military operation'],
  annex: ['İlhak', 'Annexation'],
  occupation: ['Askerî işgal', 'Occupation'],
  transfer: ['Toprak devri', 'Cession'],
  independence: ['Bağımsızlık', 'Independence'],
  civil: ['İç savaş', 'Civil war'],
  alliance: ['İttifak', 'Alliance'],
  leave: ['İttifaktan ayrılma', 'Withdrawal'],
  switch: ['Taraf değişikliği', 'Change of sides'],
  puppet: ['Bağlı devlet', 'Puppet state'],
  surrender: ['Teslimiyet', 'Surrender'],
  peace: ['Barış', 'Peace treaty'],
  pact: ['Saldırmazlık', 'Non-aggression pact'],
  government: ['Yönetim değişikliği', 'Change of government'],
  conference: ['Konferans', 'Conference'],
  news: ['Dünya haberi', 'World bulletin'],
} as const
export type Category = keyof typeof categories
type Details = {
  end?: string
  scope?: 'world' | 'both'
  requires?: string[]
  others?: string[]
  importance?: 1 | 2 | 3
  zone?: string
  victor?: string
}
export const dayAt = (when: string) =>
  (Date.parse(when + 'T00:00:00Z') - Date.UTC(1936, 0, 1)) / 86400000 / daysPerSecond
const pressure: Record<Category, number> = {
  war: 5,
  operation: 1,
  annex: 4,
  occupation: 3,
  transfer: 1,
  independence: 1,
  civil: 4,
  alliance: 1,
  leave: -1,
  switch: 1,
  puppet: 2,
  surrender: -5,
  peace: -4,
  pact: -2,
  government: 0,
  conference: -1,
  news: 0,
}
// The records describe the historical context. These policies are requests
// to the simulation, never a list of guaranteed historical victories.
export function record(
  id: string,
  when: string,
  kind: Category,
  from: string,
  to: string,
  place: string,
  lon: number,
  lat: number,
  tr: string,
  en: string,
  detailTr: string,
  detailEn: string,
  opts: Details = {},
) {
  const war =
    ['war', 'civil', 'switch'].includes(kind) ||
    ['pearl', 'koh-chang', 'levant', 'madagascar', 'torch'].includes(id)
  const change =
    ['transfer', 'annex', 'occupation', 'independence', 'puppet', 'civil'].includes(kind) ||
    id === 'vichy' ||
    id === 'moscow-peace'
  const bilateral = ['annex', 'transfer', 'alliance', 'pact', 'peace', 'occupation'].includes(kind)
  const relationship = war
    ? -50
    : kind === 'alliance'
      ? 35
      : kind === 'peace'
        ? 18
        : kind === 'pact'
          ? 25
          : kind === 'leave'
            ? -25
            : kind === 'occupation'
              ? -20
              : kind === 'conference'
                ? 5
                : kind === 'transfer'
                  ? 8
                  : kind === 'government'
                    ? id === 'bulgaria-coup'
                      ? 15
                      : -15
                    : 0
  const linked = kind === 'alliance' ? 'join' : kind === 'leave' || kind === 'switch' ? 'leave' : 'none'
  const military = (kind === 'operation' && !opts.victor) || war
  return {
    id,
    when,
    at: dayAt(when),
    kind,
    from,
    to,
    place,
    lon,
    lat,
    tr,
    en,
    detail: { tr: detailTr, en: detailEn },
    scope: opts.scope ?? 'world',
    requires: opts.requires ?? [],
    others: opts.others ?? [],
    importance: opts.importance ?? (war || change || kind === 'surrender' ? 3 : 2),
    end: opts.end,
    zone: opts.zone ?? id,
    victor: opts.victor,
    countries: Array.from(new Set([from, to, ...(opts.others ?? [])].filter(Boolean))),
    effects: { war, territory: change, alliance: linked, military, relationship, tension: pressure[kind] },
    choice:
      opts.victor || kind === 'news' || kind === 'surrender'
        ? 'report'
        : bilateral
          ? 'agreement'
          : 'decision',
    alternative: war ? 'neutral' : change ? 'retain' : 'decline',
  }
}
export type Chapter = ReturnType<typeof record>
export type Result = 'accepted' | 'declined' | 'skipped'
export type Reason =
  | 'legacy'
  | 'absent'
  | 'condition'
  | 'control'
  | 'treaty'
  | 'refused'
  | 'timeout'
  | 'approved'
  | 'reported'
  | 'battle'
export type Decision = { country: string; accept: boolean; human: boolean; score?: number }
export type Petition = { id: number; event: string; country: string; until: number; votes: Decision[] }
export type Resolution = {
  relation?: number
  result: Result
  at: number
  reason: Reason
  votes: Decision[]
  land: number
  tension: number
}
export type Chronicle = {
  cursor: number
  tension: number
  seed?: number
  administrations?: Record<string, string>
  defeats?: Record<string, { winner: string; opponents: string[]; at: number }>
  historicPacts?: string[]
  titles: Record<number, string>
  relations: Record<string, number>
  pending: Petition[]
  waiting: string[]
  outcomes: Record<string, Resolution>
}
