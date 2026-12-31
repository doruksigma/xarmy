import assert from 'node:assert/strict'
import test from 'node:test'
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Frustum,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OrthographicCamera,
  Vector3,
} from 'three'
import { boardVisibility, instanceVisibility } from './culling'

function ribbons() {
  const geometry = new BufferGeometry()
  const points: number[] = [],
    indices: number[] = [],
    ink: number[] = []
  for (const [depth, width] of [
    [-10, 0.56],
    [-10, 0.83],
    [-10, 1.17],
    [-50, -5.5],
  ]) {
    const first = points.length / 3
    for (let i = 0; i < 4; i++) {
      points.push(i, 0, depth)
      ink.push(1, 1, 1, width)
    }
    for (const index of [0, 2, 1, 1, 2, 3]) indices.push(first + index)
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setAttribute('ink', new Float32BufferAttribute(ink, 4))
  return geometry
}

test('district LOD hides small seams at a distance but promotes changed borders in a stationary view', () => {
  const lines = ribbons(),
    ridges = ribbons(),
    shore = ribbons(),
    foam = ribbons()
  const clip = boardVisibility([], [shore, foam], [lines, ridges])
  const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 35)
  clip(camera, 24)
  assert.equal(lines.drawRange.count, 18)
  assert.equal(ridges.drawRange.count, 6)
  assert.equal(lines.index, ridges.index)
  assert.equal(shore.index, foam.index)
  assert.equal(shore.drawRange.count, 18)
  assert.equal(lines.index!.array[0], 8)
  const before = lines.index!.version
  clip(camera, 25)
  assert.equal(lines.index!.version, before)
  clip(camera, 12)
  assert.equal(lines.drawRange.count, 12)
  clip(camera, 3)
  assert.equal(lines.drawRange.count, 6)
  const ink = lines.getAttribute('ink')
  for (let i = 0; i < 4; i++) ink.setW(i, -5.5)
  ink.needsUpdate = true
  clip(camera, 3)
  assert.equal(lines.drawRange.count, 12)
  assert.equal(ridges.drawRange.count, 12)
  camera.far = 100
  camera.updateProjectionMatrix()
  clip(camera, 3)
  assert.equal(lines.drawRange.count, 18)
  assert.equal(foam.drawRange.count, 24)
  camera.rotation.y = Math.PI
  clip(camera, 3)
  assert.equal(lines.drawRange.count, 0)
  assert.equal(ridges.drawRange.count, 0)
})

test('landmark batches restore the correct colours and transforms after turning the camera', () => {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2)
  const cells = [-10, 10].map((z, i) => {
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(1, 0, z))
    mesh.setColorAt(i, new Color(i, 1 - i, 0))
    return { count: 1, bounds: new Box3(new Vector3(0, 0, z - 1), new Vector3(2, 1, z + 1)) }
  })
  const update = instanceVisibility(mesh, cells)
  const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100)
  function turn(yaw: number) {
    camera.rotation.y = yaw
    camera.updateMatrixWorld()
    update(
      new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      ),
    )
  }
  turn(0)
  assert.equal(mesh.count, 1)
  assert.equal(mesh.instanceMatrix.array[14], -10)
  const initial = mesh.instanceMatrix.version
  turn(0.01)
  assert.equal(mesh.instanceMatrix.version, initial)
  turn(Math.PI / 2)
  assert.equal(mesh.count, 0)
  turn(Math.PI)
  assert.equal(mesh.instanceMatrix.array[14], 10)
  assert.equal(mesh.instanceColor!.getX(0), 1)
  turn(0)
  assert.equal(mesh.instanceMatrix.array[14], -10)
  assert.equal(mesh.instanceColor!.getX(0), 0)
})

test('offscreen capture and visible recolouring leave GPU indices untouched', () => {
  const lines = ribbons()
  const clip = boardVisibility([], [ribbons()], [lines, ribbons()])
  const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 35)
  clip(camera, 24)
  const version = lines.index!.version
  const ink = lines.getAttribute('ink')
  for (let i = 12; i < 16; i++) ink.setW(i, 0.62)
  ink.needsUpdate = true
  clip(camera, 24)
  assert.equal(lines.index!.version, version)
  for (let i = 8; i < 12; i++) ink.setXYZW(i, 1, 0, 0, 4.1)
  ink.needsUpdate = true
  clip(camera, 24)
  assert.equal(lines.index!.version, version)
  for (let i = 4; i < 8; i++) ink.setW(i, 2.5)
  ink.needsUpdate = true
  clip(camera, 24)
  assert.equal(lines.index!.version, version + 1)
  assert.equal(lines.index!.array[0], 4)
})
