# Routes
There is one renderer URL `/`; no router. `src/renderer/main.tsx` mounts `App.tsx`. App conditionally opens `SplashScreen.tsx` and `Settings.tsx`. Workspace uses DockLayout with terminal, visualizer, media and broadcast panels.

### `src/renderer/main.tsx`

```tsx
import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import 'dockview-react/dist/styles/dockview.css'
import './styles.css'
import App from './App'

createRoot(document.getElementById('root')!).render(<App />)

```

### `vite.web.config.ts`

```ts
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

```
