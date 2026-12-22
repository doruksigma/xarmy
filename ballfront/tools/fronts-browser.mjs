import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import atlas from '../src/atlas.json' with { type: 'json' }

const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local Next server')
const city = (home, city) => atlas.regions.find((r) => r.home === home && r.city === city)
const edirne = city('turkey', 'Edirne'),
  kars = city('turkey', 'Kars'),
  isolated = city('bulgaria', 'Pleven')

// Alter only this temporary profile's paused campaign, never a running Worker.
// Opposing infantry block occupation at the two seeded percentages. Long
// cooldowns and an occupied Bulgarian seat keep the fixture stable on slow GPUs.
function seed([edirne, kars, isolated]) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ballfront:1936:campaigns')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('slots', 'readwrite')
      const store = tx.objectStore('slots')
      tx.onabort = () => reject(tx.error)
      tx.oncomplete = () => resolve()
      const read = store.get('SOLO')
      read.onsuccess = () => {
        const row = read.result
        const save = JSON.parse(row.current.raw)
        const g = save.game
        g.players.bulgaria = 'Front fixture'
        g.wars.push(['bulgaria', 'turkey'])
        const edits = new Map(g.provinces.edits)
        Object.assign(edits.get(edirne.id), { attacker: 'bulgaria', capture: 42 })
        Object.assign(edits.get(kars.id), { attacker: 'bulgaria', capture: 27 })
        const idle = { path: [], tx: undefined, ty: undefined }
        for (const owner of ['turkey', 'bulgaria']) {
          const leader = g.commanders.find((c) => c.owner === owner)
          const order = owner === 'turkey' ? 'defend' : 'attack'
          Object.assign(leader, { ...idle, order, border: undefined })
          const units = g.units.filter((u) => u.owner === owner && u.squad)
          for (const [i, u] of units.entries()) {
            const place = [edirne, kars, owner === 'turkey' ? isolated : null][i]
            Object.assign(u, { ...idle, commander: leader.id, stack: undefined, cooldown: 600 })
            if (place)
              Object.assign(u, { region: place.id, x: place.x, y: place.y, supplied: place !== isolated })
          }
        }
        row.current.raw = JSON.stringify(save)
        store.put(row)
      }
      db.close()
    }
  })
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  const errors = []
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
  )
  await page.addInitScript(() => {
    if (!location.protocol.startsWith('http')) return
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
    window.commands = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      if (message?.op === 'ready') window.workerReady = true
      if (message?.op === 'cmd') window.commands.push(message.data.type)
      return post.call(this, message, ...args)
    }
  })
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const game = page.frameLocator('[data-ballfront-stage] iframe')
  const click = (name) => game.getByRole('button', { name, exact: true }).click()
  await click('Hızlı Oyun')
  const iframe = () => page.frame({ url: new URL('/ballfront/index.html', url).href })
  await iframe().waitForFunction(() => window.workerReady)
  await click('Menü')
  await click('Kaydet ve çık')
  await game.locator('.resumeCard').waitFor()
  await page.evaluate(seed, [edirne, kars, isolated])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await click('Sefere devam et')
  await click('Devam et')
  const frame = iframe()
  const card = game.locator('.squadTile[data-order="defend"]').first()
  await card.locator('.squadSelect').click()
  const squad = await card.getAttribute('data-squad')
  assert.equal(await game.locator('.mini canvas').count(), 0)
  await click('Savaşlar')
  const rows = game.locator('.frontSection article')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 2)
  assert.equal(await game.locator('.frontSection').count(), 1)
  const jump = game.locator(`.frontJump[data-region="${edirne.id}"]`)
  assert.match(await jump.innerText(), /Edirne.*Savunma[\s\S]*42%/)
  assert.match(await rows.last().innerText(), /Kars[\s\S]*27%/)
  await jump.click()

  async function verify({ id, x, y }) {
    await game.locator(`.frontFocus[data-region="${id}"]`).waitFor({ timeout: 5000 })
    assert.equal(await rows.count(), 0)
    await game.locator('.mini canvas').waitFor()
    // The minimap draws its white camera ring at three pixels per atlas unit.
    await frame.waitForFunction(
      ({ x, y }) => {
        const ctx = document.querySelector('.mini canvas').getContext('2d')
        const pixels = ctx.getImageData(Math.round(x * 3) - 15, Math.round(y * 3) - 15, 31, 31).data
        let white = 0
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] > 245 && pixels[i + 1] > 245 && pixels[i + 2] > 245) white++
        return white > 80
      },
      { x, y },
      { timeout: 15000 },
    )
    assert.equal(await card.getAttribute('data-squad'), squad)
    assert.equal(await card.getAttribute('data-selected'), 'true')
    assert.deepEqual(await frame.evaluate(() => window.commands), [])
  }
  await verify(edirne)
  await card.locator('.squadCut').click()
  await verify(isolated)
  await click('Görünümler')
  assert.equal(await game.locator('.modes button.active').innerText(), 'İkmal')
  assert.deepEqual(errors, [])
  console.log(
    'Two fronts, tactical focus, cut supply, minimap, preserved army selection and no commands passed',
  )
} finally {
  await browser.close()
}
