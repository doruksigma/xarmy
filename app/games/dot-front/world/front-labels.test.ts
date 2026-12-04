import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { COLS, ROWS, countryIndexById } from "./geography";
import type { WorldGame, WorldUnit } from "./types";
import { worldFrontLabels, worldFrontStrengths } from "./front-labels";
import { invalidateWorldVisibility, visibleWorldUnits } from "./visibility";
import type { View } from "./render";

function army(id: number, country: string, x: number, y: number, hp = units.light.hp): WorldUnit {
  return { id, country, x, y, kind: "light", hp, cooldown: 0, stance: "manual", order: { mode: "hold" },
    path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
}
function campaign(): WorldGame {
  const territory = new Uint16Array(COLS * ROWS), own = countryIndexById.get("germany")!, enemy = countryIndexById.get("france")!;
  for (let row = 40; row < 320; row++) for (let col = 180; col < 260; col++) territory[row * COLS + col] = col < 220 ? own : enemy;
  return { version: 1, id: "front-labels", player: "germany", elapsed: 0, nextId: 10, seed: 1, month: 0, nextAi: 0,
    territory, revision: 0, countries: {}, cities: [], units: [], wars: [{ a: "germany", b: "france", at: 0 }],
    justifications: [], events: [], nextEvent: 1, result: null };
}
const total = (game: WorldGame, viewer = "germany") => worldFrontStrengths(game, viewer).reduce((sum, row) =>
  ({ own: sum.own + row.own, hostile: sum.hostile + row.hostile }), { own: 0, hostile: 0 });

test("front totals use the new aircraft health fraction and keep same-frame casualties live", () => {
  const game = campaign();
  const own = { ...army(1, "germany", 109, 72, 30), kind: "aircraft" as const };
  game.units = [own, { ...army(2, "france", 111, 72, 15), kind: "aircraft" as const }];
  assert.deepEqual(total(game), { own: 10_000, hostile: 5_000 });
  own.hp = 3;
  assert.deepEqual(total(game), { own: 1_000, hostile: 5_000 });
  assert.deepEqual(total(game, "france"), { own: 5_000, hostile: 1_000 });
});

test("real front sectors count each living nearby formation once, scale HP, and exclude rear reserves", () => {
  const game = campaign();
  game.units = [army(1, "germany", 109, 72), army(2, "germany", 109, 79, units.light.hp / 2),
    army(3, "germany", 95, 72), army(4, "france", 111, 72, units.light.hp * .75), army(5, "france", 111, 73, 0)];
  const before = structuredClone(game), rows = worldFrontStrengths(game, "germany");
  assert.ok(rows.length >= 2, "troops near distinct sectors stay distributed along the real border");
  assert.deepEqual(total(game), { own: 15_000, hostile: 7_500 });
  assert.deepEqual(total(game, "france"), { own: 7_500, hostile: 15_000 }, "online perspective swaps local sides");
  game.units[0].hp /= 2;
  assert.deepEqual(total(game), { own: 10_000, hostile: 7_500 }, "same-frame health changes update cached assignments");
  game.units[0].hp *= 2; assert.deepEqual(game, before, "counting and placement never issue orders or mutate the campaign");
  game.units[2].x = 109; invalidateWorldVisibility(game);
  assert.deepEqual(total(game), { own: 25_000, hostile: 7_500 }, "a reserve joins the count only after physically reaching the front");
});

test("front strength lookup never surveys thousands of unrelated visible neutral positions", () => {
  const game = campaign();
  game.cities = ["germany", "france"].map(owner => ({ id: owner, name: owner, owner, home: owner, x: 109, y: 72,
    terrain: "plains", port: false, capturing: null, progress: 0, production: 0 }));
  let reads = 0;
  game.units = [army(1, "germany", 109, 72), army(2, "france", 111, 72),
    ...Array.from({ length: 5000 }, (_, index) => ({ ...army(index + 3, "turkey", 120, 80), get x() { reads++; return 120; } }))];
  visibleWorldUnits(game, "germany"); reads = 0;
  assert.deepEqual(total(game), { own: 10_000, hostile: 10_000 });
  assert.equal(reads, 0, "neutral formations never enter the nearest-front search");
  game.units[0].hp /= 2;
  assert.deepEqual(total(game), { own: 5_000, hostile: 10_000 }, "cached assignment still uses live friendly health");
});

test("fog front counts ignore unseen troops and hidden movement without leaking a reserve or enemy sector", () => {
  const game = campaign(); game.options = { fog: true, difficulty: "normal" };
  game.units = [army(1, "germany", 109, 72), army(2, "germany", 109, 79),
    army(3, "france", 111, 72, units.light.hp * .75), army(4, "france", 113, 86)];
  assert.deepEqual(total(game), { own: 20_000, hostile: 7_500 });
  const before = worldFrontStrengths(game, "germany");
  game.units[3].x = 114; game.units[3].hp /= 2; invalidateWorldVisibility(game);
  assert.deepEqual(worldFrontStrengths(game, "germany"), before, "an unsighted formation cannot change any card or anchor");
  game.options.fog = false;
  assert.deepEqual(total(game), { own: 20_000, hostile: 12_500 }, "fog-off positive control includes the hidden local formation");
});

test("front cards require the viewer's actual active war and omit unrelated battles and ceasefires", () => {
  const game = campaign(); game.units = [army(1, "germany", 109, 72), army(2, "france", 111, 72), army(3, "turkey", 111, 72)];
  assert.ok(worldFrontStrengths(game, "germany").length);
  assert.deepEqual(worldFrontStrengths(game, "turkey"), []);
  game.wars = []; game.justifications = [{ from: "germany", to: "france", started: -60, readyAt: 0 }];
  assert.deepEqual(worldFrontStrengths(game, "germany"), []);
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  game.treaties = [{ a: "france", b: "germany", kind: "ceasefire", at: 0, until: 10 }];
  assert.deepEqual(worldFrontStrengths(game, "germany"), []);
  game.elapsed = 10; assert.deepEqual(worldFrontStrengths(game, "germany"), [], "expiry does not resurrect the old war");
  game.wars = [{ a: "germany", b: "france", at: 10 }];
  assert.ok(worldFrontStrengths(game, "germany").length, "an actual later declaration restores local front cards");
  game.units[1].hp = 0; invalidateWorldVisibility(game);
  assert.deepEqual(worldFrontStrengths(game, "germany"), [], "historical war records cannot keep a defeated opponent's front card alive");
});

test("far-zoom front cards stay bounded, avoid reserved UI, show sight-limited counts and disappear at detail zoom", () => {
  const game = campaign(); game.options = { fog: true, difficulty: "normal" };
  for (let i = 0; i < 16; i++) game.units.push(army(i * 2 + 1, "germany", 109, 25 + i * 8), army(i * 2 + 2, "france", 111, 25 + i * 8));
  for (const width of [390, 960]) {
    const view: View = { width, height: 800, scale: 5, x: width / 2 - 110 * 5, y: 20 - 20 * 5 };
    const reserved = [{ left: width - 120, right: width, top: 650, bottom: 800 }];
    const labels = worldFrontLabels(game, view, "germany", reserved);
    assert.ok(labels.length > 1 && labels.length <= (width < 600 ? 4 : 8));
    for (const label of labels) {
      assert.ok(label.title.startsWith("Cephe · ")); assert.equal(label.seen, true);
      assert.ok(label.bounds.left >= 5 && label.bounds.right <= width - 5 && label.bounds.top >= 5 && label.bounds.bottom <= 795);
      for (const other of [...reserved, ...labels.filter(item => item !== label).map(item => item.bounds)]) {
        assert.ok(label.bounds.right <= other.left || label.bounds.left >= other.right || label.bounds.bottom <= other.top || label.bounds.top >= other.bottom);
      }
    }
    assert.deepEqual(worldFrontLabels(game, { ...view, scale: 12 }, "germany"), []);
    assert.deepEqual(worldFrontLabels(game, { ...view, x: -5000 }, "germany"), [], "camera changes cannot leave offscreen sector badges");
  }
});
