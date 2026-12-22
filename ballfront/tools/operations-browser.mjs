import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
const page = await browser.newPage({
  viewport: { width: 740, height: 360 },
  hasTouch: true,
  isMobile: true,
  reducedMotion: 'reduce',
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  page.setDefaultTimeout(60000)
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
  )
  await page.addInitScript(() => {
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
    Element.prototype.requestFullscreen = () => Promise.reject(new DOMException('Fullscreen denied'))
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const game = page.frameLocator('[data-ballfront-stage] iframe')
  const tap = (name) => game.getByRole('button', { name, exact: true }).tap()
  const open = async () => {
    await game.locator('.specialOperations').tap()
    await game.locator('.operationGrid').waitFor()
    assert.equal(await game.locator('.opCard').count(), 10)
  }
  const play = async (code) => game.locator('.opCard[data-code="' + code + '"]').tap()
  const back = async () => {
    await tap('Kaydet ve çık')
    await game.locator('.specialOperations').waitFor()
  }
  const missions = {
    KARS: 'Kars',
    SAAR: 'Saarbrücken',
    POZNAN: 'Poznań',
    TRIESTE: 'Trieste',
    NARVIK: 'Narvik',
    ODESSA: 'Odessa',
    ARNHEM: 'Arnhem',
    BADAJOZ: 'Badajoz',
  }
  for (const [code, target] of Object.entries(missions)) {
    await open()
    if (code === 'KARS' && process.env.BF_SHOT) await page.screenshot({ path: process.env.BF_SHOT })
    await play(code)
    const hud = game.locator('.missionHUD').first()
    await hud.waitFor()
    assert.ok((await hud.innerText()).includes(target), code)
    await game.locator('.squadSelect').first().tap()
    await game.getByRole('button', { name: 'Sınıra dağıt', exact: true }).tap({ trial: true })
    await tap('Menü')
    await back()
    console.log('Opened and saved', code)
  }
  await page.reload({ waitUntil: 'domcontentloaded' })
  await open()
  assert.equal(await game.locator('.opCard .opTag b').count(), 8)
  await play('KARS')
  await tap('Devam et')
  await game.getByRole('button', { name: 'Kaydet ve çık', exact: true }).waitFor()
  assert.match(await game.locator('.missionHUD').first().innerText(), /Kars/)
  await back()
  assert.deepEqual(errors, [])
  console.log('Independent operation saves and Kars resume passed')
} catch (error) {
  console.error(
    errors,
    (
      await page
        .frameLocator('iframe')
        .first()
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(-450),
  )
  if (process.env.BF_SHOT) await page.screenshot({ path: process.env.BF_SHOT + '.failure.png' })
  throw error
} finally {
  await browser.close()
}
