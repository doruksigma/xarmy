import assert from "node:assert/strict";
import test from "node:test";
import { SOLDIERS_PER_ARMY, units } from "../config";
import { soldiersInUnit } from "../manpower";
import { worldUnitStats } from "./combat";
import { worldSoldiersInUnit } from "./manpower";

test("world aircraft personnel use the world health scale without changing classic strength", () => {
  assert.equal(worldSoldiersInUnit({ kind: "aircraft", hp: 30 }), SOLDIERS_PER_ARMY);
  assert.equal(worldSoldiersInUnit({ kind: "aircraft", hp: 15 }), 5_000);
  assert.equal(worldSoldiersInUnit({ kind: "aircraft", hp: 3 }), 1_000);
  assert.equal(worldSoldiersInUnit({ kind: "aircraft", hp: 100 }), SOLDIERS_PER_ARMY, "legacy health cannot overstate a formation before migration");
  assert.equal(soldiersInUnit({ kind: "aircraft", hp: 30 }), 3_000, "classic maps retain their 100-HP aircraft scale");
});

test("world ground strength and surviving fractions remain unchanged with bounded personnel", () => {
  for (const kind of ["light", "heavy", "artillery"] as const) for (const fraction of [0, .001, .25, .5, 1]) {
    const unit = { kind, hp: worldUnitStats(kind).hp * fraction };
    assert.equal(worldSoldiersInUnit(unit), soldiersInUnit(unit));
    assert.equal(worldUnitStats(kind).hp, units[kind].hp);
  }
  assert.equal(worldSoldiersInUnit({ kind: "aircraft", hp: .00001 }), 1);
  assert.equal(worldSoldiersInUnit({ kind: "aircraft", hp: 0 }), 0);
  assert.equal(worldSoldiersInUnit({ kind: "aircraft", hp: -10 }), 0);
});
