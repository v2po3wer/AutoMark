import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// Ship only local CPU inference. No runtime model or library downloads.
mkdirSync(resolve('public', 'runtime'), { recursive: true })
for (const ext of ['wasm', 'mjs']) {
  const name = 'ort-wasm-simd-threaded.' + ext
  cpSync(resolve('node_modules/onnxruntime-web/dist', name), resolve('public/runtime', name))
}
const directories = ['standard_fonts', 'cmaps', 'wasm']
for (const name of directories) {
  const target = resolve('public', 'pdfjs', name)
  if (!existsSync(target)) {
    mkdirSync(target, { recursive: true })
    cpSync(resolve('node_modules/pdfjs-dist', name), target, { recursive: true })
  }
}
export default defineConfig({
  base: './',
  cacheDir: '.tmp/vite',
  server: { host: '127.0.0.1', watch: { ignored: ['**/.tmp/**', '**/release/**', '**/Downloads/**'] } },
  plugins: [react()],
  build: { target: 'chrome138', chunkSizeWarningLimit: 1700 },
  worker: { format: 'es' },
})
