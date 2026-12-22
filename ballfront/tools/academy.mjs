import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

// No fixture, time warp or synthetic acknowledgments. The iframe must receive
// every step from its own Worker, including the one-minute justification.
const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use a local Next server')
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(30000)
  await page.addInitScript((origin) => {
    if (location.origin !== origin) return
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
  }, url.origin)
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const frame = page.frameLocator('[data-ballfront-stage] iframe')
  const click = (name, options) => frame.getByRole('button', { name, exact: true }).click(options)
  const squad = frame.locator('.squadSelect').first()
  const tip = frame.locator('.lessonTip')
  const step = (n) => tip.filter({ hasText: n + '/7' }).waitFor()

  await click('Eğitim')
  await step(1)
  await squad.click()
  await step(2)
  await click('Komutan')
  await step(2)
  await click('Tümü · 10')
  await step(3)
  await click('Sınıra dağıt')
  await click('Tüm sınırlara')
  await step(4)
  await click('Üretim')
  const kind = frame.getByLabel('Birlik türü', { exact: true })
  async function deploy(type, name) {
    await kind.selectOption(type)
    const deployed = frame.locator('.deployedCount').filter({ hasText: name + ' ×' })
    await frame.getByText('1 · Anında', { exact: true }).waitFor()
    assert.equal(await frame.getByText(/Üretim kuyruğu/).count(), 0)
    const before = Number((await deployed.innerText()).split('×')[1])
    assert.ok(Number.isInteger(before))
    await click('Üretime al')
    await deployed.filter({ hasText: new RegExp('×' + (before + 1) + '$') }).waitFor()
  }
  await deploy('motor', 'Motorize piyade')
  await step(4)
  await deploy('infantry', 'Piyade')
  await step(5)
  await click('Üretim')
  console.log('Training selection, explicit All, real border order and infantry-only advancement passed')

  const target = frame.getByLabel('Hedef ülke', { exact: true })
  await click('Diplomasi')
  await target.selectOption('bulgaria')
  await click('Gerekçe oluştur · 60 sn')
  await step(6)
  await click('Diplomasi')
  await click('Menü')
  await click('Kaydet ve çık')
  await frame.locator('.train:not(.mission)').waitFor()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await click('Eğitim')
  await click('Devam et')
  await frame.getByText('Eğitim duraklatıldı').waitFor()
  await click('Devam et')
  await step(6)
  assert.match(await tip.innerText(), /Bulgaristan/)
  console.log('TRAIN resumed at the declaration step with the original neighbor')
  await click('Diplomasi')
  await target.selectOption('bulgaria')
  await click('Savaş ilan et', { timeout: 120000 })
  await step(7)
  await click('Diplomasi')
  await squad.click()
  await click('Otomatik saldır')
  await tip.filter({ hasText: 'Eğitim tamamlandı' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('All seven steps passed after a real declaration and accepted auto attack')
} finally {
  await browser.close()
}
