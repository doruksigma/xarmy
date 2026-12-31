import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { patchStandard } from './common.js'

const loader = new GLTFLoader()

function indexScene(gltf) {
  const map = new Map()
  gltf.scene.traverse((obj) => {
    if (obj.name) map.set(obj.name, obj)
  })
  return { gltf, map }
}

export async function loadBlenderAssets(onProgress) {
  const base = window.__BOGAZ_ASSETS__ || '/bogaz-ejderhasi/models/'
  const files = ['dragon.glb', 'units.glb', 'landmarks.glb']
  let done = 0
  const loaded = await Promise.all(
    files.map(
      (f) =>
        new Promise((resolve, reject) => {
          loader.load(
            base + f,
            (gltf) => {
              done++
              onProgress?.(done / files.length, f)
              resolve(indexScene(gltf))
            },
            undefined,
            (err) => reject(new Error(`Failed to load ${f}: ${err?.message || err}`)),
          )
        }),
    ),
  )
  return {
    dragon: loaded[0],
    units: loaded[1],
    landmarks: loaded[2],
  }
}

// Clone a named Blender node cleanly with optional aerial-haze + PBR envMap enhancement.
export function clonePart(pack, name, { shadow = true, envIntensity = 1.4, patch = true } = {}) {
  const src = pack.map.get(name)
  if (!src) throw new Error(`Blender asset part not found: ${name}`)
  const clone = src.clone(true)
  clone.position.set(0, 0, 0)
  clone.rotation.set(0, 0, 0)
  clone.scale.set(1, 1, 1)
  clone.traverse((c) => {
    if (!c.isMesh) return
    const mats = Array.isArray(c.material) ? c.material : [c.material]
    const next = mats.map((m) => {
      const mc = m.clone()
      if ('envMapIntensity' in mc) mc.envMapIntensity = envIntensity
      if (patch && mc.isMeshStandardMaterial) patchStandard(mc, { shadow })
      return mc
    })
    c.material = Array.isArray(c.material) ? next : next[0]
  })
  return clone
}

// Create shared faction-tinted materials per unit archetype so hundreds of combat units render fast!
const factionCache = new Map()

export function cloneUnitMesh(unitsPack, name, team) {
  const key = `${name}:${team}`
  let proto = factionCache.get(key)
  if (!proto) {
    const src = unitsPack.map.get(name)
    if (!src) throw new Error(`Unit mesh not found: ${name}`)
    proto = src.clone(true)
    proto.position.set(0, 0, 0)
    proto.rotation.set(0, 0, 0)
    proto.scale.set(1, 1, 1)

    const isBlue = team === 'blue'
    const armorCol = new THREE.Color(isBlue ? 0x2a66c8 : 0xc8323c)
    const glowCol = new THREE.Color(isBlue ? 0x4cc9ff : 0xff4c5b)

    proto.traverse((c) => {
      if (!c.isMesh) return
      const mats = Array.isArray(c.material) ? c.material : [c.material]
      const next = mats.map((m) => {
        const mc = m.clone()
        if (mc.name === 'TeamArmor') {
          mc.color.copy(armorCol)
          mc.roughness = 0.36
          mc.metalness = 0.44
        } else if (mc.name === 'TeamGlow') {
          mc.color.copy(glowCol)
          mc.emissive.copy(glowCol)
          mc.emissiveIntensity = 2.6
        }
        if ('envMapIntensity' in mc) mc.envMapIntensity = 1.45
        if (mc.isMeshStandardMaterial) patchStandard(mc, { shadow: false })
        return mc
      })
      c.material = Array.isArray(c.material) ? next : next[0]
    })
    factionCache.set(key, proto)
  }
  // Shallow geometry+material clone so all units of the same type/team share GPU shaders!
  return proto.clone(true)
}
