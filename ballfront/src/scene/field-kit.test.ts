import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { allNations } from '../atlas'
import { kinds } from '../contract'
import { decodeKit, uniforms } from '../models/field-kit'
import { vehicle } from '../models/vehicles'
import { BufferGeometry } from 'three'

function valid(g: BufferGeometry) {
  g.computeBoundingSphere()
  assert.ok(g.boundingSphere && g.boundingSphere.radius > 0 && g.boundingSphere.radius < 2)
  for (const key of ['position', 'normal']) assert.ok(g.getAttribute(key).array.every(Number.isFinite))
}
test('Blender kit loads in Three with field uniforms for every scenario nation', async () => {
  const data = await readFile(new URL('../models/assets/field-kit.glb', import.meta.url))
  const kit = await decodeKit(new Uint8Array(data).buffer)
  valid(kit.body)
  valid(kit.gaze)
  assert.equal(kit.body.attributes.uv.count, kit.body.attributes.position.count)
  for (const { id } of allNations) {
    assert.ok(uniforms[id], id)
    valid(kit.helmet(id))
    assert.equal(kit.helmet(id), kit.helmet(id))
  }
})
test('Vehicles are valid at both detail levels', () => {
  for (const kind of kinds)
    if (kind !== 'infantry') for (const full of [true, false]) valid(vehicle(kind, full))
})
