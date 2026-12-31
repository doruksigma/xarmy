import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { allNations } from '../atlas'
import { decodeArchitecture, miniatures, townStyle } from './architecture'
import { contact, cottage } from './hamlets'

test('Blender scenery loads as indexed, painted local meshes for map instancing', async () => {
  const data = await readFile(new URL('../models/assets/architecture.glb', import.meta.url))
  const library = await decodeArchitecture(new Uint8Array(data).buffer)
  assert.equal(new Set(Object.values(library)).size, miniatures.length)
  for (const name of miniatures) {
    const g = library[name]
    const { position, normal, color } = g.attributes
    assert.ok(g.index && g.index.count > 0 && g.index.count % 3 === 0, name)
    assert.ok(
      g.index.array.every((i) => i < position.count),
      name,
    )
    for (const attr of [position, normal, color]) {
      assert.equal(attr.count, position.count, name)
      assert.ok(attr.array.every(Number.isFinite), name)
    }
    assert.equal(position.itemSize, 3)
    assert.equal(normal.itemSize, 3)
    assert.equal(color.itemSize, 4)
    assert.ok(
      color.normalized && (color.array instanceof Uint8Array || color.array instanceof Uint16Array),
      name,
    )
    assert.ok(
      color.array.some((v, i) => i % 4 !== 3 && v !== color.array[i % 4]),
      name,
    )
    // A Blender display-grid transform would float, bury or offset an entire batch.
    g.computeBoundingBox()
    const { min, max } = g.boundingBox!
    assert.ok(Math.abs(min.y) < 0.01 && max.y > 0.1 && max.y < 1.5, name)
    for (const axis of ['x', 'z'] as const) {
      assert.ok(-1 < min[axis] && min[axis] < 0 && 0 < max[axis] && max[axis] < 1, name)
    }
  }
  for (const { id: home } of allNations) {
    const { house, landmark } = townStyle({ home, capital: true })
    assert.ok(landmark && library[landmark] && library[house], home)
  }
})

test('City style follows the original homeland even under occupation', () => {
  const edirne = { home: 'turkey', city: 'Edirne', owner: 'bulgaria' }
  assert.deepEqual(townStyle(edirne), { house: 'Konak', landmark: 'Mosque' })
  assert.deepEqual(townStyle({ home: 'france', city: 'Lyon' }), { house: 'Mansard', landmark: undefined })
  assert.equal(townStyle({ home: 'ussr', capital: true }).landmark, 'Cathedral')
  assert.equal(townStyle({ home: 'italy', capital: true }).landmark, 'Campanile')
})

test('Map cottages use outward walls and upward roof pitches with a separate UV strip', () => {
  for (const slate of [false, true]) {
    const g = cottage(slate)
    const { position, normal, uv } = g.attributes
    assert.equal(position.count, 14 * 3)
    let pitches = 0
    for (let i = 0; i < position.count; i++) {
      const up = normal.getY(i)
      const outward = position.getX(i) * normal.getX(i) + position.getZ(i) * normal.getZ(i)
      assert.ok(outward >= 0)
      if (up > 0) {
        assert.ok(uv.getY(i) > 0.75)
        pitches++
      } else {
        assert.ok(up === 0)
        assert.ok(uv.getY(i) < 0.75)
      }
    }
    assert.equal(pitches, 18)
    g.dispose()
  }
})

test('The contact print fades to zero on all edges, peaking under the feet, not the cast', () => {
  const { data, width, height } = contact.image
  assert.ok(data instanceof Uint8Array)
  const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3]
  for (let i = 0; i < width; i++) {
    assert.equal(alpha(0, i) + alpha(width - 1, i) + alpha(i, 0) + alpha(i, height - 1), 0)
  }
  const centre = alpha(Math.round(width * 0.34), height / 2)
  assert.ok(centre > alpha(Math.round(width * 0.58), height / 2) && centre > 150)
})
