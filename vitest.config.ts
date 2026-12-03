import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text', 'html'],
      exclude: ['**/*.d.ts', 'src/main.tsx'],
      thresholds: {
        autoUpdate: (value: number) => Math.floor(value),
        lines: 83,
        branches: 83,
        functions: 77,
        statements: 82,
      },
    },
  },
})
