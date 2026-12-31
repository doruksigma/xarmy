import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

// Exercise the shipped iframe and its Next API together, without intercepting
// game state, replacing storage or sharing tokens between the two browsers.
const site = new URL(process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['127.0.0.1', 'localhost', '[::1]'].includes(site.hostname), 'Use a local Next server')
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
const errors = []
const dispatch = process.env.BF_DISPATCH === '1'
const world = process.env.BF_WORLD === '1'
const api = new URL(world ? '/api/ballfront?theatre=world' : '/api/ballfront', site).href
const password = 'private-playtest'

async function session(touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 844, height: 390 } : { width: 1024, height: 640 },
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(90000)
  page.on('pageerror', (error) => errors.push(error.message))
  // Observe every poll, including those between UI actions. Reconstruct
  // province ownership from the same baseline that the iframe received.
  const seats = new Map()
  let updates = Promise.resolve()
  let patches = 0
  page.on('response', (r) => {
    if (r.url() !== api) return
    if (!r.ok()) errors.push('API ' + r.status())
    if (!r.request().postDataJSON()?.revision) return
    const body = r.json().then(
      (reply) => ({ reply }),
      (err) => ({ err }),
    )
    updates = updates
      .then(async () => {
        const { reply, err } = await body
        if (err) {
          // A queued order may intentionally cancel a slow passive poll.
          if (r.request().postDataJSON().op === 'sync' && r.request().failure()?.errorText === 'net::ERR_ABORTED') return
          throw err
        }
        if (!reply.revision) return
        const prev = seats.get(r.request().postDataJSON().revision)
        if (reply.patch) {
          assert(prev, 'missing baseline')
          patches++
          for (const [id, p] of reply.patch.provinces) prev.set(id, p.owner)
        }
        const owners = reply.game ? new Map() : prev
        if (reply.game) {
          for (const [p, ids] of reply.game.groups) for (const id of ids) owners.set(id, p.owner)
          for (const [id, p] of reply.game.provinces) owners.set(id, p.owner)
        }
        seats.set(reply.revision, owners)
      })
      .catch((err) => errors.push(String(err)))
  })
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === site.origin ? route.continue() : route.abort(),
  )
  await page.addInitScript(() => {
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
    Element.prototype.requestFullscreen = () => Promise.reject(new DOMException('Fullscreen blocked'))
  })
  await page.goto(new URL('/games/ballfront', site).href, { waitUntil: 'domcontentloaded' })
  const frame = page.frameLocator('[data-ballfront-stage] iframe')
  const click = (locator) => (touch ? locator.tap() : locator.click())
  const button = (name) => click(frame.getByRole('button', { name, exact: true }))
  const target = frame.getByLabel('Hedef ülke', { exact: true })
  const claims = frame.getByLabel('Talep edilen bölge', { exact: true })
  async function request(op, act) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) => r.url() === api && r.request().method() === 'POST' && r.request().postDataJSON().op === op,
      ),
      act?.(),
    ])
    const reply = await response.json()
    if (op === 'sync' || op === 'cmd') {
      await updates
      assert.ok(seats.has(reply.revision), 'missed reply ' + errors.join('; '))
      reply.owners = seats.get(reply.revision)
    }
    assert.equal(reply.notice, undefined, op + ' ' + reply.notice)
    assert(!reply.expired, op + ' expired')
    return reply
  }
  if (world) {
    await click(frame.locator('.theatre button').last())
    await frame.locator('.theatre button[aria-pressed=true]').filter({ hasText: 'Dünya' }).waitFor()
  }
  // Open the other player's form before starting the clock. The Rhineland
  // decision belongs to the host so a bot cannot take it while we're joining.
  const prepared = dispatch && !touch
  if (prepared) {
    await button('Özel Oda')
    await frame.locator('[type=password]').fill(password)
  }
  async function join(code, created) {
    if (code) {
      if (!prepared) await button('Özel Oda')
      await frame.getByPlaceholder('A4B3CF').fill(code)
    } else {
      await button('Sunucu Oluştur')
      await frame.getByRole('checkbox').check()
    }
    if (!prepared) await frame.locator('[type=password]').fill(password)
    await button('Ülkeni seç')
    const picked = dispatch ? !code && 'Almanya' : code && 'Bulgaristan'
    if (picked) await click(frame.locator('.nations button').filter({ hasText: picked }))
    const { room, country } = await request('join', () => button('Sefere Başla'))
    assert(room.private && room.locked)
    assert.match(room.code, /^[A-F0-9]{6}$/)
    if (code) assert.equal(room.code, code)
    assert.equal(country, picked ? (dispatch ? 'germany' : 'bulgaria') : 'turkey')
    assert.equal(room.count, code ? 2 : 1)
    created?.(room.code)
    await frame.locator('.hud').waitFor()
    assert.equal(await frame.locator('.roomCode').textContent(), room.code)
    return room.code
  }
  async function leave() {
    await button('Menü')
    assert((await request('leave', () => button('Ana menüye dön'))).left)
  }
  async function reload() {
    // Fetch the final update body before navigation discards Chromium's response buffer.
    await request('sync')
    await updates
    return request('resume', () => page.reload({ waitUntil: 'domcontentloaded' }))
  }
  return { page, frame, button, claims, target, request, join, leave, reload, patches: () => patches }
}

// The wire format groups identical fog-filtered province records.
function owner(game, region) {
  const row = game.provinces.find(([id]) => id === region)?.[1]
  return row?.owner ?? game.groups.find(([, ids]) => ids.includes(region))?.[0].owner
}
try {
  const [host, guest] = await Promise.all([session(dispatch), session(!dispatch)])
  console.log('Desktop and touch browsers ready')
  const { promise: room, resolve } = Promise.withResolvers()
  const [code] = await Promise.all([host.join(undefined, resolve), room.then((id) => guest.join(id))])
  console.log('Two browser contexts joined one locked Next room via the site iframe')

  if (dispatch) {
    const decision = host.frame.locator('.dispatchAlert button').filter({ hasText: /Karar bekleniyor.*Ren Bölgesi/s })
    // Check the hit area in one round trip. On software WebGL each extra
    // frame can cost seconds while the server's 45-second vote stays live.
    const point = await decision.evaluate((button) => {
      const box = button.getBoundingClientRect()
      const hud = document.querySelector('.hud').getBoundingClientRect()
      const frame = window.frameElement.getBoundingClientRect()
      const clear = button.innerText.includes('Ren Bölgesi') && box.top >= hud.bottom &&
        [0.1, 0.5, 0.9].every((offset) =>
          button.contains(document.elementFromPoint(box.left + offset * box.width, box.top + box.height / 2)))
      return clear && { x: frame.left + box.left + box.width / 2, y: frame.top + box.top + box.height / 2 }
    })
    assert(point, 'Rhineland decision must be unobstructed')
    console.log('Rhineland decision received')
    if (process.env.BF_HISTORY_SHOT) await host.page.screenshot({ path: process.env.BF_HISTORY_SHOT })
    await host.page.touchscreen.tap(point.x, point.y)
    console.log('Touch opened the decision')
    const answer = host.frame.locator('.gazette .historyYes')
    // The spectator brief lasts seven seconds. Capture the hit test inside
    // the frame when it appears, before a remote locator can go stale.
    const [brief, response] = await Promise.all([
      guest.frame.locator('body').evaluate((body) => new Promise((resolve, reject) => {
        const watch = new MutationObserver(check)
        const deadline = setTimeout(() => {
          watch.disconnect()
          reject(new Error('Missing Rhineland brief on the second browser'))
        }, 85000)
        function check() {
          const button = body.querySelector('.dispatchAlert button')
          if (!button?.textContent.includes('Ren Bölgesi')) return
          const r = button.getBoundingClientRect()
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          watch.disconnect()
          clearTimeout(deadline)
          resolve({ visible: button.contains(hit), hit: hit?.tagName, cls: hit?.className, top: r.top })
        }
        watch.observe(body, { childList: true, subtree: true })
        check()
      })),
      host.request('cmd', () => answer.tap({ force: true })),
    ])
    assert.equal(response.ok, 'history')
    assert.equal((response.game ?? response.patch.state).chronicle.outcomes.rhineland.result, 'accepted')
    assert(brief.visible, JSON.stringify(brief))
    await Promise.all([host, guest].map(async ({ frame }) => {
      await frame.locator('.battle.following canvas[tabindex="0"]').first().waitFor()
      assert.equal(await frame.locator('.walkBar, .walkBearing, .walkPlace, .walkHint').count(), 0)
    }))
    assert(host.patches() && guest.patches())
    assert.deepEqual(errors, [])
    console.log('Touch decision, desktop dispatch and both online projections passed')
  } else await transfer(host, guest, code)
} finally {
  await browser.close()
}

async function transfer(host, guest, code) {
  await host.button('Diplomasi')
  await host.target.selectOption('bulgaria')
  const city = host.claims.locator('option').filter({ hasText: /^Burgaz$/ })
  const id = Number(await city.getAttribute('value'))
  assert(Number.isInteger(id))
  await host.claims.selectOption(String(id))
  const offer = await host.request('cmd', () => host.button('Toprak talep et'))
  assert.equal(offer.ok, 'diplomacy')
  assert((offer.game ?? offer.patch.state).offers.some((o) => o.from === 'turkey' && o.to === 'bulgaria' && o.region === id))
  await guest.button('Diplomasi')
  await guest.target.selectOption('turkey')
  const changed = await guest.request('cmd', () => guest.button('Kabul et'))
  assert.equal(changed.owners.get(id), 'turkey')
  await guest.claims.locator('option[value="' + id + '"]').waitFor({ state: 'attached' })
  const sync = await host.request('sync')
  assert.equal(sync.owners.get(id), 'turkey')
  // The selected city now belongs to the host, so the target switches too.
  await host.target.selectOption('bulgaria')
  await host.claims.waitFor()
  assert.equal(await city.count(), 0)
  console.log('Both API projections and both diplomacy panels reflect the transfer of Burgaz')

  // Lose the actual R3F context. A reconnecting HUD alone is not sufficient:
  // the old canvas must go away and the same online seat must still sync.
  const canvas = host.frame.locator('.battle canvas[tabindex="0"]:not(.mini canvas)')
  await canvas.evaluate((c) => c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
  const warning = host.frame.locator('.graphicsIssue [role=alert]')
  await warning.filter({ hasText: '3D görüntü başlatılamadı.' }).waitFor()
  await canvas.waitFor({ state: 'detached' })
  await host.button('Yeniden dene')
  await warning.waitFor({ state: 'detached' })
  await canvas.waitFor()
  assert(await canvas.evaluate((c) => !c.getContext('webgl2').isContextLost()))
  const recovered = await host.request('sync')
  assert.equal(recovered.room.code, code)
  assert.equal(recovered.country, 'turkey')
  assert.equal(recovered.room.count, 2)
  assert.equal(recovered.owners.get(id), 'turkey')
  assert.equal(await host.frame.locator('.graphicsIssue').count(), 0)
  console.log('WebGL loss and retry restored a working canvas and the same online seat')

  const resumed = await host.reload()
  assert.equal(resumed.room.code, code)
  assert.equal(resumed.country, 'turkey')
  assert.equal(resumed.room.count, 2)
  assert.equal(owner(resumed.game, id), 'turkey')
  await host.frame.locator('.hud').waitFor()
  assert.equal(await host.frame.locator('.roomCode').textContent(), code)
  await guest.frame.locator('.panel > header button').tap()
  const players = resumed.coop.players
  assert.equal(players.length, 2)
  const peer = players.find((p) => p.country === 'bulgaria')
  await host.frame.locator('.coopButton').click()
  const sent = await host.request('coop', () => host.frame.locator('.coopInvite').click())
  assert.equal(sent.coop.outgoing, peer.id)
  const accepted = await guest.request('coop', () => guest.frame.locator('.coopAccept').tap())
  assert.equal(accepted.country, 'turkey')
  assert.equal(accepted.coop.self, peer.id)
  assert.ok(accepted.room.free.includes('bulgaria'))
  assert.equal(accepted.room.count, 2)
  assert.equal(accepted.game.countries.bulgaria.money, 0)
  for (const { name } of players) {
    await host.frame.locator('.coopButton').filter({ hasText: name }).waitFor()
    await guest.frame.locator('.coopButton').filter({ hasText: name }).waitFor()
  }
  const back = await guest.reload()
  assert.equal(back.country, 'turkey')
  assert.equal(back.coop.self, peer.id)
  assert.equal(owner(back.game, id), 'turkey')
  await guest.frame.locator('.hud').waitFor()
  console.log('Co-op accepted on mobile, both names displayed and control restored after reload')
  await host.leave()
  // Wait out a poll which could have been in flight when the host left.
  await guest.frame.locator('.coopButton b').nth(1).waitFor({ state: 'detached' })
  const alone = await guest.request('sync')
  assert.equal(alone.country, 'turkey')
  assert.deepEqual(
    alone.coop.players.map((p) => p.id),
    [peer.id],
  )
  assert(host.patches() && guest.patches(), 'both browsers should receive incremental updates')
  await guest.leave()
  assert.deepEqual(errors, [])
  console.log('Reload restored the same seat and territory, both sessions left cleanly')
}
