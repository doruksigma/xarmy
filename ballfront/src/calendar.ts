import type { Game } from './contract'

// Civil dates are independent of the supply/pay cycle and the render clock.
export const daysPerSecond = 2
const day = 86_400_000
export type Scenario = 'barbarossa'
export const fronts1941 = { germany: 80, ussr: 40 }
export function calendarDate({ elapsed, scenario }: Pick<Game, 'elapsed' | 'scenario'>) {
  return new Date(
    (scenario ? Date.UTC(1941, 5, 22) : Date.UTC(1936, 0, 1)) +
      Math.floor(elapsed * daysPerSecond + 1e-7) * day,
  )
}
export type EventKind = 'annex' | 'sudeten' | 'vienna1' | 'prague' | 'vienna2' | 'war'
function event(
  when: string,
  kind: EventKind,
  from: string,
  to: string,
  tr: string,
  en: string,
  detailTr: string,
  detailEn: string,
) {
  const at = (Date.parse(when + 'T00:00:00Z') - Date.UTC(1936, 0, 1)) / day / daysPerSecond
  return { when, at, kind, from, to, tr, en, detail: { tr: detailTr, en: detailEn } }
}
export const timeline = [
  event(
    '1938-03-12',
    'annex',
    'germany',
    'austria',
    'Avusturya ilhakı',
    'Anschluss',
    'Avusturya kabul ederse toprakları Almanya’ya katılır ve bağımsız yönetimi sona erer.',
    'If Austria agrees, its lands join Germany and its independent government ends.',
  ),
  event(
    '1938-09-30',
    'sudeten',
    'germany',
    'czechoslovakia',
    'Münih Anlaşması',
    'Munich Agreement',
    'Südet sınır bölgeleri Almanya’ya devredilir. Prag elde kalır.',
    'Sudeten border districts go to Germany. Prague is retained.',
  ),
  event(
    '1938-11-02',
    'vienna1',
    'hungary',
    'czechoslovakia',
    'I. Viyana Kararı',
    'First Vienna Award',
    'Güney Slovakya ve Karpat Rutenyası’nın güney şeridi Macaristan’a geçer.',
    'Southern Slovakia and the southern strip of Carpathian Ruthenia pass to Hungary.',
  ),
  event(
    '1939-03-15',
    'prague',
    'germany',
    'czechoslovakia',
    'Prag’ın işgali',
    'Occupation of Prague',
    'Bu senaryoda Çekoslovakya’nın kalan toprakları Almanya’ya katılır ve bağımsız yönetimi sona erer.',
    'In this scenario Germany absorbs the remainder of Czechoslovakia, ending its independent rule.',
  ),
  event(
    '1939-09-01',
    'war',
    'germany',
    'poland',
    'Polonya Seferi',
    'Polish campaign',
    'Polonya sınırında doğrudan savaş başlar.',
    'Start a war on the Polish frontier.',
  ),
  event(
    '1940-05-10',
    'war',
    'germany',
    'netherlands',
    'Benelüks · Hollanda',
    'Benelux · Netherlands',
    'Batı harekâtı için Hollanda’ya savaş açılır.',
    'Declare war on the Netherlands in the western campaign.',
  ),
  event(
    '1940-05-10',
    'war',
    'germany',
    'belgium',
    'Benelüks · Belçika',
    'Benelux · Belgium',
    'Batı harekâtı için Belçika’ya savaş açılır.',
    'Declare war on Belgium in the western campaign.',
  ),
  event(
    '1940-05-10',
    'war',
    'germany',
    'luxembourg',
    'Benelüks · Lüksemburg',
    'Benelux · Luxembourg',
    'Batı harekâtı için Lüksemburg’a savaş açılır.',
    'Declare war on Luxembourg in the western campaign.',
  ),
  event(
    '1940-08-30',
    'vienna2',
    'hungary',
    'romania',
    'II. Viyana Kararı',
    'Second Vienna Award',
    'Kuzey Transilvanya Romanya’dan Macaristan’a geçer.',
    'Northern Transylvania transfers from Romania to Hungary.',
  ),
  event(
    '1941-06-22',
    'war',
    'germany',
    'ussr',
    'Barbarossa Harekâtı',
    'Operation Barbarossa',
    'Ortak kara sınırı varsa Sovyetler Birliği’ne savaş açılır.',
    'Declare war on the Soviet Union if there is a shared land border.',
  ),
]
export type HistoricalEvent = (typeof timeline)[number]
export type HistoryState = {
  results: ('accepted' | 'declined' | 'skipped')[]
  pending?: { country: string; id: number; until: number }
}
