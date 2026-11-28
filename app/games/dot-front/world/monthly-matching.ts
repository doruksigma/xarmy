export type MonthlyPair = { a: string; b: string; score: number };

const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const comparePair = (a: MonthlyPair, b: MonthlyPair) => b.score - a.score || compareText(a.a, b.a) || compareText(a.b, b.b);
const key = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);

/** Maximum-cardinality matching in a general (not necessarily bipartite) graph.
 * Edmonds' alternating-tree blossom contraction is O(V³); the world has 92
 * countries. Scores order deterministic choices, not a claimed weight optimum.
 * Every result retains an actual candidate's attacker/target orientation.
 */
export function selectMonthlyPairs(candidates: readonly MonthlyPair[], limit = 10): MonthlyPair[] {
  if (!Number.isFinite(limit) || limit < 1) return [];
  const edges = new Map<string, MonthlyPair>();
  for (const candidate of candidates) {
    if (!candidate.a || !candidate.b || candidate.a === candidate.b || !Number.isFinite(candidate.score)) continue;
    const pairKey = key(candidate.a, candidate.b), previous = edges.get(pairKey);
    if (!previous || comparePair(candidate, previous) < 0) edges.set(pairKey, { ...candidate });
  }
  if (!edges.size) return [];
  const names = [...new Set([...edges.values()].flatMap(pair => [pair.a, pair.b]))].sort(compareText);
  const indexByName = new Map(names.map((name, index) => [name, index]));
  const size = names.length, target = Math.min(Math.floor(limit), Math.floor(size / 2));
  const ranked = [...edges.values()].sort(comparePair);
  const graph: number[][] = Array.from({ length: size }, () => []);
  const rootOrder: number[] = [], roots = new Set<number>();
  for (const edge of ranked) {
    const a = indexByName.get(edge.a)!, b = indexByName.get(edge.b)!;
    graph[a].push(b); graph[b].push(a);
    for (const vertex of [a, b]) if (!roots.has(vertex)) { roots.add(vertex); rootOrder.push(vertex); }
  }
  const mate = new Int32Array(size).fill(-1), parent = new Int32Array(size), base = new Int32Array(size);
  const used = new Uint8Array(size), blossom = new Uint8Array(size), ancestor = new Uint8Array(size);

  const commonBase = (a: number, b: number): number => {
    ancestor.fill(0);
    while (true) {
      a = base[a]; ancestor[a] = 1;
      if (mate[a] < 0) break;
      a = parent[mate[a]];
    }
    while (true) {
      b = base[b];
      if (ancestor[b]) return b;
      b = parent[mate[b]];
    }
  };
  const markBranch = (vertex: number, common: number, child: number) => {
    while (base[vertex] !== common) {
      blossom[base[vertex]] = blossom[base[mate[vertex]]] = 1;
      parent[vertex] = child;
      child = mate[vertex]; vertex = parent[mate[vertex]];
    }
  };
  const augment = (root: number): boolean => {
    used.fill(0); parent.fill(-1);
    for (let vertex = 0; vertex < size; vertex++) base[vertex] = vertex;
    const queue = [root]; used[root] = 1;
    for (let head = 0; head < queue.length; head++) {
      const vertex = queue[head];
      for (const neighbor of graph[vertex]) {
        if (base[vertex] === base[neighbor] || mate[vertex] === neighbor) continue;
        if (neighbor === root || mate[neighbor] >= 0 && parent[mate[neighbor]] >= 0) {
          const common = commonBase(vertex, neighbor);
          blossom.fill(0); markBranch(vertex, common, neighbor); markBranch(neighbor, common, vertex);
          for (let other = 0; other < size; other++) if (blossom[base[other]]) {
            base[other] = common;
            if (!used[other]) { used[other] = 1; queue.push(other); }
          }
        } else if (parent[neighbor] < 0) {
          parent[neighbor] = vertex;
          if (mate[neighbor] < 0) {
            let current = neighbor;
            while (current >= 0) {
              const previous = parent[current], next = previous >= 0 ? mate[previous] : -1;
              mate[current] = previous;
              if (previous >= 0) mate[previous] = current;
              current = next;
            }
            return true;
          }
          const next = mate[neighbor]; used[next] = 1; queue.push(next);
        }
      }
    }
    return false;
  };
  let count = 0;
  for (const root of rootOrder) {
    if (mate[root] < 0 && augment(root)) count++;
    if (count === target) break;
  }
  const result: MonthlyPair[] = [];
  for (let vertex = 0; vertex < size; vertex++) if (mate[vertex] > vertex) {
    result.push({ ...edges.get(key(names[vertex], names[mate[vertex]]))! });
  }
  return result.sort(comparePair);
}
