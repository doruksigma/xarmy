import { coordinates, height, width, regions } from './atlas'
import type { Region } from './contract'

// Administrative areas in the atlas preserve many of the boundaries used in
// April–May 1941. For divided areas pick whole sectors by their centres, keeping
// the simulation graph, renders and saved orders on the same geometry.
const croatianInterior = new Set([
  'Grad Zagreb',
  'Zagrebacka',
  'Varaždinska',
  'Krapinsko-Zagorska',
  'Koprivničko-Križevačka',
  'Bjelovarsko-bilogorska',
  'Viroviticko-Podravska',
  'Sisacko-Moslavacka',
  'Karlovacka',
  'Brodsko-Posavska',
  'Vukovarsko-Srijemska',
  'Licko-Senjska',
  'Dubrovacko-Neretvanska',
  // Syrmia and Bosnia-Herzegovina
  'Sremski',
  'Banja Luka',
  'Una-Sana',
  'Posavina',
  'Doboj',
  'Bijeljina',
  'Tuzla',
  'Brčko Distrikt',
  'Zenica-Doboj',
  'Vlasenica',
  'Central Bosnia',
  'West Bosnia',
  'Sarajevo',
  'Sarajevo-romanija',
  'Foča',
  'Herzegovina-Neretva',
  'Bosnian Podrinje',
  'West Herzegovina',
  'Trebinje',
])
const hungarianAnnexations = new Set([
  'Puconci',
  'Moravske Toplice',
  'Cankova',
  'Lendava',
  'Medimurska',
  'Severno-Backi',
  'Zapadno-Backi',
  'Južno-Backi',
])
const germanKosovo = new Set([
  'Leposavić',
  'Zvečan',
  'Kosovska Mitrovica',
  'Zubin Potok',
  'Vučitrn',
  'Podujevo',
])

function yugoslavia(area: string, lon: number, lat: number, city?: string) {
  if (croatianInterior.has(area)) return 'croatia'
  if (hungarianAnnexations.has(area)) return 'hungary'
  // Baranja north of the Drava and Bačka west of the Tisza.
  if (area === 'Osjecko-Baranjska') return lon > 18.43 && lat > 45.57 ? 'hungary' : 'croatia'
  if (area === 'Severno-Banatski') return lon < 20.02 ? 'hungary' : 'germany'
  // The Zemun district remained under German military administration
  // until the formal handover in October 1941.

  // Adriatic: Istria, Fiume, and the Dalmatian coastal strip assigned to Italy
  // in the Treaties of Rome. Dubrovnik and the Makarska coast stayed Croatian.
  if (area === 'Primorsko-Goranska') return lon < 14.7 ? 'italy' : 'croatia'
  if (area === 'Zadarska') return lat < 44.36 && lon < 15.76 ? 'italy' : 'croatia'
  if (area === 'Šibensko-Kninska') return lat < 43.87 ? 'italy' : 'croatia'
  if (area === 'Splitsko-Dalmatinska')
    return city === 'Split' || (lon < 16.64 && lat < 43.69) ? 'italy' : 'croatia'
  // Slovenia: Venezia Giulia and Ljubljana to Italy, Upper Carniola and
  // Lower Styria to Germany. Prekmurje was handled above.
  if (lon < 15.65) {
    if (area === 'Ljubljana' || area === 'Dobrova-Polhov Gradec' || area === 'Šmartno in Litiji')
      return 'italy'
    if (lon < 14.04 && !['Kranjska Gora', 'Bohinj'].includes(area)) return 'italy'
    return lat < 45.98 && lon < 15.4 ? 'italy' : 'germany'
  }

  // The Italian occupation included Montenegro, western Sandžak and the
  // Albanian zone (most of Kosovo and the western fringe of Vardar Macedonia).
  if (area === 'Pljevlja') return 'italy'
  if (area === 'Moravicki') return 'germany'
  if (area === 'Zlatiborski') return lat < 43.56 && lon < 19.84 ? 'italy' : 'germany'
  if (area === 'Raški') return lat < 43.13 && lon < 20.35 ? 'italy' : 'germany'
  if (germanKosovo.has(area)) return 'germany'
  if (area === 'Pirotski') return lon > 22.33 ? 'bulgaria' : 'germany'
  if (area === 'Pcinjski') return lon > 21.7 ? 'bulgaria' : 'italy'
  if (lat < 42.3) {
    if (lat < 41.39) return area === 'Struga' ? 'italy' : 'bulgaria'
    return lon < 21.16 && area !== 'Brod' ? 'italy' : 'bulgaria'
  }
  if (lat < 43.42 && lon < 20.65) return 'italy'
  if (lat < 42.82 && lon < 21.62 && area !== 'Jablanicki') return 'italy'
  return 'germany' // Occupied Serbia and Banat
}

function greece(area: string, lon: number, lat: number) {
  // Bulgarian zone east of the Strymon, except the German strip on the
  // Turkish frontier. Thessaloniki and strategic ports remained German.
  if (area === 'Anatoliki Makedonia kai Thraki') return lon > 26 ? 'germany' : 'bulgaria'
  if (area === 'Kentriki Makedonia') {
    if (lat > 41 && lon > 23.4) return 'bulgaria'
    if (lon > 22.5) return 'germany'
  }
  if (area === 'Ayion Oros' || (area === 'Attiki' && lat > 37.8)) return 'germany'
  if (area === 'Voreio Aigaio' && lat > 38) return 'germany'
  if (area === 'Kriti' && lon < 25.45) return 'germany'
  return 'italy' // including eastern Crete, the Ionian Islands and Rhodes
}

export function balkanOwner(r: Region): string {
  const { lon } = coordinates(r)
  const { lat } = coordinates(r)
  switch (r.home) {
    case 'yugoslavia':
      return yugoslavia(r.province ?? '', lon, lat, r.city)
    case 'albania':
      return 'italy'
    case 'greece':
      return greece(r.province ?? '', lon, lat)
    // The Tobruk siege perimeter and the Axis Sollum–Halfaya positions after
    // Operation Battleaxe each fit within a single indivisible coastal sector.
    case 'italy':
      if (r.city === 'Tobruk') return 'uk'
      break
    case 'egypt':
      // Only the coastal crossing at Sollum, not the inland desert beyond it.
      if (
        r.province === 'Matruh' &&
        r.neighbors.some((i) => regions[i].home === 'italy') &&
        r.neighbors.some((i) => !regions[i].home)
      )
        return 'italy'
  }
  return r.home
}
