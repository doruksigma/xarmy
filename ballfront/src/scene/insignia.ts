type C = CanvasRenderingContext2D
// A consistent sight across the tactical and shoulder cameras. Keep the
// upper edge free of ornaments for strength and health information.
export function selectionSight(c: C, x: number, y: number, r: number) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  if (r > 12) {
    for (const angle of [0, Math.PI * 0.5, Math.PI]) {
      c.moveTo(x + Math.cos(angle - 0.22) * (r + 4), y + Math.sin(angle - 0.22) * (r + 4))
      c.arc(x, y, r + 4, angle - 0.22, angle + 0.22)
    }
  }
  c.lineWidth = 4
  c.strokeStyle = '#192237e6'
  c.stroke()
  c.lineWidth = 2
  c.strokeStyle = '#ffe06e'
  c.stroke()
}

// Connect a displaced visual stack to its actual city. This never creates
// a hit target or changes where the simulation starts a march.
export function garrisonPin(c: C, x: number, y: number, r: number, cityX: number, cityY: number) {
  const dx = x - cityX,
    dy = y - cityY
  const distance = Math.hypot(dx, dy)
  if (distance < r + 16) return
  const f = (r + 3) / distance
  // Avoid painting the line across the town roofs.
  const stop = Math.min(r * 0.85, distance - r - 10) / distance
  cityX += dx * stop
  cityY += dy * stop
  c.beginPath()
  c.moveTo(x - f * dx, y - f * dy)
  c.lineTo(cityX, cityY)
  c.lineWidth = 3
  c.strokeStyle = '#16283cce'
  c.stroke()
  c.lineWidth = 1.3
  c.strokeStyle = '#ffe6a1'
  c.stroke()
  c.beginPath()
  c.arc(cityX, cityY, 3, 0, Math.PI * 2)
  c.fillStyle = '#ffe6a1'
  c.fill()
  c.strokeStyle = '#16283c'
  c.stroke()
}
