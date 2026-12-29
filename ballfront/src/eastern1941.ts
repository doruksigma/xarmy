import { coordinates, height, width } from './atlas'
import type { Region } from './contract'

// The German-Soviet demarcation of 28 September 1939. Follow the Suwałki
// salient, Narew, Bug and San down to the Carpathians. The atlas uses
// indivisible sectors, so classify their centres rather than the much larger
// parent districts. Pairs are north latitude and east longitude.
const partition = [
  [54.4, 23.5],
  [53.88, 23.28],
  [53.78, 22.8],
  [53.43, 22.2],
  [53.15, 21.66],
  [52.69, 22.03],
  [52.39, 22.65],
  [52.1, 23.61],
  [51.55, 23.57],
  [51.01, 23.99],
  [50.46, 24.07],
  [50.32, 23.07],
  [50.16, 22.59],
  [49.8, 22.78],
  [49.54, 22.23],
  [49.0, 22.86],
]
function eastOfFront(lat: number, lon: number) {
  for (let i = 1; i < partition.length; i++) {
    const [north, a] = partition[i - 1]
    const [south, b] = partition[i]
    if (lat >= south) return lon > a + ((b - a) * Math.max(0, north - lat)) / (north - south)
  }
  return true
}

// These Natural Earth admin areas follow the Prut. The atlas already places
// the coastal Budjak in Odessa and southern Dobruja (Silistra and Dobrich)
// in Bulgaria. Northern Bukovina includes two Polish-atlas Chernivtsi cells.
const bessarabia = new Set([
  'Ocniţa',
  'Donduseni',
  'Soroca',
  'Edineţ',
  'Camenca',
  'Drochia',
  'Rîşcani',
  'Şoldăneşti',
  'Floreşti',
  'Rezina',
  'Sîngerei',
  'Bălţi',
  'Glodeni',
  'Teleneşti',
  'Făleşti',
  'Orhei',
  'Ungheni',
  'Stîngă Nistrului',
  'Călărași',
  'Străşeni',
  'Criuleni',
  'Grigoriopol',
  'Nisporeni',
  'Chişinău',
  'Ialoveni',
  'Anenii Noi',
  'Hîncesti',
  'Bender',
  'Cimişlia',
  'Causeni',
  'Leova',
  'Ștefan Vodă',
  'Comrat',
  'Basarabeasca',
  'Cantemir',
  'Cahul',
  'Taraclia',
])
export function easternOwner(r: Region) {
  const { lat } = coordinates(r)
  const { lon } = coordinates(r)
  const area = r.province ?? ''
  switch (r.home) {
    case 'poland':
      // The 1936 outline also overlaps small pieces of today's Romania.
      if (area === 'Suceava' || area === 'Botosani') return 'romania'
      if (area === 'Maramures' || area === 'Bistrita-Nasaud' || area === 'Podkarpatská Rus') return 'hungary'
      return eastOfFront(lat, lon) ? 'ussr' : 'germany'
    case 'romania':
      if (area === 'Podkarpatská Rus' || area === 'Hajdú-Bihar' || area === 'Békés') return 'hungary'
      if (bessarabia.has(area)) return 'ussr'
      break
    case 'finland':
      // Moscow peace, March 1940. Viipuri and Ladoga Karelia were ceded.
      // Petsamo still belonged to Finland on the opening day of Barbarossa.
      if (area === 'Leningrad' || area === 'City of St. Petersburg' || area === 'Karelia') return 'ussr'
      break
    case 'lithuania':
      // Memel was annexed in March 1939, before Soviet control of Lithuania.
      if (area === 'Klaipedos' && lat < 55.95) return 'germany'
      break
    case 'norway':
      // Jan Mayen, garrisoned by Free Norwegian forces.
      if (lon < 0) return 'uk'
      break
    case 'denmark':
      // British occupation of the Faroes. The theatre has no US seat, so UK
      // also represents Allied protection of the small Greenland map fragment.
      if (area === 'Eysturoyar' || area === 'Nationalparken') return 'uk'
  }
}
