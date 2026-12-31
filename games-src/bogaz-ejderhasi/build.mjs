import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const dir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(dir, '../..')
const require = createRequire(path.join(repoRoot, 'ballfront/package.json'))
const esbuild = require('esbuild')

const res = await esbuild.build({
  entryPoints: [path.join(dir, 'src/main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  write: false,
  nodePaths: [path.join(repoRoot, 'node_modules'), path.join(repoRoot, 'ballfront/node_modules')],
})

const js = res.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>')
const tpl = fs.readFileSync(path.join(dir, 'template.html'), 'utf8')
const html = tpl.replace('/*__BUNDLE__*/', () => js)

const outPath = path.join(repoRoot, 'public/bogaz-ejderhasi.html')
fs.writeFileSync(outPath, html, 'utf8')
console.log(`Built ${outPath} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB, single self-contained HTML)`)
