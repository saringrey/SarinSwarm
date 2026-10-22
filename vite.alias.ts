import { fileURLToPath } from 'node:url'

/** `@/…` resolves to the renderer root so shadcn-style component imports work. */
export const rendererAlias = {
  '@': fileURLToPath(new URL('./src/renderer', import.meta.url))
}
