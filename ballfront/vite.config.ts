import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { gzipSync } from 'node:zlib'

export default defineConfig({
  resolve: {
    alias:
      process.env.BF_WORLD === '1'
        ? [{ find: /^\.\/atlas\.json$/, replacement: resolve('src/world-atlas.json') }]
        : [],
  },
  plugins: [
    react(),
    {
      name: 'ballfront-static-gzip',
      apply: (_config, env) => env.command === 'build' && env.mode !== 'site',
      generateBundle(_, bundle) {
        for (const item of Object.values(bundle)) {
          if (item.type === 'chunk' && item.code.length > 4096) {
            this.emitFile({
              type: 'asset',
              fileName: item.fileName + '.gz',
              source: gzipSync(item.code, { level: 9 }),
            })
          }
        }
      },
    },
  ],
  build: {
    license: { fileName: 'third-party-licenses.md' },
    // Separate the stable map and renderer from more frequent gameplay changes.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith('/src/world-atlas.json')) return 'earth'
          if (id.endsWith('/src/atlas.json')) return 'europe'
          if (id.includes('/node_modules/three/')) return 'three'
          if (id.includes('/node_modules/')) return 'vendor'
        },
      },
    },
    chunkSizeWarningLimit: 2200,
  },
  server: { host: '0.0.0.0' },
})
