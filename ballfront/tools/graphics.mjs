import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local Next server')
const errors = []
for (const disabled of [true, false]) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: [disabled ? '--disable-webgl' : '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  })
  try {
    const page = await browser.newPage({
      viewport: disabled ? { width: 844, height: 390 } : { width: 1280, height: 720 },
      hasTouch: disabled,
      isMobile: disabled,
    })
    page.setDefaultTimeout(60000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
    )
    await page.addInitScript((disabled) => {
      if (window === window.parent) return
      localStorage.setItem('ballfront:1936:quality', '0')
      localStorage.setItem('ballfront:1936:volume', '0')
      const get = HTMLCanvasElement.prototype.getContext
      window.failRenderer = !disabled
      HTMLCanvasElement.prototype.getContext = function (...args) {
        // Pass the feature probe, but fail when Three creates the real context.
        if (args[0] === 'webgl2' && this.isConnected && window.failRenderer)
          throw new Error('Test renderer initialization failure')
        return get.apply(this, args)
      }
      window.ops = []
      const post = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (data, ...args) {
        if (data?.op) window.ops.push(data.op)
        return post.call(this, data, ...args)
      }
    }, disabled)
    await page.goto(url.href, { waitUntil: 'domcontentloaded' })
    const game = page.frameLocator('[data-ballfront-stage] iframe')
    const button = (name) => game.getByRole('button', { name, exact: true })
    const alert = game.locator('.graphicsIssue [role="alert"]')
    await alert.waitFor()
    assert.match(await alert.innerText(), /3D görüntü başlatılamadı.*WebGL 2/)
    assert(await button('Hızlı Oyun').isDisabled())
    if (disabled) {
      await button('Yeniden dene').tap()
      assert(await alert.isVisible())
      assert.equal(await game.locator('canvas').count(), 0)
      continue
    }
    await alert.evaluate(() => (window.failRenderer = false))
    await button('Yeniden dene').click()
    await button('Hızlı Oyun').click()
    const canvas = game.locator('.battle canvas').first()
    const frame = page.frame({ url: new URL('/ballfront/index.html', url).href })
    assert(frame)
    await frame.waitForFunction(() => window.ops.includes('ready'))
    await canvas.evaluate((el) => el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
    await alert.waitFor()
    const paused = game.getByText('Oyun duraklatıldı', { exact: true })
    await paused.waitFor()
    await page.keyboard.press('Escape')
    await alert.getByRole('button', { name: 'Yeniden dene' }).click()
    await canvas.waitFor()
    await alert.waitFor({ state: 'hidden' })
    assert(await paused.isVisible())
    assert.deepEqual(
      await canvas.evaluate(() => window.ops.filter((op) => ['start', 'ready', 'pause'].includes(op))),
      ['start', 'ready', 'pause'],
    )
  } finally {
    await browser.close()
  }
}
assert.deepEqual(errors, [])
console.log('WebGL disabled, renderer startup failure, context loss, local pause and retry passed')
