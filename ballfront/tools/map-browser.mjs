import assert from 'node:assert/strict'
import atlas from '../src/atlas.json' with { type: 'json' }

export const mapCanvas = '.battle canvas[tabindex="0"]:not(.mini canvas)'
export const capital = (country) => atlas.regions[atlas.nations.find((n) => n.id === country).capital]

export async function mapReady(game) {
  // The HUD can mount before the Three canvas binds input. The minimap is
  // hidden on short screens but still tracks the tactical camera.
  await game.locator(mapCanvas).waitFor()
  await game.locator('.battle .shade').first().waitFor({ state: 'hidden' })
  await game.locator('.mini canvas').waitFor({ state: 'attached' })
  const characterToggle = game.getByLabel(/^(2D Harita|2D Map|3D Karakter|3D Character|Karakter|Character)$/)
  assert.ok((await characterToggle.count()) >= 1)
  // These scenarios exercise the orthographic board, whose fixed center,
  // panels and pan gesture differ from the default third-person camera.
  if (await game.locator('.battle .walkExit').count()) {
    await game.locator(mapCanvas).press('m')
    await game.locator('.battle .walkEnter').waitFor({ state: 'attached' })
    await game.locator(mapCanvas).press('f')
  }
}

export async function checkCenter(frame, { x, y }, pannedWest = false) {
  // The minimap draws the camera ring in white at three pixels per atlas unit.
  await frame.waitForFunction(
    ({ x, y, pannedWest }) => {
      const canvas = document.querySelector('.mini canvas')
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let sx = 0,
        sy = 0,
        count = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] <= 245 || pixels[i + 1] <= 245 || pixels[i + 2] <= 245) continue
        sx += ((i / 4) % canvas.width) + 0.5
        sy += Math.floor(i / 4 / canvas.width) + 0.5
        count++
      }
      if (count < 80 || Math.abs(sy / count - y * 3) > 1) return false
      const dx = sx / count - x * 3
      return pannedWest ? dx < -6 : Math.abs(dx) <= 1
    },
    { x, y, pannedWest },
    { timeout: 15000 },
  )
}
