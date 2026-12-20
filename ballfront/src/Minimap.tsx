import { useEffect, useRef } from 'react'
import type { PointerEvent } from 'react'
import { regions, width, height, nation } from './atlas'
import { visualStacks } from './balls-view'
import type { Game, Point } from './contract'

type Props = { game: Game; country: string; onFocus: (p: Point) => void; center?: Point }
type AtlasCache = { surface: HTMLCanvasElement; colors: string[]; paths: Path2D[] }

// Retain the political map when only the camera moves. The authoritative
// per-player state supplies fog. Never infer missing units from ownership.
function createCache(): AtlasCache {
  const surface = document.createElement('canvas')
  surface.width = width * 3
  surface.height = height * 3
  const ctx = surface.getContext('2d')!
  ctx.fillStyle = '#153046'
  ctx.fillRect(0, 0, surface.width, surface.height)
  ctx.scale(3, 3)
  ctx.lineWidth = 0.35
  ctx.lineJoin = 'round'
  const paths = regions.map(({ polygon }) => {
    const path = new Path2D()
    for (const point of polygon) path.lineTo(point.x, point.y)
    path.closePath()
    return path
  })
  return { surface, paths, colors: [] }
}

export default function Minimap({ game, country, onFocus, center }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const cache = useRef<AtlasCache | null>(null)
  const origin = center ?? regions[nation[country].capital]
  useEffect(() => {
    const { surface, paths, colors } = (cache.current ??= createCache())
    const ctx = surface.getContext('2d')!
    for (const r of regions) {
      if (!r.home) break
      const p = game.provinces[r.id]
      const fill = p.owner === country ? '#ffdb70' : (nation[p.owner]?.color ?? '#657275')
      const color = p.visible === false ? fill + '66' : fill
      if (colors[r.id] === color) continue
      colors[r.id] = color
      if (p.visible === false) {
        ctx.fillStyle = ctx.strokeStyle = '#14293b'
        ctx.fill(paths[r.id])
        ctx.stroke(paths[r.id])
      }
      ctx.fillStyle = ctx.strokeStyle = color
      ctx.fill(paths[r.id])
      ctx.stroke(paths[r.id])
    }
  }, [game.provinces, country])

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !cache.current) return
    ctx.drawImage(cache.current.surface, 0, 0)
    ctx.save()
    ctx.scale(3, 3)
    for (const [unit] of visualStacks(game.units)) {
      if (unit.hp <= 0 || game.provinces[unit.region]?.visible === false) continue
      ctx.fillStyle = unit.owner === country ? '#fff9d4' : '#de5b4c'
      ctx.fillRect(unit.x - 0.4, unit.y - 0.4, 0.8, 0.8)
    }
    ctx.strokeStyle = '#102033'
    ctx.lineWidth = 1.75
    ctx.beginPath()
    ctx.arc(origin.x, origin.y, 4.4, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 1
    ctx.strokeStyle = 'white'
    ctx.stroke()
    ctx.restore()
  }, [game, country, origin.x, origin.y])

  function navigate(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const fraction = (n: number) => Math.min(1, Math.max(0, n))
    onFocus({
      x: width * fraction((e.clientX - rect.left) / rect.width),
      y: height * fraction((e.clientY - rect.top) / rect.height),
    })
  }
  return (
    <canvas
      ref={canvas}
      width={width * 3}
      height={height * 3}
      aria-label="Mini harita / Minimap"
      tabIndex={0}
      style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'crosshair' }}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        navigate(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) navigate(e)
      }}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        onFocus({
          x: Math.min(
            width,
            Math.max(0, origin.x + (e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0)),
          ),
          y: Math.min(
            height,
            Math.max(0, origin.y + (e.key === 'ArrowUp' ? -5 : e.key === 'ArrowDown' ? 5 : 0)),
          ),
        })
      }}
    />
  )
}
