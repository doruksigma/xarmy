// The immutable atlas and its route indexes are module-scoped. Build a second
// module graph so simultaneous requests can never swap geometry on each other.
// No transpiler or Ballfront node_modules required by the parent Next build.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs'
import { dirname, resolve, relative, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url)),
  seen = new Set()
function materialize(file) {
  if (seen.has(file)) return
  seen.add(file)
  const out = join(root, '.world-runtime', relative(root, file))
  mkdirSync(dirname(out), { recursive: true })
  if (file.endsWith('.json'))
    return copyFileSync(file.endsWith('/atlas.json') ? join(root, 'src/world-atlas.json') : file, out)
  const source = readFileSync(file, 'utf8')
  if (!existsSync(out) || readFileSync(out, 'utf8') !== source) writeFileSync(out, source)
  for (const [, path] of source.matchAll(/(?:from\s*|import\s*\(?)['"](\.[^'"]+)['"]/g)) {
    const dep = resolve(dirname(file), path)
    if (existsSync(dep + '.ts')) materialize(dep + '.ts')
    else if (dep.endsWith('.json')) materialize(dep)
  }
}
for (const entry of ['server/site.ts', 'server/rooms.ts', 'src/local-snapshot.ts'])
  materialize(join(root, entry))
