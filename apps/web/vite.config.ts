import { defineConfig } from 'vite'

export default defineConfig({
  root: 'apps/web',
  server: { proxy: { '/api': 'http://localhost:3001', '/mcp': 'http://localhost:3001' } },
  preview: { proxy: { '/api': 'http://localhost:3001', '/mcp': 'http://localhost:3001' } },
  build: { outDir: 'dist' },
})
