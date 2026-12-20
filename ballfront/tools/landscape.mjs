import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

// Run against the Next.js page so the test includes the transformed iframe.
const site = process.env.BF_SITE || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader'],
})
async function check(fallback) {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(60000)
  await page.addInitScript((deny) => {
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
    if (deny)
      Element.prototype.requestFullscreen = () => Promise.reject(new DOMException('Fullscreen blocked'))
  }, fallback)
  await page.goto(new URL('/games/ballfront', site).href, { waitUntil: 'domcontentloaded' })
  const frame = page.frameLocator('[data-ballfront-stage] iframe')
  const screen = page.locator('[data-ballfront-stage]')
  const touch = await page.context().newCDPSession(page)
  // Touch real page coordinates. Locator clicks alone cannot validate the
  // portrait parent's 90-degree rotation or the joystick's direction.
  function point(selector, offset = 0) {
    return screen.evaluate(
      (stage, { selector, offset }) => {
        const iframe = stage.querySelector('iframe')
        const rect = iframe.getBoundingClientRect()
        const button = iframe.contentDocument.querySelector(selector)
        const box = button.getBoundingClientRect()
        const x = box.left + box.width * (0.5 + offset),
          y = box.top + box.height / 2
        if (!button.contains(iframe.contentDocument.elementFromPoint(x, y)))
          throw Error('Obstructed control ' + selector)
        return getComputedStyle(iframe).transform === 'none'
          ? { x: rect.left + x, y: rect.top + y }
          : { x: rect.right - y, y: rect.top + x }
      },
      { selector, offset },
    )
  }
  async function tap(selector) {
    await frame.locator(selector).first().waitFor()
    const { x, y } = await point(selector)
    await page.touchscreen.tap(x, y)
  }
  async function checkSize(width, height) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(
      ([w, h]) => {
        const child = document.querySelector('[data-ballfront-stage] iframe').contentWindow
        return child.innerWidth === Math.max(w, h) && child.innerHeight === Math.min(w, h)
      },
      [width, height],
    )
    await point('.walkStick')
    await point('.walkActions button:first-child')
    await point('.walkActions button:last-child')
    await point('.hud .displayToggle')
    await point('.commandDock .advisor')
    const dock = await frame.locator('.commandDock').evaluate((element) => {
      const { left, right, width, height, bottom } = element.getBoundingClientRect()
      return { left, right, width, height, bottom, active: !!element.querySelector('.ballLocation') }
    })
    assert.ok(dock.height <= 56 && (dock.active || dock.width <= 156), JSON.stringify(dock))
    assert.ok(
      dock.left >= 0 && dock.right <= Math.max(width, height) && dock.bottom <= Math.min(width, height),
      JSON.stringify(dock),
    )
    if (dock.active) await point('.commandDock .extraOrders')
  }
  await tap('.home .secondary button:first-child:not(:disabled)')
  await frame.locator('.walkExit').waitFor()
  await frame.locator('.walkPlace').filter({ hasText: 'Ankara' }).waitFor()
  await checkSize(390, 844)
  assert.equal(await screen.evaluate((stage) => stage === document.fullscreenElement), !fallback)
  // Exercise the stick under both cameras and the rotated parent. The map
  // is an optional overview, not a prerequisite for character movement.
  if (fallback) {
    await tap('.walkExit')
    await frame.locator('.mapWalk .walkStick').waitFor()
  }
  const stick = await point('.walkStick')
  const right = await point('.walkStick', 0.36)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stick] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [right] })
  await frame.locator('.walkStick span').evaluate(async () => {
    // At least 0.85 game-view seconds even on a slow software renderer.
    let elapsed = 0,
      last = performance.now()
    while (elapsed < 850) {
      const now = await new Promise(requestAnimationFrame)
      elapsed += Math.min(now - last, 100)
      last = now
    }
  })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  if (fallback) await tap('.walkEnter')
  await frame.locator('.walkPlace').filter({ hasNotText: 'Ankara' }).waitFor()
  await tap('.commandDock .advisor')
  const firstArmy = frame.locator('.squadPick').first()
  await firstArmy.waitFor()
  assert.match(await firstArmy.textContent(), /1\. Ordu/)
  assert.match(await firstArmy.textContent(), /10\s*\/\s*10/)
  await tap('.troopStrip button.soldier')
  await frame.locator('.ballLocation').waitFor()
  await tap('.commandDock .advisor')
  const selected = frame.locator('.soldier[aria-pressed=true]')
  await selected.first().waitFor()
  const count = await selected.count()
  assert.equal(count, 10)
  await tap('.commandDock .advisor')
  await checkSize(844, 390)
  await tap('.walkExit')
  await frame.locator('.mapWalk .walkStick').waitFor()
  await checkSize(844, 390)
  await tap('.walkEnter')
  await frame.locator('.walkExit').waitFor()
  await tap('.commandDock .advisor')
  await selected.first().waitFor()
  assert.equal(await selected.count(), count)
  await tap('.squadPick')
  await frame.locator('.ballLocation').filter({ hasText: '1. Ordu' }).waitFor()
  await tap('.hud .displayToggle')
  await frame.locator('.hud .displayToggle[aria-pressed=false]').waitFor()
  await tap('.hud .displayToggle')
  await frame.locator('.hud .displayToggle[aria-pressed=true]').waitFor()
  for (const [width, height] of [
    [568, 320],
    [667, 375],
    [1024, 768],
    [390, 844],
  ])
    await checkSize(width, height)
  assert.deepEqual(errors, [])
  await page.close()
  console.log(fallback ? 'Page fallback passed' : 'Native fullscreen passed')
}
try {
  await check(false)
  await check(true)
} finally {
  await browser.close()
}
