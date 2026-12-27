import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

// Check real travel via the location readout in the embedded game.
const site = new URL(process.env.BF_SITE || 'http://127.0.0.1:3000')
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage({ viewport: { width: 848, height: 480 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(60000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('ballfront:1936:volume', '0')
    localStorage.setItem('ballfront:1936:quality', '0')
  })
  await page.goto(new URL('/games/ballfront', site).href)
  const game = page.frameLocator('[data-ballfront-stage] iframe')
  await game.getByRole('button', { name: 'Hızlı Oyun', exact: true }).click()
  const place = game.locator('.walkPlace')
  const home = place.filter({ hasText: 'Ankara' })
  await home.waitFor()
  const canvas = game.locator('.battle canvas[tabindex="0"]:not(.mini canvas)').first()
  await canvas.waitFor()
  for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) {
    if (code === 'KeyA') {
      // Simulate the outer site retaining focus after switching display modes.
      await page.evaluate(() => {
        document.body.tabIndex = -1
        document.body.focus()
      })
      assert.ok(await page.evaluate(() => document.activeElement === document.body))
    }
    if (code === 'KeyS') {
      await page.keyboard.press('m')
      await game.locator('.mapWalk').waitFor({ state: 'attached' })
      await page.keyboard.press('m')
      await home.waitFor()
    }
    await page.keyboard.down(code)
    try {
      await place.filter({ hasNotText: 'Ankara' }).waitFor({ timeout: 15000 })
      console.log(code, 'Ankara →', await place.textContent())
    } finally {
      await page.keyboard.up(code)
    }
    await page.keyboard.press('f')
    await home.waitFor()
  }
  for (const key of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp']) {
    await page.keyboard.down(key)
    await page.waitForTimeout(650)
    await page.keyboard.up(key)
    assert.match(await place.innerText(), /Ankara/)
  }
  assert.deepEqual(errors, [])
  console.log('Embedded keyboard, page focus recovery, camera switch and inert arrow keys passed')
} finally {
  await browser.close()
}
