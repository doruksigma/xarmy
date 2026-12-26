import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

// A fully offline WebGL smoke test. Only these local modules and the GLB
// are allowed through Playwright's in-process routes. No HTTP server.
export async function preview(path, expectedTriangles) {
  const chrome = [
    process.env.CHROME, '/usr/bin/chromium', '/usr/bin/google-chrome',
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).flatMap(root => ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']
        .map(bin => join(root, bin))),
  ].find(bin => bin && existsSync(bin))
  const modules = {
    '/three.module.js': import.meta.resolve('three'),
    '/three.core.js': new URL('three.core.js', import.meta.resolve('three')),
    '/loaders/GLTFLoader.js': import.meta.resolve('three/addons/loaders/GLTFLoader.js'),
    '/utils/BufferGeometryUtils.js': import.meta.resolve('three/addons/utils/BufferGeometryUtils.js'),
    '/environments/RoomEnvironment.js': import.meta.resolve('three/addons/environments/RoomEnvironment.js'),
  }
  const browser = await chromium.launch({ executablePath: chrome, args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 1120 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.route('**/*', route => {
      const { pathname } = new URL(route.request().url())
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
        <style>
          body { margin:0; background:radial-gradient(ellipse at 50% 84%,#97b1c1,#587187 47%,#243449 94%); }
          canvas { display:block; position:relative }
          body:before { content:""; position:absolute; width:65%;height:10%;left:18%;top:83%;
            background:radial-gradient(ellipse closest-side,#111d2bcc,transparent);filter:blur(10px) }
        </style><script type="importmap">{"imports":{"three":"/three.module.js"}}</script>` })
      if (pathname === '/model.glb') return route.fulfill({ path, contentType: 'model/gltf-binary' })
      if (Object.hasOwn(modules, pathname))
        return route.fulfill({ path: fileURLToPath(modules[pathname]), contentType: 'text/javascript' })
      return route.abort()
    })
    await page.goto('http://ballfront.invalid/')
    const info = await page.evaluate(async () => {
      const T = await import('three')
      const { GLTFLoader } = await import('/loaders/GLTFLoader.js')
      const { RoomEnvironment } = await import('/environments/RoomEnvironment.js')
      const renderer = new T.WebGLRenderer({ antialias:true, alpha:true, preserveDrawingBuffer:true })
      renderer.setSize(innerWidth, innerHeight)
      document.body.appendChild(renderer.domElement)
      const gl = renderer.getContext()
      const scene = new T.Scene()
      const { scene: model } = await new GLTFLoader().loadAsync('/model.glb')
      scene.add(model)
      const bounds = new T.Box3().setFromObject(model, true)
      const pivot = bounds.getCenter(new T.Vector3())
      const s = bounds.getSize(new T.Vector3())
      const distance = Math.max(s.x, s.y, s.z)
      const camera = new T.PerspectiveCamera(31, innerWidth/innerHeight, .01*distance, 25*distance)
      camera.position.copy(pivot).addScaledVector(new T.Vector3(.45, .24, 1).normalize(), 2.34 * distance)
      camera.lookAt(pivot)
      const room = new RoomEnvironment()
      const pmrem = new T.PMREMGenerator(renderer)
      const env = pmrem.fromScene(room, .055)
      scene.environment = env.texture
      scene.environmentIntensity = .65
      function light(color, power, x, y, z) {
        const key = new T.DirectionalLight(color, power)
        key.position.set(x,y,z)
        scene.add(key)
      }
      light(0xfff4db, 2.05, -4, 6, 3)
      light(0xafdcff, 2.45, 3, 3, -5)
      light(0xffddb2, .55, 4, .4, 3)
      renderer.render(scene, camera)
      const sample = new Uint8Array(4)
      gl.readPixels(innerWidth/2, innerHeight/2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, sample)
      return { webgl2: gl instanceof WebGL2RenderingContext, error: gl.getError(),
        triangles: renderer.info.render.triangles, calls: renderer.info.render.calls, alpha: sample[3] }
    })
    assert.deepEqual(errors, [])
    assert.equal(info.error, 0)
    assert.equal(info.webgl2, true)
    assert.equal(info.triangles, expectedTriangles)
    assert.ok(info.alpha > 0, 'Empty center pixel')
    console.log('Chromium', browser.version(), JSON.stringify(info))
    await page.screenshot({ path: path.replace(/\.glb$/i, '.png') })
  } finally {
    await browser.close()
  }
}
