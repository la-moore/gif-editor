import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import scarlab from '@scarlab-icons/unplugin/vite'

export default defineConfig({
  // Иконки из index.html плагин вставляет готовым <svg> при сборке,
  // поэтому в JS-бандл нужны только те, что рисуются из src/.
  plugins: [tailwindcss(), scarlab({ content: ['src/**/*.js'] })],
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
