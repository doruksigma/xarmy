import { useEffect, useMemo, useRef } from 'react'
import type { PointerEvent } from 'react'
import { regions, width, height, nation } from './atlas'
import { visualStacks } from './balls-view'
import type { Game, Point } from './contract'

type Props = { game: Game; country: string; onFocus: (p: Point) => void; center?: Point }
const districts = regions.filter((r) => r.home)
type AtlasCache = {
  surface: HTMLCanvasElement
  colors: string[]
  hidden: Uint8Array
  paths: Path2D[]
}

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
  const paths = districts.map(({ polygon }) => {
    const path = new Path2D()
    for (const point of polygon) path.lineTo(point.x, point.y)
    path.closePath()
    return path
  })
  return { surface, paths, colors: [], hidden: new Uint8Array(districts.length) }
}

export default function Minimap({ game, country, onFocus, center }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const cache = useRef<AtlasCache | null>(null)
  const origin = center ?? regions[nation[country].capital]
  useEffect(() => {
    const { surface, paths, colors, hidden } = (cache.current ??= createCache())
    const ctx = surface.getContext('2d')!
    // District IDs are not contiguous: sea lanes may precede new land.
    for (let i = 0; i < districts.length; i++) {
      const p = game.provinces[districts[i].id]
      const fill = p.owner === country ? '#ffdb70' : (nation[p.owner]?.color ?? '#657275')
      const fog = +(p.visible === false)
      if (colors[i] === fill && hidden[i] === fog) continue
      colors[i] = fill
      hidden[i] = fog
      if (fog) {
        ctx.fillStyle = ctx.strokeStyle = '#14293b'
        ctx.fill(paths[i])
        ctx.stroke(paths[i])
      }
      ctx.fillStyle = ctx.strokeStyle = fog ? fill + '66' : fill
      ctx.fill(paths[i])
      ctx.stroke(paths[i])
    }
  }, [game.provinces, country])

  const markers = useMemo(() => visualStacks(game.units), [game.units])
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !cache.current) return
    ctx.drawImage(cache.current.surface, 0, 0)
    ctx.save()
    ctx.scale(3, 3)
    for (const [unit] of markers) {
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
  }, [game.provinces, country, markers, origin.x, origin.y])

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
