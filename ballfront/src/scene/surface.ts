import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  type Camera,
  DataTexture,
  Fog,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  OrthographicCamera,
  PerspectiveCamera,
  TextureLoader,
  Vector2,
  type Texture,
} from 'three'
import { width, height } from '../atlas'
import { viewDepth } from './walk'

// Screen-space scale at the avatar keeps LOD thresholds consistent across
// both cameras, including narrow mobile screens and very wide fields of view.
export function pixelsPerUnit(camera: Camera, viewportHeight: number) {
  return camera instanceof PerspectiveCamera
    ? (viewportHeight * camera.projectionMatrix.elements[5]) / (2 * viewDepth(camera))
    : camera instanceof OrthographicCamera
      ? camera.zoom
      : 1
}

const landUrl = new URL('./relief.jpg', import.meta.url).href
const coastUrl = new URL('./shelf.png', import.meta.url).href

// Small seamless noise atlas shared by ocean and terrain. Generate once on
// mount, not in fragment loops. Mips remove grain and glitter on zoom out.
function makePaper() {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  const field = new Float32Array(size * size)
  let state = 1936
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const ease = (v: number) => v * v * (3 - 2 * v)
  for (let n = 4, amp = 0.46; n <= size; n *= 2, amp *= 0.58) {
    const grid = Float32Array.from({ length: n * n }, () => random() - 0.5)
    for (let y = 0; y < size; y++) {
      const v = (y * n) / size,
        row = Math.floor(v)
      const fy = ease(v - row),
        a = row * n,
        b = ((row + 1) % n) * n
      for (let x = 0; x < size; x++) {
        const u = (x * n) / size,
          left = Math.floor(u),
          right = (left + 1) % n
        const fx = ease(u - left)
        const top = grid[a + left] * (1 - fx) + grid[a + right] * fx
        const bottom = grid[b + left] * (1 - fx) + grid[b + right] * fx
        field[y * size + x] += amp * (top + (bottom - top) * fy)
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    const slope = field[i] - field[(i + size) % field.length]
    pixels[4 * i] = 255 * (0.5 + field[i] * 0.9)
    pixels[4 * i + 1] = random() * 255
    pixels[4 * i + 2] = Math.min(255, Math.max(0, 128 + 3000 * slope))
    // Pack a seamless patchwork of narrow fields in the spare alpha channel.
    // Its mip chain also filters the hedgerows when the camera pulls back.
    const x = i % size
    const y = i >> 8
    const row = y >> 5
    const strip = (x + 11 * row) & 255
    const patch = field[row * 4608 + (strip >> 4) * 15]
    const ridge = (y & 31) === 0 || (strip & 15) === 0
    pixels[4 * i + 3] = Math.max(0, Math.min(255, 130 + patch * 280 + (ridge ? -44 : 3)))
  }
  const tex = new DataTexture(pixels, size, size)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}

export type Surface = ReturnType<typeof useSurface>
export function useSurface(quality: number, menu: boolean) {
  // Wait for neither texture to start the game. Neutral multipliers let
  // the board keep working if a request is interrupted or a map is absent.
  const detailed = quality > 0
  const uniforms = useMemo(
    () => ({
      paper: { value: makePaper() },
      span: { value: new Vector2(width, height) },
      fogRange: { value: new Vector2(7, 35) },
      pixel: { value: 0.1 },
      strokeFloor: { value: 0 },
      reliefMap: { value: null as Texture | null },
      coastMap: { value: null as Texture | null },
      reliefReady: { value: 0 },
      coastReady: { value: 0 },
      drift: { value: 0 },
      detailLevel: { value: 0 },
      page: { value: 0 },
    }),
    [],
  )
  useEffect(() => {
    let active = true
    const loader = new TextureLoader()
    const coast = loader.load(coastUrl, (t) => {
      if (!active) return
      uniforms.coastMap.value = t
      uniforms.coastReady.value = 1
    })
    // At the lowest setting save the extra 15 MB of GPU memory.
    const relief = detailed
      ? loader.load(landUrl, (t) => {
          if (!active) return
          uniforms.reliefMap.value = t
          uniforms.reliefReady.value = 1
        })
      : undefined
    return () => {
      active = false
      uniforms.coastMap.value = uniforms.reliefMap.value = null
      uniforms.coastReady.value = uniforms.reliefReady.value = 0
      coast.dispose()
      relief?.dispose()
    }
  }, [uniforms, detailed])
  useEffect(() => () => uniforms.paper.value.dispose(), [uniforms])
  const still = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useFrame(({ clock, camera, scene, size, gl }) => {
    const zoom = Math.max(0.1, pixelsPerUnit(camera, size.height))
    const { fog } = scene
    if (fog instanceof Fog) uniforms.fogRange.value.set(fog.near, fog.far)
    else uniforms.fogRange.value.set(7, 35)
    // No MSAA in the two mobile tiers. A thin edge should fade in
    // opacity before it can drop below one pixel on the actual buffer.
    uniforms.strokeFloor.value =
      quality < 2
        ? 1.65 / Math.max(1, size.height * gl.getPixelRatio() * camera.projectionMatrix.elements[5] * 0.5)
        : 0
    uniforms.pixel.value =
      camera instanceof PerspectiveCamera ? Math.min(0.65, Math.max(0.023, 0.77 / zoom)) : 0.77 / zoom + 0.023
    uniforms.drift.value = still.matches ? 0 : clock.elapsedTime
    uniforms.detailLevel.value = quality === 0 ? 0 : Math.min(1, Math.max(0, (zoom - 9) / 16))
    uniforms.page.value = +menu
  })
  return uniforms
}

export const terrainVertex = `
  varying vec2 vPoint;
  varying vec3 vTint;
  varying vec2 vClip;
  void main() {
    vPoint = position.xz;
    vTint = color;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    vClip = gl_Position.xy * projectionMatrix[3][3];
  }
`

export const surfaceCommon = `
  uniform float drift, detailLevel, coastReady, page;
  uniform sampler2D paper, coastMap;
  uniform vec2 span, fogRange;
  vec2 atlasUV(vec2 p) {
    return vec2(p.x / span.x, 1. - p.y / span.y);
  }
  float coastDistance(vec2 p) {
    return mix(1., texture2D(coastMap, atlasUV(p)).r, coastReady);
  }
  vec3 daylight(vec3 col, vec2 p, vec2 clip) {
    vec2 wind = vec2(drift * .0016, drift * .0007);
    float clouds = texture2D(paper, p / 47. - wind).r;
    float sun = smoothstep(.28, .67, clouds + .09 * clip.y);
    vec3 shade = vec3(.69,.795,.96);
    vec3 light = vec3(1.23,1.13,1.015);
    col *= mix(shade, light, sun);
    // Small shafts of warm, raking light and a cool horizon on the title.
    float haze = page * smoothstep(.12,1.,clip.y);
    col = mix(col,vec3(.78,.846,.9),haze * .24);
    // Orthographic clip w is 1. In perspective, soften the map into the horizon.
    return mix(col, vec3(.584,.761,.847), smoothstep(fogRange.x,fogRange.y,1. / gl_FragCoord.w));
  }
`

export const terrainFragment =
  surfaceCommon +
  `
  varying vec2 vPoint, vClip;
  varying vec3 vTint;
  uniform sampler2D reliefMap;
  uniform float reliefReady;
  void main() {
    float hill = texture2D(reliefMap, atlasUV(vPoint)).r - .808;
    float shore = 1. - smoothstep(.0, .074, coastDistance(vPoint));
    vec2 fieldUV = mat2(.91,.41,-.41,.91)*vPoint;
    vec4 fibre = texture2D(paper, fieldUV / 6.) - .5;
    vec3 grain = fibre.rgb;
    // Ease the atlas relief into finer grain at eye level.
    float nearGround = (1. - smoothstep(7., 16., 1. / gl_FragCoord.w)) * float(!isOrthographic);
    float hills = clamp(hill * 1.67, -.39, .35) * reliefReady * (1. - .58 * nearGround);
    if (detailLevel > 0. && nearGround > 0.) {
      grain += nearGround * (texture2D(paper, vPoint * .81).rgb - .5);
    }
    float fields = fibre.a * smoothstep(-.19, .13, grain.r) * detailLevel;
    float flecks = dot(grain,vec3(.24,.081,.07)) * (.42 + .58 * detailLevel) + fields*.35;
    vec3 col = vTint * (1. + hills + flecks);
    if (nearGround > 0.) {
      // At ground level there are ribbons of grass and stubble beneath
      // each country's ink. Keep the same political colours at a distance.
      float pasture = smoothstep(.27,.72, texture2D(paper, fieldUV/8.).r + grain.r*.24);
      vec3 earth = mix(vec3(.068,.202,.085), vec3(.60,.495,.14), pasture);
      float tone = dot(vTint,vec3(.3,.55,.15));
      earth *= (1.+grain.r*.68+grain.g*.32) * (.55+tone);
      col = mix(col,earth,nearGround*.53);
      if(detailLevel>0.) {
        vec4 furrow = texture2D(paper, fieldUV*vec2(.67, .19));
        float row = .5 - furrow.g + .72 * (furrow.a - .5);
        col *= 1. + row * nearGround * .24;
      }
    }
    col = mix(col, vec3(.81,.66,.36), .24 * shore);
    col += fields * vec3(.034,.046,-.012);
    col += max(0.,hills) * vec3(.125,.109,.072);
    col = daylight(col, vPoint, vClip);
    gl_FragColor = vec4(col, 1.);
    #include <colorspace_fragment>
  }
`
