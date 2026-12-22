// Fictional engagements on the 1936 atlas. All times use the simulation clock.
// The first wave fields vanguard troops. On an offensive, these are the
// defenders already in the objective city. The rest form the counterattack.
type OperationSpec = {
  code: string
  country: string
  enemy: string
  tr: string
  en: string
  base: string
  target: string
  reserve: string
  kind: 'hold' | 'take'
  prep: number
  duration: number
  hold: number
  vanguard: number
  fort: number
  goal: { tr: string; en: string }
}

export const operations = [
  {
    code: 'KARS',
    country: 'turkey',
    enemy: 'ussr',
    tr: 'Kafkas Kalkanı',
    en: 'Caucasus Shield',
    base: 'Erzurum',
    target: 'Kars',
    reserve: 'Tiflis',
    kind: 'hold',
    prep: 30,
    duration: 100,
    hold: 100,
    vanguard: 6,
    fort: 1,
    goal: {
      tr: 'Erzurum’dan yola çık. Kars’ı iki saldırı dalgasına karşı savun.',
      en: 'March from Erzurum. Defend Kars against two waves of attackers.',
    },
  },
  {
    code: 'SAAR',
    country: 'france',
    enemy: 'germany',
    tr: 'Saar Taarruzu',
    en: 'Saar Offensive',
    base: 'Nancy',
    target: 'Saarbrücken',
    reserve: 'Frankfurt',
    kind: 'take',
    prep: 25,
    duration: 140,
    hold: 20,
    vanguard: 4,
    fort: 0,
    goal: {
      tr: 'Nancy’yi koru. Saarbrücken’i al ve 20 saniye elinde tut.',
      en: 'Protect Nancy. Capture Saarbrücken and hold it for 20 seconds.',
    },
  },
  {
    code: 'POZNAN',
    country: 'poland',
    enemy: 'germany',
    tr: 'Batı Muhafızı',
    en: 'Western Guard',
    base: 'Łódź',
    target: 'Poznań',
    reserve: 'Berlin',
    kind: 'hold',
    prep: 35,
    duration: 120,
    hold: 120,
    vanguard: 7,
    fort: 0,
    goal: {
      tr: 'Łódź’dan takviye gönder. Poznań ovasını iki dalgaya karşı koru.',
      en: 'Send reinforcements from Łódź. Hold the Poznań plain against two waves.',
    },
  },
  {
    code: 'TRIESTE',
    country: 'yugoslavia',
    enemy: 'italy',
    tr: 'Adriyatik Kapısı',
    en: 'Adriatic Gate',
    base: 'Zagreb',
    target: 'Trieste',
    reserve: 'Venedik',
    kind: 'take',
    prep: 30,
    duration: 180,
    hold: 25,
    vanguard: 4,
    fort: 1,
    goal: {
      tr: 'Zagreb’i koru. Dağ geçidini aşarak Trieste’yi al ve 25 saniye tut.',
      en: 'Protect Zagreb. Cross the mountain pass and hold Trieste for 25 seconds.',
    },
  },
  {
    code: 'NARVIK',
    country: 'norway',
    enemy: 'sweden',
    tr: 'Kutup Nöbeti',
    en: 'Polar Watch',
    base: 'Tromsø',
    target: 'Narvik',
    reserve: 'Kiruna',
    kind: 'hold',
    prep: 55,
    duration: 130,
    hold: 130,
    vanguard: 5,
    fort: 2,
    goal: {
      tr: 'Tromsø’dan hemen yola çık. İki dalgaya karşı Narvik’i savun.',
      en: 'Leave Tromsø immediately. Defend Narvik against two waves.',
    },
  },
  {
    code: 'ODESSA',
    country: 'romania',
    enemy: 'ussr',
    tr: 'Karadeniz Köprübaşı',
    en: 'Black Sea Bridgehead',
    base: 'Kişinev',
    target: 'Odessa',
    reserve: 'Kiev',
    kind: 'take',
    prep: 40,
    duration: 200,
    hold: 35,
    vanguard: 5,
    fort: 1,
    goal: {
      tr: 'Kişinev’i koru. Nehri geç, Odessa’yı ele geçir ve 35 saniye tut.',
      en: 'Defend Chișinău. Cross the river, capture Odessa and hold it for 35 seconds.',
    },
  },
  {
    code: 'ARNHEM',
    country: 'netherlands',
    enemy: 'germany',
    tr: 'Ren Köprüleri',
    en: 'Rhine Bridges',
    base: 'Amsterdam',
    target: 'Arnhem',
    reserve: 'Köln',
    kind: 'hold',
    prep: 20,
    duration: 110,
    hold: 110,
    vanguard: 8,
    fort: 0,
    goal: {
      tr: 'Amsterdam’dan sınıra ilerle. İki saldırı boyunca Arnhem’i kaybetme.',
      en: 'Move from Amsterdam to the frontier. Keep Arnhem through both assaults.',
    },
  },
  {
    code: 'BADAJOZ',
    country: 'portugal',
    enemy: 'spain',
    tr: 'İberya Akını',
    en: 'Iberian Raid',
    base: 'Lizbon',
    target: 'Badajoz',
    reserve: 'Sevilla',
    kind: 'take',
    prep: 20,
    duration: 115,
    hold: 15,
    vanguard: 5,
    fort: 0,
    goal: {
      tr: 'Lizbon’u kaybetmeden Badajoz’u ele geçir ve 15 saniye tut.',
      en: 'Keep Lisbon safe. Capture Badajoz and hold it for 15 seconds.',
    },
  },
] as const satisfies readonly OperationSpec[]

export type OperationCode = (typeof operations)[number]['code']

export function operationByCode(code: string) {
  return operations.find((o) => o.code === code)
}
