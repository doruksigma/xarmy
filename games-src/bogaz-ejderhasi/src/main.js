import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { U } from './common.js'
import { buildDepthMap, districtName } from './geo.js'
import { createSkySystem, TIME_PRESETS } from './sky.js'
import { createWater } from './water.js'
import { createIstanbul } from './city.js'
import { createDragon } from './dragon.js'
import { createEffects } from './fx.js'
import { createAudio } from './audio.js'
import { loadBlenderAssets } from './assets.js'
import { createWarSystem, UNIT_DEFS, FLAG_DEFS } from './war.js'

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

async function startGame() {
  const $ = (id) => document.getElementById(id)
  const loadBar = $('loadBar')
  const loadTxt = $('loadTxt')
  const loaderEl = $('loader')

  // --- 1. WEBGL2 PHOTOREALISTIC RENDERER + HDR BLOOM COMPOSER ---
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  })
  const isMobileScreen =
    (window.matchMedia && (window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(hover: none)').matches)) ||
    window.innerWidth <= 920
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobileScreen ? 1.5 : 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.95
  renderer.outputColorSpace = THREE.SRGBColorSpace
  document.body.insertBefore(renderer.domElement, document.body.firstChild)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.8, 32000)

  // HDR HalfFloat RenderTarget -> RenderPass -> UnrealBloomPass -> OutputPass (ACESFilmic + sRGB)
  const composerTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(window.innerWidth * renderer.getPixelRatio())),
    Math.max(1, Math.floor(window.innerHeight * renderer.getPixelRatio())),
    { type: THREE.HalfFloatType },
  )
  const composer = new EffectComposer(renderer, composerTarget)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.34,
    0.44,
    1.38,
  )
  composer.addPass(bloom)
  composer.addPass(new OutputPass())

  // --- 2. LOAD REAL BLENDER 4.0.2 PBR MODELS ---
  const assets = await loadBlenderAssets((p, file) => {
    if (loadBar) loadBar.style.transform = `scaleX(${(0.2 + p * 0.7).toFixed(2)})`
    if (loadTxt) loadTxt.textContent = `Blender 3B modeller yükleniyor (${file})…`
  })
  if (loadBar) loadBar.style.transform = 'scaleX(1)'

  // --- 3. BUILD WORLD, BLENDER DRAGON, BLENDER ISTANBUL & MAVI vs KIRMIZI WAR ---
  buildDepthMap()
  const sky = createSkySystem(scene, renderer)
  const water = createWater(scene)
  const istanbul = createIstanbul(scene, assets.landmarks)
  const dragon = createDragon(scene, renderer, assets.dragon)
  const fx = createEffects(scene)
  const audio = createAudio()
  const war = createWarSystem(scene, assets.units, audio)

  // Generate real-time PMREM HDR sky environment map so Blender metals, glass & dragon scales reflect Istanbul's sky!
  const pmrem = new THREE.PMREMGenerator(renderer)
  let envRT = null
  const envScene = new THREE.Scene()
  const envSphere = new THREE.Mesh(
    new THREE.SphereGeometry(50, 24, 16),
    new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `
        uniform sampler2D uSkyLUT;
        varying vec3 vD;
        void main(){
          vec3 d = normalize(vD);
          float az = atan(d.x, -d.z)/6.2831853 + .5;
          float e = asin(clamp(d.y, -1., 1.));
          float v = .5 + .5*sign(e)*sqrt(abs(e)/1.5707963);
          gl_FragColor = vec4(texture2D(uSkyLUT, vec2(az, v)).rgb * 1.15, 1.);
        }
      `,
      side: THREE.BackSide,
    }),
  )
  envScene.add(envSphere)

  function refreshEnvMap() {
    sky.update(0.016, camera)
    const next = pmrem.fromScene(envScene, 0.02)
    scene.environment = next.texture
    if (envRT) envRT.dispose()
    envRT = next
  }
  refreshEnvMap()
  if (loaderEl) loaderEl.classList.add('done')

  // --- 4. 2D TACTICAL OVERLAY CANVAS FOR FLOATING A..G FLAG MARKERS ---
  const ovCanvas = $('overlay')
  const ovCtx = ovCanvas.getContext('2d')
  function sizeOverlay() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    ovCanvas.width = Math.floor(window.innerWidth * dpr)
    ovCanvas.height = Math.floor(window.innerHeight * dpr)
    ovCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  sizeOverlay()

  // --- 5. HUD & HAMMER DEPLOYMENT MODAL REFERENCES ---
  const introEl = $('intro')
  const hudEl = $('hud')
  const districtEl = $('district')
  const altEl = $('altVal')
  const spdEl = $('spdVal')
  const stamBar = $('stamBar')
  const toastEl = $('toast')
  const toastTitle = $('toastTitle')
  const toastSub = $('toastSub')
  const timeBtn = $('timeBtn')
  const camBtn = $('camBtn')
  const muteBtn = $('muteBtn')

  // Top Mavi vs Kırmızı Scoreboard elements
  const blueTotalEl = $('blueTotal')
  const redTotalEl = $('redTotal')
  const blueFlagsEl = $('blueFlags')
  const redFlagsEl = $('redFlags')
  const blueBreakEl = $('blueBreak')
  const redBreakEl = $('redBreak')
  const killsValEl = $('killsVal')
  const flagStripEl = $('flagStrip')

  // Build A..G flag strip pills
  const flagPills = FLAG_DEFS.map((fd) => {
    const el = document.createElement('div')
    el.className = 'flagPill'
    el.innerHTML = `<span class="fpKey">${fd.key}</span><div class="fpBar"><i></i></div>`
    flagStripEl.appendChild(el)
    return { key: fd.key, el, bar: el.querySelector('i') }
  })

  // Pause & Hammer Spawn Modal!
  const spawnModal = $('spawnModal')
  const spawnTitle = $('spawnTitle')
  const spawnSub = $('spawnSub')
  const spawnLocRow = $('spawnLocRow')
  const spawnGrid = $('spawnGrid')
  const spawnLog = $('spawnLog')
  const resumeBtn = $('resumeBtn')

  let playing = false
  let paused = false
  let spawnTeam = 'blue'
  let spawnLoc = 'front'
  let hudHidden = false
  let camMode = 0
  const CAM_LABELS = ['Sinematik', 'Yakın Kanat', 'Panorama']

  // Location buttons inside Hammer Modal (Cephe + Karargâh + A..G)
  const LOC_OPTIONS = [
    { key: 'front', label: '🔥 Cephe (Köprü)' },
    { key: 'hq', label: '🏰 Karargâh' },
    ...FLAG_DEFS.map((f) => ({ key: f.key, label: `${f.key} · ${f.name.split(' ')[0]}` })),
  ]
  function renderLocButtons() {
    spawnLocRow.innerHTML = ''
    for (const opt of LOC_OPTIONS) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'locChip' + (spawnLoc === opt.key ? ' active' : '')
      b.textContent = opt.label
      b.onclick = () => {
        spawnLoc = opt.key
        renderLocButtons()
      }
      spawnLocRow.appendChild(b)
    }
  }

  function renderSpawnGrid() {
    const st = war.getStats()
    const counts = spawnTeam === 'blue' ? st.blue : st.red
    spawnSub.textContent =
      spawnTeam === 'blue'
        ? `Mavi Ordu Aktif Kuvvet: ${counts.total} Birlik · Oyun Duraklatıldı`
        : `Kırmızı Ordu Aktif Kuvvet: ${counts.total} Birlik · Oyun Duraklatıldı`
    spawnGrid.innerHTML = ''
    for (const def of Object.values(UNIT_DEFS)) {
      const card = document.createElement('div')
      card.className = 'unitCard'
      card.innerHTML = `
        <div class="uHead">
          <span class="uIcon">${def.icon}</span>
          <div>
            <div class="uName">${def.name}</div>
            <div class="uDesc">${def.desc}</div>
          </div>
          <span class="uCount">Mevcut: <b>${counts[def.id]}</b></span>
        </div>
        <div class="uBtns">
          <button type="button" data-n="1">+1 Ekle</button>
          <button type="button" data-n="5">+5 Ekle</button>
          <button type="button" data-n="10">+10 Ordu</button>
        </div>
      `
      card.querySelectorAll('button').forEach((btn) => {
        btn.onclick = () => {
          const n = Number(btn.dataset.n)
          const added = war.spawnBatch(spawnTeam, def.id, n, spawnLoc)
          const teamTr = spawnTeam === 'blue' ? 'Mavi' : 'Kırmızı'
          const locTr = LOC_OPTIONS.find((x) => x.key === spawnLoc)?.label || spawnLoc
          spawnLog.textContent =
            added > 0
              ? `✓ +${added} ${teamTr} ${def.name} → ${locTr} noktasına konuşlandırıldı!`
              : 'Maksimum birlik limitine (240) ulaşıldı.'
          renderSpawnGrid()
          syncWarHud()
        }
      })
      spawnGrid.appendChild(card)
    }
  }

  function openHammerModal(team) {
    if (!playing) beginFlight()
    spawnTeam = team
    paused = true
    mouseFire = false
    orbiting = false
    keys.clear()
    resetTouchInputs()
    spawnModal.dataset.team = team
    spawnTitle.textContent = team === 'blue' ? '🔨 MAVİ ORDU · BİRLİK EKLE' : '🔨 KIRMIZI ORDU · BİRLİK EKLE'
    spawnLog.textContent = 'Oyun duraklatıldı — dilediğin birlikleri ekleyip savaşa devam et!'
    renderLocButtons()
    renderSpawnGrid()
    spawnModal.classList.add('open')
  }

  function closeHammerModal() {
    if (!paused) return
    paused = false
    spawnModal.classList.remove('open')
    lastTime = performance.now() * 0.001
  }

  $('blueHammer').addEventListener('click', (e) => { e.stopPropagation(); openHammerModal('blue') })
  $('redHammer').addEventListener('click', (e) => { e.stopPropagation(); openHammerModal('red') })
  resumeBtn.addEventListener('click', closeHammerModal)
  spawnModal.addEventListener('click', (e) => { if (e.target === spawnModal) closeHammerModal() })

  let toastTimer = 0
  function showToast(title, sub = '', dur = 3.4) {
    toastTitle.textContent = title
    toastSub.textContent = sub
    toastEl.classList.add('show')
    toastTimer = dur
  }

  function setPill(btn, icon, label) {
    btn.innerHTML = `${icon}<span class="pTxt"> ${label}</span>`
  }

  // --- 6. FLIGHT CONTROLS (DESKTOP + MULTI-TOUCH MOBILE JOYSTICK & ACTION BUTTONS) ---
  const keys = new Set()
  let mouseX = 0, mouseY = 0, mouseActive = false
  let mouseFire = false
  let orbiting = false, orbitPointerId = null, orbitYaw = 0, orbitPitch = 0.16, lastPX = 0, lastPY = 0
  let camPunch = 0

  // Multi-touch virtual joystick & combat action state
  let touchUIEnabled = false
  let joyPointerId = null, joyOriginX = 0, joyOriginY = 0
  let joyTurn = 0, joyPitch = 0, joyActive = false
  let touchFire = false, touchFlap = false, touchDive = false

  const touchToggleBtn = $('touchToggleBtn')
  const joyZone = $('joyZone')
  const joyBase = $('joyBase')
  const joyKnob = $('joyKnob')
  const btnFire = $('btnFire')
  const btnFlap = $('btnFlap')
  const btnDive = $('btnDive')
  const btnRoar = $('btnRoar')

  function setTouchUI(enabled) {
    touchUIEnabled = !!enabled
    document.body.classList.toggle('touch-ui', touchUIEnabled)
    if (touchToggleBtn) touchToggleBtn.classList.toggle('active', touchUIEnabled)
    if (!touchUIEnabled) resetTouchInputs()
  }

  function resetJoystickVisual() {
    joyPointerId = null
    joyActive = false
    joyTurn = 0
    joyPitch = 0
    if (joyBase) {
      joyBase.classList.remove('active')
      joyBase.style.transform = ''
    }
    if (joyKnob) joyKnob.style.transform = 'translate3d(0,0,0)'
  }

  const buttonPointerSets = []
  function resetTouchInputs() {
    resetJoystickVisual()
    touchFire = false
    touchFlap = false
    touchDive = false
    orbitPointerId = null
    orbiting = false
    for (const s of buttonPointerSets) {
      s.ids.clear()
      s.btn.classList.remove('active')
    }
  }

  function triggerRoarAction() {
    if (!playing || paused) return
    audio.ensure()
    dragon.triggerRoar()
    fx.triggerRoarWave(dragon.getMuzzleWorld(), dragon.root.quaternion)
    war.applyRoar(dragon.state.pos)
    audio.playRoar()
    camPunch = Math.min(1, camPunch + 0.65)
  }

  // Auto-enable ergonomic mobile touch UI on phones, tablets, and coarse-pointer screens
  const autoTouch =
    (window.matchMedia && (window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(hover: none)').matches)) ||
    (navigator.maxTouchPoints || 0) > 0 ||
    window.innerWidth <= 920
  setTouchUI(autoTouch)

  touchToggleBtn?.addEventListener('click', (e) => {
    e.stopPropagation()
    setTouchUI(!touchUIEnabled)
    showToast(
      touchUIEnabled ? 'DOKUNMATİK KONTROL AÇIK' : 'DOKUNMATİK KONTROL KAPALI',
      touchUIEnabled ? 'Sol Joystick + Sağ Ateş / Kanat / Dalış aktif' : 'Klavye / Fare modu',
      1.8,
    )
  })

  // Virtual 360° Flight Joystick (left thumb — dynamic floating catch + smooth center spring)
  function updateJoystickFromClient(clientX, clientY) {
    const baseSize = joyBase ? joyBase.offsetWidth || 130 : 130
    const maxR = Math.max(36, baseSize * 0.41)
    const rawX = clientX - joyOriginX
    const rawY = clientY - joyOriginY
    const dist = Math.hypot(rawX, rawY)
    const clampedDist = Math.min(dist, maxR)
    const ang = dist > 0.001 ? Math.atan2(rawY, rawX) : 0
    const kx = Math.cos(ang) * clampedDist
    const ky = Math.sin(ang) * clampedDist
    if (joyKnob) joyKnob.style.transform = `translate3d(${kx.toFixed(1)}px,${ky.toFixed(1)}px,0)`

    const nx = kx / maxR
    const ny = ky / maxR
    const mag = Math.hypot(nx, ny)
    if (mag < 0.08) {
      joyTurn = 0
      joyPitch = 0
    } else {
      const scaled = (mag - 0.08) / 0.92
      const curved = 0.55 * scaled + 0.45 * scaled * scaled
      joyTurn = clamp((nx / mag) * curved * 1.05, -1, 1)
      // Pushing thumb UP (ny < 0) pitches dragon UP to climb; pushing DOWN dives smoothly!
      joyPitch = clamp((-ny / mag) * curved * 1.02, -1, 1)
    }
  }

  if (joyZone && joyBase) {
    joyZone.addEventListener('pointerdown', (e) => {
      if (!playing || paused || joyPointerId !== null) return
      e.preventDefault()
      e.stopPropagation()
      audio.ensure()
      setTouchUI(true)
      mouseActive = false
      mouseFire = false
      joyPointerId = e.pointerId
      joyActive = true
      try { joyZone.setPointerCapture(e.pointerId) } catch {}

      const rect = joyBase.getBoundingClientRect()
      const restCx = rect.left + rect.width * 0.5
      const restCy = rect.top + rect.height * 0.5
      const dRest = Math.hypot(e.clientX - restCx, e.clientY - restCy)
      // If thumb lands inside the visible ring, anchor cleanly at ring center; otherwise float ring to thumb!
      if (dRest <= rect.width * 0.58) {
        joyOriginX = restCx
        joyOriginY = restCy
        joyBase.style.transform = ''
      } else {
        const shiftX = clamp(e.clientX - restCx, -42, 62)
        const shiftY = clamp(e.clientY - restCy, -58, 34)
        joyOriginX = restCx + shiftX
        joyOriginY = restCy + shiftY
        joyBase.style.transform = `translate3d(${shiftX.toFixed(1)}px,${shiftY.toFixed(1)}px,0)`
      }
      joyBase.classList.add('active')
      updateJoystickFromClient(e.clientX, e.clientY)
    })

    joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyPointerId) return
      e.preventDefault()
      updateJoystickFromClient(e.clientX, e.clientY)
    })

    const endJoy = (e) => {
      if (e.pointerId !== joyPointerId) return
      resetJoystickVisual()
    }
    joyZone.addEventListener('pointerup', endJoy)
    joyZone.addEventListener('pointercancel', endJoy)
    joyZone.addEventListener('lostpointercapture', endJoy)
  }

  // Multi-touch ergonomic combat buttons (Fire, Flap, Dive, Roar)
  function bindTouchHoldButton(btn, onHoldChange, onPressOnce) {
    if (!btn) return
    const ids = new Set()
    buttonPointerSets.push({ btn, ids })

    btn.addEventListener('pointerdown', (e) => {
      if (!playing || paused) return
      e.preventDefault()
      e.stopPropagation()
      audio.ensure()
      if (e.pointerType === 'touch') {
        setTouchUI(true)
        mouseActive = false
        mouseFire = false
      }
      ids.add(e.pointerId)
      try { btn.setPointerCapture(e.pointerId) } catch {}
      btn.classList.add('active')
      onPressOnce?.()
      onHoldChange?.(true)
    })

    const release = (e) => {
      if (!ids.has(e.pointerId)) return
      ids.delete(e.pointerId)
      if (ids.size === 0) {
        btn.classList.remove('active')
        onHoldChange?.(false)
      }
    }
    btn.addEventListener('pointerup', release)
    btn.addEventListener('pointercancel', release)
    btn.addEventListener('lostpointercapture', release)
  }

  bindTouchHoldButton(btnFire, (v) => { touchFire = v })
  bindTouchHoldButton(btnFlap, (v) => { touchFlap = v }, () => { dragon.triggerFlap() })
  bindTouchHoldButton(btnDive, (v) => { touchDive = v })
  bindTouchHoldButton(btnRoar, null, () => { triggerRoarAction() })

  function beginFlight() {
    if (playing) return
    playing = true
    audio.ensure()
    introEl.classList.add('hidden')
    hudEl.classList.add('visible')
    dragon.triggerFlap()
    showToast(
      'İSTANBUL BOĞAZI SAVAŞI',
      touchUIEnabled
        ? 'Sol Joystick ile uç · 🔥 Ateş & 🪽 Kanat ile cepheyi yak!'
        : 'Mavi vs Kırmızı A–G bayrakları için çarpışıyor — ateşinle cepheyi yak!',
      4.0,
    )
  }

  $('startBtn').addEventListener('click', beginFlight)
  timeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const p = sky.nextPreset()
    setPill(timeBtn, '☀️', p.label)
    setTimeout(refreshEnvMap, 450)
    showToast(p.label.toUpperCase(), 'Boğaz atmosferi ve yansımalar güncelleniyor', 2.0)
  })
  camBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    camMode = (camMode + 1) % CAM_LABELS.length
    setPill(camBtn, '👁️', CAM_LABELS[camMode])
  })
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    audio.ensure()
    const m = audio.toggleMute()
    setPill(muteBtn, m ? '🔇' : '🔊', m ? 'Kapalı' : 'Ses')
  })

  window.addEventListener('keydown', (e) => {
    if (paused) {
      if (e.code === 'Escape' || e.code === 'Enter') { e.preventDefault(); closeHammerModal() }
      return
    }
    if (!playing && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault(); beginFlight(); return
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    if (!keys.has(e.code)) {
      if (e.code === 'Space' && playing) dragon.triggerFlap()
      if (e.code === 'KeyE' && playing) triggerRoarAction()
      if (e.code === 'KeyT') {
        const p = sky.nextPreset()
        setPill(timeBtn, '☀️', p.label)
        setTimeout(refreshEnvMap, 450)
        showToast(p.label.toUpperCase(), 'Gökyüzü ve ışık güncellendi', 2.0)
      }
      if (e.code === 'KeyV') {
        camMode = (camMode + 1) % CAM_LABELS.length
        setPill(camBtn, '👁️', CAM_LABELS[camMode])
      }
      if (e.code === 'KeyH') {
        hudHidden = !hudHidden
        hudEl.style.opacity = hudHidden ? '0' : ''
        toastEl.style.display = hudHidden ? 'none' : ''
      }
      if (e.code === 'KeyM') {
        const m = audio.toggleMute()
        setPill(muteBtn, m ? '🔇' : '🔊', m ? 'Kapalı' : 'Ses')
      }
      if (e.code === 'Digit1' && playing) openHammerModal('blue')
      if (e.code === 'Digit2' && playing) openHammerModal('red')
    }
    keys.add(e.code)
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.addEventListener('blur', () => { keys.clear(); mouseFire = false; resetTouchInputs() })

  const dom = renderer.domElement
  dom.addEventListener('contextmenu', (e) => e.preventDefault())
  dom.addEventListener('pointerdown', (e) => {
    if (!playing || paused) return
    audio.ensure()
    if (e.pointerType === 'touch') {
      // Touch drag on open sky pans camera gently without triggering accidental fire or stuck cursor!
      setTouchUI(true)
      mouseActive = false
      mouseFire = false
      if (orbitPointerId === null) {
        orbitPointerId = e.pointerId
        orbiting = true
        lastPX = e.clientX
        lastPY = e.clientY
      }
      return
    }
    if (e.button === 2) {
      orbitPointerId = e.pointerId
      orbiting = true; lastPX = e.clientX; lastPY = e.clientY
    } else if (e.button === 0) {
      mouseFire = true
    }
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerId === orbitPointerId) {
      orbitPointerId = null
      orbiting = false
    }
    if (e.pointerType !== 'touch') {
      if (e.button === 2) orbiting = false
      if (e.button === 0) mouseFire = false
    }
  })
  window.addEventListener('pointercancel', (e) => {
    if (e.pointerId === orbitPointerId) {
      orbitPointerId = null
      orbiting = false
    }
  })
  window.addEventListener('pointermove', (e) => {
    if (paused) return
    if (orbiting && (orbitPointerId === null || e.pointerId === orbitPointerId)) {
      orbitYaw -= (e.clientX - lastPX) * 0.0065
      orbitPitch = clamp(orbitPitch + (e.clientY - lastPY) * 0.005, -0.45, 1.05)
      lastPX = e.clientX; lastPY = e.clientY
      return
    }
    if (!playing || e.pointerType === 'touch') return
    const nx = (e.clientX / window.innerWidth) * 2 - 1
    const ny = (e.clientY / window.innerHeight) * 2 - 1
    mouseX = Math.abs(nx) < 0.06 ? 0 : (nx - Math.sign(nx) * 0.06) / 0.94
    mouseY = Math.abs(ny) < 0.06 ? 0 : (ny - Math.sign(ny) * 0.06) / 0.94
    mouseActive = true
  })

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
    composer.setSize(window.innerWidth, window.innerHeight)
    bloom.setSize(window.innerWidth, window.innerHeight)
    sizeOverlay()
  })

  function syncWarHud() {
    const ws = war.getStats()
    blueTotalEl.textContent = ws.blue.total
    redTotalEl.textContent = ws.red.total
    blueFlagsEl.textContent = `${ws.blue.flags} ⚑`
    redFlagsEl.textContent = `${ws.red.flags} ⚑`
    blueBreakEl.textContent = `🪖${ws.blue.infantry} 🚛${ws.blue.motorized} 🛡️${ws.blue.tank} ✈️${ws.blue.jet} 🎯${ws.blue.aa}`
    redBreakEl.textContent = `🪖${ws.red.infantry} 🚛${ws.red.motorized} 🛡️${ws.red.tank} ✈️${ws.red.jet} 🎯${ws.red.aa}`
    killsValEl.textContent = ws.dragonKills
    for (let i = 0; i < ws.flags.length; i++) {
      const fl = ws.flags[i]
      const fp = flagPills[i]
      fp.el.dataset.owner = fl.owner
      fp.el.classList.toggle('contested', fl.contested)
      fp.bar.style.width = `${Math.round(Math.abs(fl.progress) * 100)}%`
    }
  }

  // Draw crisp 3D-projected floating A..G flag markers over Istanbul
  const projV = new THREE.Vector3()
  function drawFlagOverlay() {
    const W = window.innerWidth, H = window.innerHeight
    ovCtx.clearRect(0, 0, W, H)
    if (!playing || hudHidden) return
    const dp = dragon.state.pos
    for (const fl of war.flags) {
      projV.set(fl.x, fl.pos.y + 62, fl.z)
      projV.project(camera)
      if (projV.z < -1 || projV.z > 1) continue
      const sx = (projV.x * 0.5 + 0.5) * W
      const sy = (-projV.y * 0.5 + 0.5) * H
      if (sx < -30 || sx > W + 30 || sy < -30 || sy > H + 30) continue
      const distKm = (dp.distanceTo(fl.pos) / 1000).toFixed(1)
      const col = fl.owner === 'blue' ? '#3ba0ff' : fl.owner === 'red' ? '#ff4757' : '#e8eef5'
      const bg = fl.owner === 'blue' ? 'rgba(18,54,116,.78)' : fl.owner === 'red' ? 'rgba(116,20,30,.78)' : 'rgba(20,26,38,.72)'

      ovCtx.save()
      ovCtx.translate(sx, sy)
      // Tactical diamond frame
      ovCtx.beginPath()
      ovCtx.moveTo(0, -15); ovCtx.lineTo(15, 0); ovCtx.lineTo(0, 15); ovCtx.lineTo(-15, 0); ovCtx.closePath()
      ovCtx.fillStyle = bg
      ovCtx.fill()
      ovCtx.lineWidth = fl.contested ? 2.5 : 1.8
      ovCtx.strokeStyle = fl.contested ? '#ffd452' : col
      ovCtx.stroke()

      ovCtx.fillStyle = '#fff9ec'
      ovCtx.font = '700 12px system-ui,sans-serif'
      ovCtx.textAlign = 'center'
      ovCtx.textBaseline = 'middle'
      ovCtx.fillText(fl.key, 0, 0.5)

      ovCtx.font = '600 10px system-ui,sans-serif'
      ovCtx.fillStyle = 'rgba(255,248,232,.85)'
      ovCtx.fillText(`${distKm} km`, 0, 24)
      ovCtx.restore()
    }
  }

  // --- 7. CINEMATIC CHASE CAMERA & MAIN LOOP ---
  const camPos = new THREE.Vector3(140, 165, 1720)
  const camLook = new THREE.Vector3(140, 150, 1620)
  const desiredPos = new THREE.Vector3(), desiredLook = new THREE.Vector3()
  const tmpBack = new THREE.Vector3(), tmpRight = new THREE.Vector3(), tmpUp = new THREE.Vector3()

  let lastTime = performance.now() * 0.001
  let uiAccum = 0
  let shadowTick = 0

  function snapCamera() {
    const st = dragon.state
    const dist = 34
    camPos.set(st.pos.x + Math.sin(st.yaw) * dist, Math.max(6, st.pos.y + 11), st.pos.z + Math.cos(st.yaw) * dist)
    camLook.set(st.pos.x - Math.sin(st.yaw) * 34, st.pos.y + 2, st.pos.z - Math.cos(st.yaw) * 34)
    camera.position.copy(camPos)
    camera.lookAt(camLook)
  }

  function frame() {
    requestAnimationFrame(frame)
    const now = performance.now() * 0.001
    const dt = paused ? 0 : clamp(now - lastTime, 0.001, 0.05)
    lastTime = now

    if (!paused) {
      U.uTime.value += dt

      const kTurn =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
      const kPitch =
        (keys.has('KeyW') || keys.has('ArrowUp') ? -1 : 0) +
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)

      let input
      if (!playing) {
        const autoTurn = Math.sin(U.uTime.value * 0.22) * 0.18
        const targetAlt = 152 + Math.sin(U.uTime.value * 0.35) * 16
        input = {
          turn: autoTurn,
          pitch: clamp((targetAlt - dragon.state.pos.y) * 0.012, -0.25, 0.25),
          flap: Math.sin(U.uTime.value * 0.6) > 0.72,
          dive: false,
          flare: false,
          fire: false,
        }
        if (dragon.state.pos.z < -1800) {
          dragon.state.pos.set(140, 155, 1680)
          dragon.state.yaw = 0.04
        }
      } else {
        const hasJoy = joyActive || Math.abs(joyTurn) > 0.001 || Math.abs(joyPitch) > 0.001
        const turn = kTurn !== 0 ? kTurn : hasJoy ? joyTurn : mouseActive ? clamp(mouseX * 1.15, -1, 1) : 0
        const pitch = kPitch !== 0 ? kPitch : hasJoy ? joyPitch : mouseActive ? clamp(-mouseY * 0.96, -1, 1) : 0
        input = {
          turn,
          pitch,
          flap: keys.has('Space') || touchFlap,
          dive: keys.has('ShiftLeft') || keys.has('ShiftRight') || touchDive,
          flare: keys.has('KeyB') || keys.has('KeyC'),
          fire: keys.has('KeyF') || mouseFire || touchFire,
        }
      }

      dragon.update(dt, input, {
        onWingbeat(strength, alt) {
          if (playing) {
            audio.playWingbeat(strength, alt)
            camPunch = Math.min(1.0, camPunch + 0.55 * strength)
          }
        },
        onUnderBridge(name) {
          if (playing) {
            audio.playStunt()
            showToast('KÖPRÜ ALTI GEÇİŞİ!', name, 3.0)
            camPunch = Math.min(1, camPunch + 0.5)
          }
        },
      })

      fx.update(dt, dragon)
      if (dragon.state.breath > 0.25) {
        war.applyDragonFire(dragon.getMuzzleWorld(), dragon.getForward(), dt, (killed, total) => {
          camPunch = Math.min(1, camPunch + 0.35)
          if (total % 3 === 1 || killed >= 2) {
            showToast(`🔥 ${total} BİRLİK KÜLE DÖNDÜ!`, 'Ejderha ateşi cepheyi yarıyor', 2.0)
          }
        })
      }

      war.update(dt, U.uTime.value, dragon.state)
      water.setFlapPulse(dragon.state.flapPulse)
      istanbul.update(dt, U.uTime.value, U.uNight.value)

      // Update weighted camera
      const st = dragon.state
      const fwd = dragon.getForward()
      tmpBack.copy(fwd).negate()
      tmpUp.set(0, 1, 0)
      tmpRight.crossVectors(fwd, tmpUp).normalize()
      camPunch = Math.max(0, camPunch - dt * 2.6)

      if (!playing) {
        const ang = 0.24 + Math.sin(U.uTime.value * 0.24) * 0.32
        desiredPos.copy(st.pos).addScaledVector(tmpBack, Math.cos(ang) * 32).addScaledVector(tmpRight, Math.sin(ang) * 26)
        desiredPos.y += 7.5
        desiredLook.copy(st.pos).addScaledVector(fwd, 32); desiredLook.y += 1.0
        camPos.lerp(desiredPos, Math.min(1, dt * 3.5))
        camLook.lerp(desiredLook, Math.min(1, dt * 4.5))
        camera.fov += (56 - camera.fov) * Math.min(1, dt * 4)
      } else {
        if (!orbiting) {
          orbitYaw *= Math.exp(-dt * 2.8)
          orbitPitch += (0.16 - orbitPitch) * Math.min(1, dt * 2.8)
        }
        const dist = camMode === 1 ? 22 : camMode === 2 ? 54 : 35
        const lift = camMode === 1 ? 5.8 : camMode === 2 ? 16.0 : 10.5
        const speedExtra = clamp((st.speed - 55) * 0.14, -2, 13)
        const totalDist = dist + speedExtra
        const baseYaw = st.yaw + orbitYaw
        const ox = Math.sin(baseYaw) * Math.cos(orbitPitch) * totalDist
        const oz = Math.cos(baseYaw) * Math.cos(orbitPitch) * totalDist
        const oy = Math.sin(orbitPitch) * totalDist + lift * 0.5
        const wingCamKick = -st.bodyHeave * 0.28 + Math.sin(U.uTime.value * 36) * camPunch * 0.22
        const diveShake = st.speed > 105 ? (Math.random() - 0.5) * 0.18 * ((st.speed - 105) / 55) : 0

        desiredPos.set(st.pos.x + ox + diveShake, Math.max(4.5, st.pos.y + oy + wingCamKick), st.pos.z + oz + diveShake)
        desiredLook.copy(st.pos).addScaledVector(fwd, 38); desiredLook.y += 2.0
        const lag = camMode === 1 ? 8.5 : 6.2
        camPos.lerp(desiredPos, Math.min(1, dt * lag))
        camLook.lerp(desiredLook, Math.min(1, dt * 9.5))

        const targetFov = (camMode === 2 ? 64 : 56) + clamp((st.speed - 50) * 0.22, -3, 21) + camPunch * 2.4
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4.5)
      }
      camera.position.copy(camPos)
      camera.lookAt(camLook)
      camera.updateProjectionMatrix()

      sky.update(dt, camera)
      if (shadowTick++ % 2 === 0) dragon.renderShadow()
      if (playing) audio.update(st.speed, st.altitude, st.breath, st.skimmingWater)

      uiAccum += dt
      if (toastTimer > 0) {
        toastTimer -= dt
        if (toastTimer <= 0) toastEl.classList.remove('show')
      }
      if (uiAccum > 0.1 && playing) {
        uiAccum = 0
        altEl.textContent = `${Math.round(st.altitude)} m`
        spdEl.textContent = `${Math.round(st.speed * 3.6)} km/s`
        stamBar.style.transform = `scaleX(${st.stamina.toFixed(3)})`
        districtEl.textContent = districtName(st.pos.x, st.pos.z)
        syncWarHud()
      }
    }

    composer.render()
    drawFlagOverlay()
  }

  syncWarHud()
  window.__BOGAZ__ = {
    dragon,
    sky,
    fx,
    war,
    istanbul,
    camera,
    composer,
    beginFlight,
    openHammerModal,
    closeHammerModal,
    setTouchUI,
    getTouchState: () => ({ touchUIEnabled, joyActive, joyTurn, joyPitch, touchFire, touchFlap, touchDive }),
    setPaused: (v) => { paused = !!v },
    setFreeCam: (px, py, pz, lx, ly, lz, fov = 52) => {
      paused = true
      camera.fov = fov
      camera.position.set(px, py, pz)
      camera.lookAt(lx, ly, lz)
      camera.updateProjectionMatrix()
      sky.update(0.016, camera)
      composer.render()
      drawFlagOverlay()
    },
    stepSim: (steps = 1, dt = 0.05) => {
      for (let i = 0; i < steps; i++) {
        U.uTime.value += dt
        war.update(dt, U.uTime.value, dragon.state)
        istanbul.update(dt, U.uTime.value, U.uNight.value)
      }
    },
    setPreset: (i, inst) => {
      const p = sky.setPreset(i, inst)
      if (inst) refreshEnvMap()
      return p
    },
    snapCamera,
    TIME_PRESETS,
  }
  frame()
}

startGame().catch((err) => {
  console.error(err)
  const el = document.getElementById('loadTxt')
  if (el) el.textContent = 'Yükleme hatası: ' + err.message
})
