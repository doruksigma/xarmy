import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Box3, REVISION, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const path = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('output/turkey-sentry.glb', import.meta.url))
assert.match(path, /\.glb$/i)
const data = await readFile(path)
assert.equal(data.toString('ascii', 0, 4), 'glTF')
assert.equal(data.readUInt32LE(4), 2)
assert.equal(data.readUInt32LE(8), data.length)
assert.equal(data.toString('ascii', 16, 20), 'JSON')
const manifest = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
assert.equal(manifest.asset.version, '2.0')
assert.ok(manifest.buffers.every(b => !b.uri), 'External buffer')
assert.ok(!manifest.images?.length, 'This pipeline expects solid-color PBR materials')
const gltf = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '')
const scene = gltf.scene
scene.updateMatrixWorld(true)
const bounds = obj => new Box3().setFromObject(obj, true)
const box = bounds(scene)
const size = box.getSize(new Vector3())
assert.ok(Math.abs(box.min.y) < 0.0001, 'Expected ground pivot at Y=0')
assert.ok(size.toArray().every(d => Number.isFinite(d) && d > 0), 'Empty or invalid bounds')
const materials = new Set()
let meshes = 0, triangles = 0
scene.traverse(obj => {
  assert.ok(!obj.isLight && !obj.isCamera)
  if (!obj.isMesh) return
  meshes++
  const { geometry: g, material } = obj
  for (const key of ['position', 'normal']) {
    const a = g.getAttribute(key)
    assert.ok(a?.count > 0 && a.array.every(Number.isFinite), obj.name + ': invalid ' + key)
  }
  const verts = g.attributes.position.count
  assert.equal(g.attributes.normal.count, verts)
  assert.ok(!g.index || g.index.array.every(i => i < verts), 'Bad mesh index')
  const count = g.index?.count ?? verts
  assert.ok(count > 0 && count % 3 === 0)
  triangles += count / 3
  assert.ok(material.isMeshStandardMaterial && material.opacity > 0)
  materials.add(material)
})

const sentry = scene.getObjectByName('Sentry')
if (sentry) {
  assert.ok(size.distanceTo(new Vector3(.958, .959, .958)) < .001, 'Sentry scale changed')
  assert.ok(triangles <= 12000, 'Miniature geometry budget exceeded')
}
if (sentry?.userData.batched) {
  const mesh = scene.getObjectByName('SentryMesh')
  assert.equal(meshes, 1)
  assert.equal(materials.size, 1)
  assert.ok(mesh.material.vertexColors)
  const colors = mesh.geometry.attributes.color
  assert.ok(colors.array.every(Number.isFinite))
  assert.ok(new Set(colors.array).size > 5)
  assert.ok(triangles < 3500)
} else if (sentry) {
  const part = name => {
    const child = scene.getObjectByName(name)
    assert.ok(child?.isMesh, 'Missing ' + name)
    return bounds(child)
  }
  const body = part('Body')
  assert.ok(body.getSize(new Vector3()).distanceTo(new Vector3(.86, .86, .86)) < .001)
  assert.ok(body.getCenter(new Vector3()).distanceTo(new Vector3(0, .43, 0)) < .001)
  assert.ok(part('Helmet').max.y > body.max.y)
  for (const eye of ['Eye_L', 'Eye_R']) assert.ok(part(eye).min.z > .25, 'Expected +Z forward')
  assert.ok(part('Crescent').min.x > .2 && part('Star').min.x > .2)
}
console.log(JSON.stringify({ three: REVISION, meshes, triangles, materials: materials.size,
  dimensions: size.toArray().map(x => +x.toFixed(4)), bytes: data.length }))
if (process.argv.includes('--preview')) {
  const { preview } = await import('./preview.mjs')
  await preview(path, triangles)
}
