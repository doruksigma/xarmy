// Exercise the actual Next iframe, WebGL scene and dedicated Worker in a fresh seat.
import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { mapCanvas } from './map-browser.mjs'

const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
const out = process.env.BF_SCREENSHOTS
if (out) await mkdir(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
const page = await browser.newPage({
  viewport: { width: 960, height: 540 },
  reducedMotion: 'reduce',
  hasTouch: true,
})
page.setDefaultTimeout(90000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error' && /SHADER|WebGLProgram|GL_INVALID/.test(m.text()))
    errors.push(m.text().slice(0, 230))
})
const shot = async (name) => {
  if (out) await page.screenshot({ path: out + '/walk-' + name + '.png' })
}
try {
  await page.addInitScript(() => {
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const f = page.frameLocator('[data-ballfront-stage] iframe')
  const button = (name) => f.getByRole('button', { name, exact: true })
  await button('Hızlı Oyun').click()
  await f.locator('.battle .walkExit').waitFor()
  await f.locator('.battle .shade').first().waitFor({ state: 'hidden' })
  const map = f.locator(mapCanvas)
  // Sample the white camera ring in the real minimap, not the JS store.
  const coords = () =>
    f.locator('.mini canvas').evaluate((c) => {
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let x = 0,
        y = 0,
        n = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] <= 245 || pixels[i + 1] <= 245 || pixels[i + 2] <= 245) continue
        x += (i / 4) % c.width
        y += Math.floor(i / 4 / c.width)
        n++
      }
      return [x / n, y / n]
    })
  const until = async (from, axis, sign, min = 4) => {
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(140)
      const pos = await coords()
      if ((pos[axis] - from[axis]) * sign > min) return pos
    }
    assert.fail('No movement from ' + from + ' got ' + (await coords()))
  }
  const count = async (n) =>
    f
      .locator('.troopTotal b')
      .filter({ hasText: new RegExp('^' + n + '$') })
      .waitFor()
  await count(10)
  await shot('entry')
  const start = await coords()
  assert.ok(start.every(Number.isFinite))
  await map.click({ button: 'right', position: { x: 746, y: 255 } })
  const east = await until(start, 0, 1)
  await map.click({ button: 'right', position: { x: 188, y: 320 } })
  const west = await until(east, 0, -1)
  console.log('Perspective right click', start, east, west)
  await page.keyboard.down('w')
  await page.keyboard.down('d')
  try {
    await until(west, 1, -1)
  } finally {
    await page.keyboard.up('w')
    await page.keyboard.up('d')
  }
  await map.press('m')
  await f.locator('.mapWalk').waitFor({ state: 'attached' })
  await map.press('f')
  await page.waitForTimeout(800)
  await shot('board')
  const home = await coords()
  await map.click({ button: 'right', position: { x: 192, y: 254 } })
  const left = await until(home, 0, -1)
  console.log('WASD, M and tactical right click', home, left)
  await f.locator('.troopTotal').tap()
  await count(11)
  await f.locator('.autoRecruitBtn').tap()
  await count(12)
  await button('Üretim').tap()
  const card = f.locator('.unitRoll[data-kind="infantry"]')
  await card.locator('output').filter({ hasText: /^1$/ }).waitFor()
  await shot('training')
  await count(13)
  await card.locator('.lowerRate').tap()
  await card.locator('output').filter({ hasText: /^0$/ }).waitFor()
  const last = Number(await f.locator('.troopTotal b').textContent())
  await card.locator('.rollHeading').tap()
  await count(last + 1)
  await button('Üretim').tap()
  console.log('Manual rectangle, single recurring plan and card controls passed')
  await page.setViewportSize({ width: 812, height: 375 })
  await shot('touch')
  const stick = await f.locator('.walkStick').boundingBox()
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, dx = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd' ? [] : [{ x: stick.x + stick.width / 2 + dx, y: stick.y + stick.height / 2 }],
    })
  const origin = await coords()
  await touch('touchStart')
  await touch('touchMove', 45)
  await until(origin, 0, 1)
  await touch('touchEnd')
  assert.deepEqual(errors, [])
  console.log('Landscape movement stick and WebGL passed')
} catch (e) {
  console.error(errors)
  await shot('failed').catch(() => {})
  throw e
} finally {
  await browser.close()
}
