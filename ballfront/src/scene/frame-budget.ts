// The render loop always follows requestAnimationFrame. Estimate the refresh
// tier from several real fast frames, never from one spurious timestamp.
// Only scale the 3D buffer. UI, hit testing and arrows stay in CSS pixels.
export function frameBudget() {
  let target = 60
  let fast = 0,
    medium = 0,
    frames = 0,
    elapsed = 0,
    good = 0
  function reset() {
    fast = medium = frames = elapsed = 0
  }
  return (dt: number, scale: number) => {
    if (dt <= 0 || dt >= 1) {
      reset()
      good = 0
      return scale
    }
    frames++
    elapsed += dt
    if (dt < 0.0098) fast++
    if (dt < 0.013) medium++
    if (elapsed < 1.4 || frames < 5) return scale
    const previous = target
    if (fast >= 6) target = 120
    else if (medium >= 6) target = Math.max(90, target)
    const fraction = frames / (target * elapsed)
    reset()
    if (target !== previous) {
      good = 0
      return scale
    }
    // Wait three good windows before raising resolution. This avoids
    // repeated GPU allocations during brief zooms and scene transitions.
    good = fraction > 0.96 ? good + 1 : 0
    if (fraction < 0.86) return Math.max(0.75, scale - 0.125)
    if (good >= 3) {
      good = 0
      return Math.min(1, scale + 0.125)
    }
    return scale
  }
}
