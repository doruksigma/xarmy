import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { kinds } from '../contract'
import { decodeArsenal } from '../models/arsenal'
import type { BufferGeometry } from 'three'

function miniature(g: BufferGeometry | undefined) {
  assert.ok(g?.index)
  assert.ok(g.index.count % 3 === 0 && g.index.count > 30)
  g.computeBoundingSphere()
  assert.ok(g.boundingSphere && g.boundingSphere.radius < 1.5 && g.boundingSphere.radius > 0.08)
  for (const key of ['color', 'normal', 'position', 'polish']) {
    const attr: ReturnType<BufferGeometry['getAttribute']> = g.getAttribute(key)
    assert.equal(attr.count, g.getAttribute('position').count)
    assert.ok(attr.array.every(Number.isFinite))
  }
  assert.equal(g.getAttribute('color').itemSize, 3)
  assert.equal(g.getAttribute('polish').itemSize, 2)
  assert.ok(new Set(g.getAttribute('polish').array).size > 2)
  const normal = g.getAttribute('normal')
  assert.ok(g.index.array.every((index) => index < normal.count))
  for (let i = 0; i < normal.count; i++) {
    const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))
    assert.ok(Math.abs(length - 1) < 0.01, g.name + ' invalid quantized normal')
  }
}

test('Blender arsenal renders each non-infantry unit in independent, reusable Three geometries', async () => {
  const glb = await readFile(new URL('../models/assets/arsenal.glb', import.meta.url))
  assert.ok(glb.byteLength < 1.5 * 1024 * 1024, 'Check that the GLB was compacted for the browser')
  const arsenal = await decodeArsenal(new Uint8Array(glb).buffer)
  for (const kind of kinds) {
    const g = arsenal.vehicle(kind)
    if (kind === 'infantry') assert.equal(g, undefined)
    else {
      miniature(g)
      assert.equal(g, arsenal.vehicle(kind))
    }
  }
  for (const part of ['turret', 'tankCannon'] as const) {
    miniature(arsenal.extra(part))
    miniature(arsenal.extra(part, true))
    assert.notEqual(arsenal.extra(part), arsenal.extra(part, true))
  }
  miniature(arsenal.extra('propeller'))
})
