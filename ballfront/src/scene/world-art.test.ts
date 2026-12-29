import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { registry, regions, nations } from '../../.world-runtime/src/atlas'
import { registry as europeanRegistry } from '../atlas'
import { decodeKit, uniforms } from '../models/field-kit'
import { decodeArchitecture, townStyle, treeStyle } from './architecture'

test('Every 1936 world administration and successor has a distinct field uniform, including the European roster', async () => {
  const ids = new Set(registry.map((n) => n.id))
  assert.equal(ids.size, registry.length)
  for (const { id } of europeanRegistry) assert(ids.has(id), id)
  const glb = await readFile(new URL('../models/assets/field-kit.glb', import.meta.url))
  const kit = await decodeKit(new Uint8Array(glb).buffer)
  const shells = new Map<string, unknown>()
  for (const buildMesh of [kit.commander, kit.helmet]) {
    const variants = new Set<string>()
    for (const { id } of registry) {
      assert(Object.hasOwn(uniforms, id), id)
      const mesh = buildMesh(id)
      assert.equal(buildMesh(id), mesh, id)
      const profile = buildMesh === kit.helmet ? uniforms[id][0] : 'officer'
      if (shells.has(profile)) assert.equal(shells.get(profile), mesh.attributes.position, id)
      else shells.set(profile, mesh.attributes.position)
      variants.add(Buffer.from(mesh.attributes.color.array).toString('base64'))
    }
    assert.equal(variants.size, registry.length)
  }
  assert.equal(shells.size, 5)
})

test('All regional Blender miniatures are used by the global atlas and each starting capital has a monument', async () => {
  const glb = await readFile(new URL('../models/assets/architecture.glb', import.meta.url))
  const assets = await decodeArchitecture(new Uint8Array(glb).buffer)
  const used = new Set<string>()
  for (const r of regions) {
    if (!r.home) continue
    if (r.city) {
      const { house, landmark } = townStyle(r, true)
      assert(assets[house], r.city)
      used.add(house)
      if (landmark) {
        assert(assets[landmark], r.city)
        used.add(landmark)
      }
    }
    used.add(treeStyle(r, true, false))
  }
  for (const n of nations) {
    const style = townStyle(regions[n.capital], true)
    assert(style.landmark && assets[style.landmark], n.id)
  }
  for (const key of [
    'Pagoda',
    'Machiya',
    'Stupa',
    'Durbar',
    'Adobe',
    'Kasbah',
    'Mission',
    'Capitol',
    'Deco',
    'Stilts',
    'Tukul',
    'GreatCourt',
    'Palm',
    'Acacia',
  ]) {
    assert(used.has(key), key)
  }
  assert.equal(townStyle(regions[nations.find((n) => n.id === 'japan')!.capital], true).landmark, 'Pagoda')
  assert.equal(townStyle(regions[nations.find((n) => n.id === 'india')!.capital], true).landmark, 'Durbar')
})

const executablePath = process.env.CHROME || '/usr/bin/chromium'
test(
  'Rendered standards and countryball skins distinguish every government, including the two French commands',
  {
    skip: existsSync(executablePath) ? false : 'Set CHROME to the installed Chromium binary',
  },
  async () => {
    // Render using the real canvas, since different drawing calls can produce
    // the same flag (e.g. a crest may be completely covered by another band).
    const scripts = await build({
      entryPoints: [fileURLToPath(new URL('../models/flags.ts', import.meta.url))],
      bundle: true,
      platform: 'browser',
      write: false,
      globalName: 'flags',
      format: 'iife',
    })
    const browser = await chromium.launch({ executablePath, args: ['--disable-dev-shm-usage'] })
    try {
      const page = await browser.newPage()
      await page.addScriptTag({ content: scripts.outputFiles[0].text })
      const collisions = await page.evaluate(
        (ids) => {
          const painter = (window as typeof window & { flags: typeof import('../models/flags') }).flags
          const duplicate: string[] = []
          for (const role of ['standard', 'flagSkin'] as const) {
            const previous = new Map<string, string>()
            for (const id of ids) {
              const texture = painter[role](id)
              const image = texture.image.toDataURL()
              if (previous.has(image)) duplicate.push(role + ' ' + previous.get(image) + ' ' + id)
              previous.set(image, id)
              if (texture !== painter[role](id)) throw new Error('Texture cache miss ' + id)
              if (role === 'standard' && image !== painter.flagURL(id))
                throw new Error('Mismatched flag ' + id)
            }
          }
          return duplicate
        },
        registry.map((n) => n.id),
      )
      assert.deepEqual(collisions, [])
    } finally {
      await browser.close()
    }
  },
)
