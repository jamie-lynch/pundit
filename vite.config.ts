import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative URLs work both at jamie-lynch.github.io/pundit/ and at the root of the subdomain.
  base: './',
  plugins: [react()],
  build: { rolldownOptions: { input: ['index.html', 'guide/index.html'] } },
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts'] },
})
