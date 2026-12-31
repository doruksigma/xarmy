import { nation, regions } from '../atlas'
import type { Game, SceneProps } from '../contract'

// Print colours for the political sheet. Keep the sovereign flag colours
// and the diplomatic, supply and terrain keys independent of this palette.
const pigments: Record<string, string> = {
  japan: '#f5e9cc',
  china: '#eace54',
  manchukuo: '#ce8a38',
  mongolia: '#a4dff0',
  ussr: '#c4211b',
  tannutuva: '#914c72',
  india: '#d59674',
  usa: '#679acb',
  mexico: '#6aab78',
  canada: '#dca398',
  brazil: '#83bc6a',
  australia: '#a9b779',
  germany: '#82919a',
  france: '#5984dc',
  uk: '#e98784',
  italy: '#77af5a',
  poland: '#e88da4',
  turkey: '#db5043',
  spain: '#e3ac4d',
  portugal: '#58a378',
  greece: '#89ceeb',
  romania: '#f3cf48',
  finland: '#c5dff1',
  bulgaria: '#a2b551',
  yugoslavia: '#72acb9',
  austria: '#ebd1ac',
  netherlands: '#f39a42',
}

export const countryColor = (id: string) => pigments[id] ?? nation[id]?.color ?? '#919fad'

// A war front marks a shared border at war, not a prediction of troop
// locations. Use only the public war list and the current seat's visibility.
export function warNeighbors(wars: Game['wars'], country: string) {
  const enemies = new Set<string>()
  for (const [a, b] of wars) {
    if (a === country) enemies.add(b)
    if (b === country) enemies.add(a)
  }
  return enemies
}

export function hostileEdge(a: string, b: string, country: string, enemies: Set<string>, obscured: boolean) {
  return !obscured && ((a === country && enemies.has(b)) || (b === country && enemies.has(a)))
}

// Online deltas and local snapshots preserve the old province objects for
// untouched districts. Retain just that array and the two interaction IDs,
// never an old game, hidden units, React props or a different seat's data.
export function atlasUpdates() {
  let provinces: Game['provinces'] | undefined
  let selection: number | undefined, hover: number | undefined
  let seat = '',
    layer = ''
  return ({ game, mode, layer: nextLayer, country, selected }: SceneProps, hovered?: number) => {
    const previous = provinces,
      oldSelected = selection,
      oldHovered = hover
    // Reports, diplomacy and legal titles can change while the provinces
    // themselves stay identical. Recheck these less common layers in full.
    const all =
      !previous ||
      !game ||
      mode !== 'play' ||
      country !== seat ||
      nextLayer !== layer ||
      nextLayer === 'military' ||
      nextLayer === 'diplomacy' ||
      nextLayer === 'sovereignty'
    provinces = mode === 'play' ? game?.provinces : undefined
    selection = selected
    hover = hovered
    seat = country
    layer = nextLayer
    if (all || !previous || !provinces) return regions
    const dirty: (typeof regions)[number][] = []
    if (previous !== provinces)
      for (let i = 0; i < regions.length; i++) if (previous[i] !== provinces[i]) dirty.push(regions[i])
    if (oldSelected !== selected || oldHovered !== hovered)
      for (const id of new Set([oldSelected, selected, oldHovered, hovered]))
        if (id !== undefined && regions[id] && previous[id] === provinces[id]) dirty.push(regions[id])
    return dirty
  }
}
