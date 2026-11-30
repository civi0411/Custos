import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: import.meta.dirname,
  test: {
    pool: 'threads',
    environment: 'node',
    include: ['core/**/*.test.ts', 'ui/**/*.test.tsx']
  }
})
