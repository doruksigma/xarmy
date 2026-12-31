// 100% procedural Web Audio soundscape: heavy leather wingbeats, dynamic flight wind,
// dragonfire jet, resonant dragon roar, Bosphorus surf, and Anatolian beacon chimes.
export function createAudio() {
  let ctx = null
  let master = null
  let windGain = null, windFilter = null
  let fireGain = null, fireFilter = null
  let noiseBuf = null
  let muted = false

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      return true
    }
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return false
    try {
      ctx = new AC()
      master = ctx.createGain()
      master.gain.value = muted ? 0 : 0.72
      master.connect(ctx.destination)

      // 3-second seamless pink/white noise buffer for wind, wings, fire & sea spray
      const len = ctx.sampleRate * 3
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate)
      const ch = noiseBuf.getChannelData(0)
      let b0 = 0, b1 = 0, b2 = 0
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1
        b0 = 0.997 * b0 + w * 0.029
        b1 = 0.985 * b1 + w * 0.032
        b2 = 0.950 * b2 + w * 0.048
        ch[i] = (b0 + b1 + b2 + w * 0.14) * 1.45
      }

      // Continuous aerodynamic wind rush
      const windSrc = ctx.createBufferSource()
      windSrc.buffer = noiseBuf
      windSrc.loop = true
      windFilter = ctx.createBiquadFilter()
      windFilter.type = 'bandpass'
      windFilter.frequency.value = 260
      windFilter.Q.value = 0.85
      windGain = ctx.createGain()
      windGain.gain.value = 0.0
      windSrc.connect(windFilter).connect(windGain).connect(master)
      windSrc.start()

      // Continuous crackling dragonfire jet (modulated smoothly by breath intensity)
      const fireSrc = ctx.createBufferSource()
      fireSrc.buffer = noiseBuf
      fireSrc.loop = true
      fireFilter = ctx.createBiquadFilter()
      fireFilter.type = 'lowpass'
      fireFilter.frequency.value = 950
      fireFilter.Q.value = 1.6
      fireGain = ctx.createGain()
      fireGain.gain.value = 0.0
      fireSrc.connect(fireFilter).connect(fireGain).connect(master)
      fireSrc.start()

      return true
    } catch {
      return false
    }
  }

  function update(speed, altitude, fireAmt, skimming) {
    if (!ctx || ctx.state !== 'running') return
    const now = ctx.currentTime
    const sNorm = Math.min(1, Math.max(0, (speed - 20) / 120))
    const altCalm = Math.min(1, Math.max(0, altitude / 900))
    const targetWindGain = (0.04 + sNorm * sNorm * 0.34) * (1 - altCalm * 0.25) + (skimming ? 0.12 : 0)
    const targetWindFreq = 160 + sNorm * 780 + (skimming ? 220 : 0)
    windGain.gain.setTargetAtTime(targetWindGain, now, 0.08)
    windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.08)

    fireGain.gain.setTargetAtTime(fireAmt * 0.42, now, 0.05)
    fireFilter.frequency.setTargetAtTime(520 + fireAmt * 980 + Math.sin(now * 28) * 140, now, 0.04)
  }

  // Visceral deep sub-bass thump + heavy leathery air-displacement WHOOSH on every downstroke!
  function playWingbeat(strength = 1, alt = 100) {
    if (!ensure() || ctx.state !== 'running') return
    const now = ctx.currentTime

    // 1. Sub-bass chest thump (air column displaced by 30m dragon wings)
    const osc = ctx.createOscillator()
    const oGain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(76 * (0.9 + 0.2 * strength), now)
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.36)
    oGain.gain.setValueAtTime(0.001, now)
    oGain.gain.linearRampToValueAtTime(0.42 * strength, now + 0.045)
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44)
    osc.connect(oGain).connect(master)
    osc.start(now)
    osc.stop(now + 0.46)

    // 2. Heavy leather fabric & air rush whoosh
    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    const flt = ctx.createBiquadFilter()
    flt.type = 'lowpass'
    flt.frequency.setValueAtTime(140, now)
    flt.frequency.exponentialRampToValueAtTime(480 + 200 * strength, now + 0.14)
    flt.frequency.exponentialRampToValueAtTime(110, now + 0.56)
    flt.Q.value = 1.4
    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(0.001, now)
    nGain.gain.linearRampToValueAtTime(0.38 * strength, now + 0.12)
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.60)
    src.connect(flt).connect(nGain).connect(master)
    src.start(now, Math.random() * 1.5, 0.65)

    // 3. Water splash spray if flapping low over the Bosphorus
    if (alt < 32) {
      const sp = ctx.createBufferSource()
      sp.buffer = noiseBuf
      const sf = ctx.createBiquadFilter()
      sf.type = 'highpass'
      sf.frequency.value = 1400
      const sg = ctx.createGain()
      const k = (1 - alt / 32) * 0.22 * strength
      sg.gain.setValueAtTime(0.001, now + 0.06)
      sg.gain.linearRampToValueAtTime(k, now + 0.18)
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.72)
      sp.connect(sf).connect(sg).connect(master)
      sp.start(now + 0.06, Math.random() * 1.5, 0.75)
    }
  }

  // Deep resonant dragon roar
  function playRoar() {
    if (!ensure() || ctx.state !== 'running') return
    const now = ctx.currentTime
    for (const [freq0, freq1, type, vol] of [
      [148, 56, 'sawtooth', 0.24],
      [92, 42, 'triangle', 0.30],
    ]) {
      const o = ctx.createOscillator()
      const f = ctx.createBiquadFilter()
      const g = ctx.createGain()
      o.type = type
      o.frequency.setValueAtTime(freq0, now)
      o.frequency.exponentialRampToValueAtTime(freq0 * 1.18, now + 0.18)
      o.frequency.exponentialRampToValueAtTime(freq1, now + 1.15)
      f.type = 'bandpass'
      f.frequency.setValueAtTime(420, now)
      f.frequency.exponentialRampToValueAtTime(190, now + 1.1)
      f.Q.value = 2.4
      g.gain.setValueAtTime(0.001, now)
      g.gain.linearRampToValueAtTime(vol, now + 0.12)
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.2)
      o.connect(f).connect(g).connect(master)
      o.start(now)
      o.stop(now + 1.25)
    }
  }

  // Anatolian Hicaz-inspired harmonic chime when lighting an Istanbul landmark beacon!
  function playChime(step = 1) {
    if (!ensure() || ctx.state !== 'running') return
    const now = ctx.currentTime
    // D Hicaz harmonic scale frequencies
    const scale = [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 554.37, 587.33]
    const root = scale[Math.min(step - 1, scale.length - 1)]
    const chord = [root, root * 1.25, root * 1.5, root * 2.0]
    chord.forEach((hz, idx) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = idx === 0 ? 'triangle' : 'sine'
      const t0 = now + idx * 0.065
      o.frequency.setValueAtTime(hz, t0)
      g.gain.setValueAtTime(0.001, t0)
      g.gain.linearRampToValueAtTime(0.14 / (1 + idx * 0.35), t0 + 0.04)
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 2.1)
      o.connect(g).connect(master)
      o.start(t0)
      o.stop(t0 + 2.2)
    })
  }

  function playStunt() {
    if (!ensure() || ctx.state !== 'running') return
    const now = ctx.currentTime
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'triangle'
    o.frequency.setValueAtTime(196, now)
    o.frequency.exponentialRampToValueAtTime(392, now + 0.35)
    g.gain.setValueAtTime(0.001, now)
    g.gain.linearRampToValueAtTime(0.16, now + 0.05)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.65)
    o.connect(g).connect(master)
    o.start(now)
    o.stop(now + 0.7)
  }

  let lastBoom = 0
  function playExplosion(pos) {
    if (!ctx || ctx.state !== 'running') return
    const now = ctx.currentTime
    if (now - lastBoom < 0.14) return
    lastBoom = now
    // Low concussion thump + filtered blast roar
    const o = ctx.createOscillator()
    const og = ctx.createGain()
    o.type = 'sine'
    o.frequency.setValueAtTime(64, now)
    o.frequency.exponentialRampToValueAtTime(22, now + 0.45)
    og.gain.setValueAtTime(0.001, now)
    og.gain.linearRampToValueAtTime(0.28, now + 0.025)
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.55)
    o.connect(og).connect(master)
    o.start(now)
    o.stop(now + 0.58)

    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.setValueAtTime(620, now)
    f.frequency.exponentialRampToValueAtTime(95, now + 0.72)
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(0.001, now)
    ng.gain.linearRampToValueAtTime(0.24, now + 0.03)
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.75)
    src.connect(f).connect(ng).connect(master)
    src.start(now, Math.random() * 1.5, 0.78)
    void pos
  }

  let lastCannon = 0
  function playCannon() {
    if (!ctx || ctx.state !== 'running') return
    const now = ctx.currentTime
    if (now - lastCannon < 0.22) return
    lastCannon = now
    const src = ctx.createBufferSource()
    src.buffer = noiseBuf
    const f = ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = 340
    f.Q.value = 1.1
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.001, now)
    g.gain.linearRampToValueAtTime(0.14, now + 0.015)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
    src.connect(f).connect(g).connect(master)
    src.start(now, Math.random() * 1.5, 0.28)
  }

  function toggleMute() {
    muted = !muted
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.04)
    return muted
  }

  return { ensure, update, playWingbeat, playRoar, playChime, playStunt, playExplosion, playCannon, toggleMute, isMuted: () => muted }
}
