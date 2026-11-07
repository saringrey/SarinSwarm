import type { PtyData, PtyExit } from '../../shared/bridge'

/**
 * One IPC subscription for all panes, dispatched by session id. Without it every
 * pane's listener ran for every chunk any agent printed, so cost grew with the
 * square of the swarm size.
 */
type Handlers = { data: Set<(data: string) => void>; exit: Set<(event: PtyExit) => void> }
const routes = new Map<string, Handlers>()
let attached = false

function attach(): void {
  if (attached || !window.swarm) return
  attached = true
  window.swarm.pty.onData((event: PtyData) => routes.get(event.id)?.data.forEach(handler => handler(event.data)))
  window.swarm.pty.onExit((event: PtyExit) => routes.get(event.id)?.exit.forEach(handler => handler(event)))
}

function route(id: string): Handlers {
  let handlers = routes.get(id)
  if (!handlers) { handlers = { data: new Set(), exit: new Set() }; routes.set(id, handlers) }
  return handlers
}

function release(id: string): void {
  const handlers = routes.get(id)
  if (handlers && !handlers.data.size && !handlers.exit.size) routes.delete(id)
}

export function onPtyData(id: string, handler: (data: string) => void): () => void {
  attach(); route(id).data.add(handler)
  return () => { routes.get(id)?.data.delete(handler); release(id) }
}

export function onPtyExit(id: string, handler: (event: PtyExit) => void): () => void {
  attach(); route(id).exit.add(handler)
  return () => { routes.get(id)?.exit.delete(handler); release(id) }
}
