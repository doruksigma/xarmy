import { execFileSync } from 'node:child_process'
const site = process.argv.includes('--site')
for (const world of process.argv.includes('--world-only') ? [true] : [false, true]) {
  const suffix = world ? '/world' : ''
  const args = [
    'build',
    '--base=' + (site ? '/ballfront' : '') + suffix + '/',
    '--outDir',
    (site ? '../public/ballfront' : 'dist') + suffix,
    '--emptyOutDir',
  ]
  if (site) args.push('--mode', 'site')
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', ...args], {
    stdio: 'inherit',
    env: { ...process.env, BF_WORLD: world ? '1' : '0' },
  })
}
