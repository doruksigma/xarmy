import assert from "node:assert/strict";
import test from "node:test";
import { selectMonthlyPairs } from "./monthly-matching";
import type { MonthlyPair } from "./monthly-matching";

const pair = (a: string, b: string, score = 1): MonthlyPair => ({ a, b, score });
const assertMatching = (result: readonly MonthlyPair[], candidates: readonly MonthlyPair[]) => {
  const participants = result.flatMap(item => [item.a, item.b]);
  assert.equal(new Set(participants).size, participants.length);
  for (const item of result) assert.ok(candidates.some(candidate => candidate.a === item.a && candidate.b === item.b && candidate.score === item.score));
};

test("monthly pairing augments the greedy FR-DE counterexample into two distinct wars", () => {
  const candidates = [pair("france", "germany", 10), pair("germany", "poland", 2), pair("france", "italy", 1)];
  const result = selectMonthlyPairs(candidates);
  assert.equal(result.length, 2); assertMatching(result, candidates);
  assert.deepEqual(result, [candidates[1], candidates[2]]);
});

test("odd cycles and overlapping blossoms retain maximum cardinality", () => {
  const candidates = [pair("a", "b", 9), pair("b", "c", 8), pair("c", "a", 7),
    pair("b", "d", 6), pair("d", "e", 5), pair("e", "b", 4), pair("a", "f", 3),
    pair("c", "g", 2), pair("e", "h", 1)];
  const result = selectMonthlyPairs(candidates);
  assert.equal(result.length, 4); assertMatching(result, candidates);
});

test("reciprocal duplicates retain the best real candidate orientation without inventing a player attack", () => {
  const candidates = [pair("ai", "player", 4), pair("third", "fourth", 3), pair("fourth", "third", 6),
    pair("third", "fourth", 1), pair("ai", "player", 4)];
  const result = selectMonthlyPairs(candidates);
  assert.deepEqual(result, [pair("fourth", "third", 6), pair("ai", "player", 4)]);
  assert.ok(result.every(item => item.a !== "player")); assertMatching(result, candidates);
  assert.deepEqual(selectMonthlyPairs([...candidates].reverse()), result);
});

test("equal scores and input permutations have deterministic tie-breaking and do not mutate input", () => {
  const candidates = [pair("c", "d"), pair("b", "a"), pair("a", "b"), pair("c", "a"), pair("d", "b")];
  const before = structuredClone(candidates), result = selectMonthlyPairs(candidates);
  for (let shift = 0; shift < candidates.length; shift++) {
    const rotated = [...candidates.slice(shift), ...candidates.slice(0, shift)];
    assert.deepEqual(selectMonthlyPairs(rotated), result);
    assert.deepEqual(selectMonthlyPairs(rotated.reverse()), result);
  }
  assert.deepEqual(candidates, before); assertMatching(result, candidates);
});

test("a 92-country complete graph stops at ten wars with twenty distinct participants", () => {
  const candidates: MonthlyPair[] = [];
  for (let a = 0; a < 92; a++) for (let b = a + 1; b < 92; b++) candidates.push(pair(`country-${a}`, `country-${b}`, (a * 97 + b) % 31));
  const result = selectMonthlyPairs(candidates);
  assert.equal(result.length, 10); assertMatching(result, candidates);
  assert.equal(selectMonthlyPairs(candidates, 3).length, 3);
  assert.deepEqual(selectMonthlyPairs(candidates, 0), []);
  assert.deepEqual(selectMonthlyPairs(candidates, NaN), []);
});

test("when ten wars are impossible the function returns the true maximum rather than claiming all remaining countries can fight", () => {
  const star = Array.from({ length: 91 }, (_, index) => pair("hub", `leaf-${index}`, index));
  const result = selectMonthlyPairs(star);
  assert.equal(result.length, 1); assertMatching(result, star);
  assert.deepEqual(selectMonthlyPairs([pair("same", "same"), pair("a", "b", Infinity)]), []);
});

function exhaustiveMaximum(candidates: readonly MonthlyPair[], size: number): number {
  const connected = Array.from({ length: size }, () => new Set<number>());
  for (const candidate of candidates) {
    const a = Number(candidate.a), b = Number(candidate.b); connected[a].add(b); connected[b].add(a);
  }
  const memo = new Map<number, number>();
  const search = (remaining: number): number => {
    if (!remaining) return 0;
    const cached = memo.get(remaining); if (cached !== undefined) return cached;
    let first = 0; while (!(remaining & (1 << first))) first++;
    const without = remaining & ~(1 << first);
    let best = search(without);
    for (const neighbor of connected[first]) if (without & (1 << neighbor)) best = Math.max(best, 1 + search(without & ~(1 << neighbor)));
    memo.set(remaining, best); return best;
  };
  return search((1 << size) - 1);
}

test("blossom cardinalities agree with exhaustive independent search on 350 deterministic small graphs", () => {
  let seed = 1936;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let fixture = 0; fixture < 350; fixture++) {
    const size = 2 + fixture % 9, density = .15 + (fixture % 5) * .17, candidates: MonthlyPair[] = [];
    for (let a = 0; a < size; a++) for (let b = a + 1; b < size; b++) if (random() < density) {
      candidates.push(random() < .5 ? pair(String(a), String(b), random()) : pair(String(b), String(a), random()));
    }
    const result = selectMonthlyPairs(candidates);
    assert.equal(result.length, exhaustiveMaximum(candidates, size), `fixture ${fixture}`);
    assertMatching(result, candidates);
  }
});
