import * as THREE from 'three'
import { U } from './common.js'
import { buildDepthMap, districtName, LANDMARKS } from './geo.js'
import { createSkySystem, TIME_PRESETS } from './sky.js'
import { createWater } from './water.js'
import { createIstanbul } from './city.js'
import { createDragon } from './dragon.js'
import { createEffects } from './fx.js'
import { createAudio } from './audio.js'

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

export function startGame() {
  // --- 1. RENDERER (WebGL2, ACES Filmic cinematic tone mapping, crisp DPR) ---
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.06
  renderer.outputColorSpace = THREE.SRGBColorSpace
  document.body.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.8, 28000)

  // --- 2. BUILD WORLD SYSTEMS (zero external files!) ---
  buildDepthMap()
  const sky = createSkySystem(scene, renderer)
  const water = createWater(scene)
  const istanbul = createIstanbul(scene)
  const dragon = createDragon(scene, renderer)
  const fx = createEffects(scene)
  const audio = createAudio()

  // --- 3. HUD DOM REFERENCES ---
  const $ = (id) => document.getElementById(id)
  const introEl = $('intro')
  const hudEl = $('hud')
  const districtEl = $('district')
  const altEl = $('altVal')
  const spdEl = $('spdVal')
  const stamBar = $('stamBar')
  const beaconCountEl = $('beaconCount')
  const compassArrow = $('compassArrow')
  const compassTarget = $('compassTarget')
  const toastEl = $('toast')
  const toastTitle = $('toastTitle')
  const toastSub = $('toastSub')
  const timeBtn = $('timeBtn')
  const camBtn = $('camBtn')
  const muteBtn = $('muteBtn')

  let toastTimer = 0
  function showToast(title, sub = '', dur = 3.6) {
    toastTitle.textContent = title
    toastSub.textContent = sub
    toastEl.classList.add('show')
    toastTimer = dur
  }

  // --- 4. CONTROLS (Effortless Mouse Steering + Full WASD/Arrow Keys + Right-Drag Free Orbit) ---
  let playing = false
  let hudHidden = false
  let camMode = 0 // 0: Sinematik Takip, 1: Yakın Kanat, 2: Geniş Panorama
  const CAM_LABELS = ['Sinematik', 'Yakın Kanat', 'Panorama']

  const keys = new Set()
  let mouseX = 0, mouseY = 0, mouseActive = false
  let mouseFire = false
  let orbiting = false, orbitYaw = 0, orbitPitch = 0.16, lastPX = 0, lastPY = 0
  let camPunch = 0

  function beginFlight() {
    if (playing) return
    playing = true
    audio.ensure()
    introEl.classList.add('hidden')
    hudEl.classList.add('visible')
    dragon.triggerFlap()
    showToast('İSTANBUL BOĞAZI', '7 antik meşaleyi ateşle veya özgürce süzül', 4.2)
  }

  $('startBtn').addEventListener('click', beginFlight)
  timeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const p = sky.nextPreset()
    timeBtn.textContent = p.label
    showToast(p.label.toUpperCase(), 'Gökyüzü ve Boğaz ışığı değişiyor', 2.2)
  })
  camBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    camMode = (camMode + 1) % CAM_LABELS.length
    camBtn.textContent = 'Kamera: ' + CAM_LABELS[camMode]
  })
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    audio.ensure()
    const m = audio.toggleMute()
    muteBtn.textContent = m ? 'Ses: Kapalı' : 'Ses: Açık'
  })

  // Keyboard listener (both WASD and Arrow keys work cleanly, immune to browser extension hijacks!)
  window.addEventListener('keydown', (e) => {
    if (!playing && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault()
      beginFlight()
      return
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
    if (!keys.has(e.code)) {
      if (e.code === 'Space' && playing) dragon.triggerFlap()
      if (e.code === 'KeyE' && playing) {
        dragon.triggerRoar()
        fx.triggerRoarWave(dragon.getMuzzleWorld(), dragon.root.quaternion)
        audio.playRoar()
        camPunch = Math.min(1, camPunch + 0.65)
      }
      if (e.code === 'KeyT') {
        const p = sky.nextPreset()
        timeBtn.textContent = p.label
        showToast(p.label.toUpperCase(), 'Atmosfer güncellendi', 2.0)
      }
      if (e.code === 'KeyV') {
        camMode = (camMode + 1) % CAM_LABELS.length
        camBtn.textContent = 'Kamera: ' + CAM_LABELS[camMode]
      }
      if (e.code === 'KeyH') {
        hudHidden = !hudHidden
        hudEl.style.opacity = hudHidden ? '0' : ''
      }
      if (e.code === 'KeyM') {
        const m = audio.toggleMute()
        muteBtn.textContent = m ? 'Ses: Kapalı' : 'Ses: Açık'
      }
    }
    keys.add(e.code)
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  window.addEventListener('blur', () => {
    keys.clear()
    mouseFire = false
    orbiting = false
  })

  const dom = renderer.domElement
  dom.addEventListener('contextmenu', (e) => e.preventDefault())
  dom.addEventListener('pointerdown', (e) => {
    if (!playing) return
    audio.ensure()
    if (e.button === 2) {
      orbiting = true
      lastPX = e.clientX
      lastPY = e.clientY
    } else if (e.button === 0) {
      mouseFire = true
    }
  })
  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) orbiting = false
    if (e.button === 0) mouseFire = false
  })
  window.addEventListener('pointermove', (e) => {
    if (orbiting) {
      orbitYaw -= (e.clientX - lastPX) * 0.0065
      orbitPitch = clamp(orbitPitch + (e.clientY - lastPY) * 0.005, -0.45, 1.05)
      lastPX = e.clientX
      lastPY = e.clientY
      return
    }
    if (!playing) return
    const nx = (e.clientX / window.innerWidth) * 2 - 1
    const ny = (e.clientY / window.innerHeight) * 2 - 1
    // Gentle center deadzone so straight flight stays rock-solid
    mouseX = Math.abs(nx) < 0.06 ? 0 : (nx - Math.sign(nx) * 0.06) / 0.94
    mouseY = Math.abs(ny) < 0.06 ? 0 : (ny - Math.sign(ny) * 0.06) / 0.94
    mouseActive = true
  })

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })

  // --- 5. CINEMATIC WEIGHTED CAMERA STATE ---
  const camPos = new THREE.Vector3(160, 155, 2245)
  const camLook = new THREE.Vector3(160, 145, 2150)
  const desiredPos = new THREE.Vector3()
  const desiredLook = new THREE.Vector3()
  const tmpBack = new THREE.Vector3()
  const tmpRight = new THREE.Vector3()
  const tmpUp = new THREE.Vector3()

  let lastTime = performance.now() * 0.001
  let uiAccum = 0
  let shadowTick = 0

  function frame() {
    requestAnimationFrame(frame)
    const now = performance.now() * 0.001
    const dt = clamp(now - lastTime, 0.001, 0.05)
    lastTime = now
    U.uTime.value += dt

    // Build combined keyboard + smooth mouse flight input (or sweeping cinematic autopilot on intro screen)
    const kTurn =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
    const kPitch =
      (keys.has('KeyW') || keys.has('ArrowUp') ? -1 : 0) +
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0)

    let input
    if (!playing) {
      // Majestic golden-hour autopilot gliding down the Bosphorus toward 15 Temmuz Bridge!
      const autoTurn = Math.sin(U.uTime.value * 0.22) * 0.22
      const targetAlt = 148 + Math.sin(U.uTime.value * 0.35) * 18
      const autoPitch = clamp((targetAlt - dragon.state.pos.y) * 0.012, -0.25, 0.25)
      input = {
        turn: autoTurn,
        pitch: autoPitch,
        flap: Math.sin(U.uTime.value * 0.55) > 0.78,
        dive: false,
        flare: false,
        fire: false,
      }
      // Gently loop intro path if it flies far north
      if (dragon.state.pos.z < -2400) {
        dragon.state.pos.set(160, 148, 2250)
        dragon.state.yaw = 0.04
      }
    } else {
      // Keyboard overrides mouse on that axis immediately so both feel 100% crisp
      const turn = kTurn !== 0 ? kTurn : mouseActive ? clamp(mouseX * 1.15, -1, 1) : 0
      const pitch = kPitch !== 0 ? kPitch : mouseActive ? clamp(-mouseY * 0.92, -1, 1) : 0
      input = {
        turn,
        pitch,
        flap: keys.has('Space'),
        dive: keys.has('ShiftLeft') || keys.has('ShiftRight'),
        flare: keys.has('KeyB') || keys.has('KeyC'),
        fire: keys.has('KeyF') || mouseFire,
      }
    }

    // Step dragon physics & wing articulation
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
          showToast('KÖPRÜ ALTI GEÇİŞİ!', name, 3.2)
          camPunch = Math.min(1.0, camPunch + 0.5)
        }
      },
    })

    // Step VFX & Istanbul beacons
    const litCount = fx.update(dt, U.uTime.value, dragon, {
      onBeaconLit(lm, total, max) {
        audio.playChime(total)
        camPunch = 0.75
        if (total === max) {
          showToast('BOĞAZIN ALTIN EJDERHASI!', 'İstanbul’un 7 meşalesi yandı — Altın Alev açıldı!', 6.0)
        } else {
          showToast(`${lm.name.toUpperCase()} · MEŞALE YANDI (${total}/${max})`, lm.sub, 4.0)
        }
      },
    })

    // Update water flap ripple pulse & Istanbul bridges/ferries/lights
    water.setFlapPulse(dragon.state.flapPulse)
    istanbul.update(dt, U.uTime.value, U.uNight.value)

    // --- 6. CINEMATIC WEIGHTED CAMERA FOLLOW ---
    const st = dragon.state
    const fwd = dragon.getForward()
    tmpBack.copy(fwd).negate()
    tmpUp.set(0, 1, 0)
    tmpRight.crossVectors(fwd, tmpUp).normalize()

    camPunch = Math.max(0, camPunch - dt * 2.6)

    if (!playing) {
      // Sweeping hero showcase camera framing dragon + blazing sunset behind 15 Temmuz Bridge + golden Bosphorus!
      const ang = 0.24 + Math.sin(U.uTime.value * 0.25) * 0.34
      desiredPos
        .copy(st.pos)
        .addScaledVector(tmpBack, Math.cos(ang) * 32)
        .addScaledVector(tmpRight, Math.sin(ang) * 26)
      desiredPos.y += 7.2
      desiredLook.copy(st.pos).addScaledVector(fwd, 28)
      desiredLook.y += 1.5
      camPos.lerp(desiredPos, Math.min(1, dt * 3.5))
      camLook.lerp(desiredLook, Math.min(1, dt * 4.5))
      camera.fov += (56 - camera.fov) * Math.min(1, dt * 4)
    } else {
      // Smoothly return right-drag orbit back behind dragon when released
      if (!orbiting) {
        orbitYaw *= Math.exp(-dt * 2.8)
        orbitPitch += (0.16 - orbitPitch) * Math.min(1, dt * 2.8)
      }
      const dist = camMode === 1 ? 22 : camMode === 2 ? 52 : 34
      const lift = camMode === 1 ? 5.8 : camMode === 2 ? 15.5 : 10.2
      const speedExtra = clamp((st.speed - 55) * 0.14, -2, 12)

      // Rotate chase offset by free orbit angle
      const totalDist = dist + speedExtra
      const baseYaw = st.yaw + orbitYaw
      const ox = Math.sin(baseYaw) * Math.cos(orbitPitch) * totalDist
      const oz = Math.cos(baseYaw) * Math.cos(orbitPitch) * totalDist
      const oy = Math.sin(orbitPitch) * totalDist + lift * 0.5

      // Tactile wingbeat heave & subtle dive rumble transmitted to camera!
      const wingCamKick = -st.bodyHeave * 0.28 + Math.sin(U.uTime.value * 36) * camPunch * 0.22
      const diveShake = st.speed > 100 ? (Math.random() - 0.5) * 0.18 * ((st.speed - 100) / 50) : 0

      desiredPos.set(st.pos.x + ox + diveShake, Math.max(4.5, st.pos.y + oy + wingCamKick), st.pos.z + oz + diveShake)
      desiredLook.copy(st.pos).addScaledVector(fwd, 36)
      desiredLook.y += 2.2

      const lag = camMode === 1 ? 8.5 : 6.2
      camPos.lerp(desiredPos, Math.min(1, dt * lag))
      camLook.lerp(desiredLook, Math.min(1, dt * 9.5))

      // Dynamic FOV kick: widens dramatically during screaming high-speed dives!
      const targetFov = (camMode === 2 ? 64 : 56) + clamp((st.speed - 50) * 0.22, -3, 21) + camPunch * 2.4
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4.5)
    }
    camera.position.copy(camPos)
    camera.lookAt(camLook)
    camera.updateProjectionMatrix()

    // Update sky LUT, lighting, cloud shell & dragon shadow map
    sky.update(dt, camera)
    if (shadowTick++ % 2 === 0) dragon.renderShadow()
    if (playing) audio.update(st.speed, st.altitude, st.breath, st.skimmingWater)

    // Render full scene!
    renderer.render(scene, camera)

    // Update minimalist HUD (throttled ~12Hz for zero DOM jank)
    uiAccum += dt
    if (toastTimer > 0) {
      toastTimer -= dt
      if (toastTimer <= 0) toastEl.classList.remove('show')
    }
    if (uiAccum > 0.08 && playing) {
      uiAccum = 0
      altEl.textContent = `${Math.round(st.altitude)} m`
      spdEl.textContent = `${Math.round(st.speed * 3.6)} km/s`
      stamBar.style.transform = `scaleX(${st.stamina.toFixed(3)})`
      districtEl.textContent = districtName(st.pos.x, st.pos.z)
      beaconCountEl.textContent = `${litCount} / ${LANDMARKS.length}`

      const near = fx.getNearestUnlit(st.pos)
      if (near.landmark) {
        const dx = near.landmark.x - st.pos.x
        const dz = near.landmark.z - st.pos.z
        // Angle from dragon forward (-sin(yaw), -cos(yaw)) to target
        const worldAng = Math.atan2(dx, -dz)
        const relDeg = ((worldAng + st.yaw) * 180) / Math.PI
        compassArrow.style.transform = `rotate(${relDeg.toFixed(1)}deg)`
        compassTarget.textContent = `${near.landmark.name} · ${(near.dist / 1000).toFixed(1)} km`
      } else {
        compassArrow.style.transform = `rotate(0deg)`
        compassTarget.textContent = 'Tüm Meşaleler Yandı · Altın Alev'
      }
    }
  }

  function snapCamera() {
    const st = dragon.state
    const dist = 34
    camPos.set(st.pos.x + Math.sin(st.yaw) * dist, Math.max(6, st.pos.y + 11), st.pos.z + Math.cos(st.yaw) * dist)
    camLook.set(st.pos.x - Math.sin(st.yaw) * 32, st.pos.y + 2, st.pos.z - Math.cos(st.yaw) * 32)
  }

  // Expose lightweight debug handle for automated verification
  window.__BOGAZ__ = { dragon, sky, fx, beginFlight, setPreset: sky.setPreset, snapCamera, TIME_PRESETS }
  frame()
}

startGame()
