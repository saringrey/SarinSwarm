import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { rendererAlias } from './vite.alias'

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], build: { rollupOptions: { input: 'src/main/index.ts' } } },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } }
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: rendererAlias },
    plugins: [react(), tailwindcss()],
    server: { host: '127.0.0.1', port: 5178, strictPort: true },
    build: { rollupOptions: { input: 'src/renderer/index.html' } }
  }
})
