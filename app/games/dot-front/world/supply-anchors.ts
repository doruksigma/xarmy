import { CELL, COLS, ROWS, cities, countries, countryIndexById, initialOwners, worldCell } from "./geography";

const SIZE = COLS * ROWS;
let anchorOwners: Uint16Array | undefined;
const cityCells = new Map<string, number>();

function originalCityCell(city: { x: number; y: number }, owner: number): number {
  const direct = worldCell(city);
  if (direct >= 0 && initialOwners[direct] === owner) return direct;
  const col = Math.floor(city.x / CELL), row = Math.floor(city.y / CELL), reach = Math.ceil(.75 / CELL) + 1;
  let best = -1, distance = .75 ** 2 + 1e-9;
  for (let y = Math.max(0, row - reach); y <= Math.min(ROWS - 1, row + reach); y++) {
    for (let x = Math.max(0, col - reach); x <= Math.min(COLS - 1, col + reach); x++) {
      const cell = y * COLS + x;
      if (initialOwners[cell] !== owner) continue;
      const squared = ((x + .5) * CELL - city.x) ** 2 + ((y + .5) * CELL - city.y) ** 2;
      if (squared < distance || squared === distance && cell < best) { best = cell; distance = squared; }
    }
  }
  return best;
}

/** Immutable original national/colonial roots shared by supply and pockets.
 * Temporary construction buffers are released after this one-time atlas pass. */
export function worldInitialSupplyAnchors(): Uint16Array {
  if (anchorOwners) return anchorOwners;
  const anchors = new Uint16Array(SIZE), visited = new Uint8Array(SIZE), queue = new Uint32Array(SIZE);
  const priorities = new Map<number, number>(), capitals = new Set(countries.map(country => country.capital));
  for (const city of cities) {
    const owner = countryIndexById.get(city.controller)!, cell = originalCityCell(city, owner);
    if (cell < 0) continue;
    cityCells.set(city.id, cell);
    const priority = capitals.has(city.id) && city.country === city.controller ? 3 : city.port ? 2 : 1;
    priorities.set(cell, Math.max(priority, priorities.get(cell) ?? 0));
  }
  for (let start = 0; start < SIZE; start++) {
    const owner = initialOwners[start];
    if (!owner || visited[start]) continue;
    let head = 0, tail = 1, anchor = start, priority = priorities.get(start) ?? 0;
    queue[0] = start; visited[start] = 1;
    while (head < tail) {
      const cell = queue[head++], score = priorities.get(cell) ?? 0, col = cell % COLS;
      if (score > priority || score === priority && cell < anchor) { anchor = cell; priority = score; }
      for (let direction = 0; direction < 4; direction++) {
        const next = direction === 0 ? col ? cell - 1 : -1 : direction === 1 ? col + 1 < COLS ? cell + 1 : -1
          : direction === 2 ? cell - COLS : cell + COLS;
        if (next < 0 || next >= SIZE || visited[next] || initialOwners[next] !== owner) continue;
        visited[next] = 1; queue[tail++] = next;
      }
    }
    // Each original disconnected component keeps its own root, including
    // colonies, East Prussia and one-cell island markers. Conquests add none.
    anchors[anchor] = owner;
  }
  anchorOwners = anchors;
  return anchors;
}

export function worldInitialCityCell(id: string): number | undefined {
  worldInitialSupplyAnchors();
  return cityCells.get(id);
}
