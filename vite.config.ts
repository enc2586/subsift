import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte()],
  build: {
    rollupOptions: {
      input: { main: 'index.html', dev: 'dev.html' },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
