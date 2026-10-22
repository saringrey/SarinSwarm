import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { rendererAlias } from './vite.alias'

export default defineConfig({
  root: 'src/renderer',
  resolve: { alias: rendererAlias },
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', port: 5179, strictPort: true }
})
