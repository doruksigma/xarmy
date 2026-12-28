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

function painted(g: BufferGeometry) {
  valid(g)
  const count = g.attributes.position.count
  assert.ok(g.index && g.index.count > 0 && g.index.count % 3 === 0)
  assert.ok(g.index.array.every((i) => i < count))
  assert.equal(g.attributes.normal.count, count)
  for (const [name, width] of [['color', 3], ['polish', 2]] as const) {
    const channel = g.attributes[name]
    assert.equal(channel.count, count)
    assert.equal(channel.itemSize, width)
    assert.ok(channel.normalized && channel.array instanceof Uint8Array)
    assert.ok(channel.array.some((byte) => byte !== channel.array[0]))
  }
}

test('Blender kit loads in Three with field uniforms for every scenario nation', async () => {
  const data = await readFile(new URL('../models/assets/field-kit.glb', import.meta.url))
  const kit = await decodeKit(new Uint8Array(data).buffer)
  valid(kit.body)
  painted(kit.gaze)
  painted(kit.rifle)
  painted(kit.staff)
  assert.equal(kit.body.attributes.uv.count, kit.body.attributes.position.count)
  assert.ok(kit.body.attributes.uv.array.every(Number.isFinite))
  kit.gaze.computeBoundingBox()
  assert.ok(kit.gaze.boundingBox!.min.z > 0, 'Eyes must face forward')
  kit.rifle.computeBoundingBox()
  const rifle = kit.rifle.boundingBox!
  assert.ok(rifle.max.y - 0.114 > 0.43 && rifle.min.y - 0.114 >= -0.43, 'Rifle at the hand pivot')

  // National dyes are separate, but geometry buffers must be shared within a profile.
  const shapes = new Map<string, BufferGeometry>()
  function checkProfile(profile: string, g: BufferGeometry) {
    const reference = shapes.get(profile)
    if (!reference) {
      painted(g)
      shapes.set(profile, g)
      return
    }
    assert.equal(reference.index, g.index)
    for (const key of ['position', 'normal', 'polish']) assert.equal(reference.attributes[key], g.attributes[key])
    assert.notEqual(reference.attributes.color.array, g.attributes.color.array)
    assert.equal(reference.attributes.color.count, g.attributes.color.count)
  }
  for (const { id } of allNations) {
    assert.ok(uniforms[id], id)
    checkProfile(uniforms[id][0], kit.helmet(id))
    checkProfile('Officer', kit.commander(id))
    assert.equal(kit.helmet(id), kit.helmet(id))
    assert.equal(kit.commander(id), kit.commander(id))
  }
  assert.equal(new Set([...shapes.values()].map((g) => g.attributes.position)).size, shapes.size)
  for (const variant of [kit.commander, kit.helmet]) {
    const a = variant('turkey').attributes.color.array
    const b = variant('italy').attributes.color.array
    assert.ok(a.some((byte, i) => byte !== b[i]), 'The uniforms must reflect national colours')
  }
})
test('Vehicles are valid at both detail levels', () => {
  for (const kind of kinds)
    if (kind !== 'infantry') for (const full of [true, false]) valid(vehicle(kind, full))
})
