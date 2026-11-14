import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import scarlabSprite from './vite-plugin-scarlab.js'

export default defineConfig({
  plugins: [tailwindcss(), scarlabSprite()],
  // @la-moore/gif создаёт воркер через new URL('./gif.worker.js', import.meta.url).
  // При пре-бандлинге путь ломается, поэтому сам пакет исключаем,
  // а его CommonJS-зависимости пре-бандлим.
  optimizeDeps: {
    exclude: ['@la-moore/gif'],
    include: ['@la-moore/gif > omggif', '@la-moore/gif > image-q'],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
})
