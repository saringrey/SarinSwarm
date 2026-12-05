import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentCli, ProviderRecord } from '../../shared/bridge'

/**
 * The renderer's view of provider discovery.
 *
 * Two rules shape this file. First, discovery is a MAIN-process job: reading
 * `~/.claude/.credentials.json` or probing 127.0.0.1 is not something a sandboxed
 * page may do, so everything here is an IPC call. Second, the renderer never
 * holds a key. It gets names, kinds, paths and four-character fingerprints, and
 * the only thing it can do with a provider is choose whether to connect it.
 *
 * The scan is not cached across scans — the point of the welcome screen is that
 * it tells the truth about the machine as it is now — but the in-flight promise
 * is shared, so the two places that ask for a scan on mount cause one.
 */

export type { AgentCli, ProviderRecord }

export interface Scan { providers: ProviderRecord[]; agents: AgentCli[]; scannedAt: number }
export type ScanState = { status: 'idle' | 'scanning' | 'ready' | 'error'; scan: Scan | null; error: string }

const empty: ScanState = { status: 'idle', scan: null, error: '' }
let inflight: Promise<Scan> | null = null

/** No bridge means the browser preview, which genuinely has nothing to scan. */
function unavailable(): Promise<Scan> {
  return Promise.resolve({ providers: [], agents: [], scannedAt: Date.now() })
}

export function scan(force = false): Promise<Scan> {
  if (!window.swarm) return unavailable()
  if (!inflight || force) inflight = window.swarm.providers.scan(force).finally(() => { inflight = null })
  return inflight
}

export function useProviderScan(): ScanState & { rescan: () => void; busy: boolean } {
  const [state, setState] = useState<ScanState>(empty)
  const alive = useRef(true)
  const [busy, setBusy] = useState(false)

  const run = useCallback((force = false) => {
    setState(current => ({ ...current, status: 'scanning' }))
    setBusy(true)
    void scan(force)
      .then(result => { if (alive.current) setState({ status: 'ready', scan: result, error: '' }) })
      .catch(error => { if (alive.current) setState({ status: 'error', scan: null, error: String(error) }) })
      .finally(() => { if (alive.current) setBusy(false) })
  }, [])

  useEffect(() => { const changed = () => run(); alive.current = true; run(); window.addEventListener('swarm:providers-changed',changed); return () => { alive.current = false; window.removeEventListener('swarm:providers-changed',changed) } }, [run])
  // An explicit re-scan always reads the machine again rather than the cache.
  return { ...state, rescan: () => run(true), busy }
}

/* --- which providers the swarm is connected to ---------------------------- */

const KEY = 'connectedProviders'

function readConnected(): string[] {
  try {
    const raw = localStorage.getItem(`swarm.v1.${KEY}`)
    const parsed = raw ? JSON.parse(raw) as unknown : null
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch { return [] }
}

/**
 * A `null` set means "everything discovered is connected", which is the state a
 * first run wants: the point of the welcome screen is that you do not have to
 * make a decision to get a working swarm. Touching any provider writes an
 * explicit list instead, from which point the choice is yours.
 */
export function connectedProviders(): string[] | null {
  try { return localStorage.getItem(`swarm.v1.${KEY}`) === null ? null : readConnected() } catch { return null }
}

export function setConnectedProviders(ids: string[]): void {
  try { localStorage.setItem(`swarm.v1.${KEY}`, JSON.stringify(ids)) } catch { /* private mode: session only */ }
  window.dispatchEvent(new Event('swarm:providers-changed'))
}

export function isConnected(id: string, connected: string[] | null): boolean {
  return connected === null ? true : connected.includes(id)
}

/* --- picking runtimes from what is actually installed ---------------------- */

import type { AgentPreset } from './sessions'

/**
 * Maps a CLI command name onto a runtime the cockpit can launch. Anything not
 * in that map is reported in the welcome screen but not offered as a preset,
 * because the cockpit can only start a runtime it knows the command for.
 */
const COMMAND_PRESET: Record<string, AgentPreset> = {
  claude: 'claude',
  codex: 'codex',
  opencode: 'opencode',
  gemini: 'gemini',
  agy: 'agy',
  aider: 'aider',
  qwen: 'qwen',
  crush: 'crush',
  goose: 'goose',
  'cursor-agent': 'cursor-agent'
}

/**
 * The runtimes to hand a new swarm, in order. Agents that are actually installed
 * define the rotation when present, so a grid never picks a missing command.
 * With no supported CLI, local shells keep the grid usable.
 */
export function runtimesFor(agents: AgentCli[], fallback: AgentPreset[]): AgentPreset[] {
  const installed = agents
    .map(cli => COMMAND_PRESET[cli.command])
    .filter((preset): preset is AgentPreset => Boolean(preset))
  return installed.length ? [...new Set(installed)] : [fallback.find(preset => preset === 'zsh') ?? 'zsh']
}

/* --- signing in through a CLI's own browser login ------------------------- */

/**
 * Accounts a user can connect by signing in rather than pasting a key. The app
 * never sees the login: it opens a terminal pane running the CLI's own sign-in,
 * which opens the browser and stores credentials where that CLI expects them.
 * The next scan then finds them. Only commands confirmed in each CLI's docs;
 * Gemini CLI has no sign-out command, so it offers none.
 */
export const SIGN_INS: { cli: string; provider: string; account: string; run: string; signOut?: string; note?: string }[] = [
  { cli: 'claude', provider: 'anthropic', account: 'Claude', run: 'claude auth login', signOut: 'claude auth logout' },
  { cli: 'codex', provider: 'codex', account: 'ChatGPT', run: 'codex login', signOut: 'codex logout' },
  { cli: 'gemini', provider: 'google', account: 'Google', run: 'gemini', note: 'Choose “Login with Google” when Gemini CLI asks.' },
  { cli: 'opencode', provider: 'opencode', account: 'OpenCode', run: 'opencode auth login', signOut: 'opencode auth logout' },
  { cli: 'cursor-agent', provider: 'cursor', account: 'Cursor', run: 'cursor-agent login', signOut: 'cursor-agent logout' }
]

function runInPane(command: string, title: string): void {
  window.dispatchEvent(new CustomEvent('swarm:sign-in', { detail: { command, title } }))
}
export function signIn(entry: (typeof SIGN_INS)[number]): void { runInPane(entry.run, `Sign in · ${entry.account}`) }
export function signOut(entry: (typeof SIGN_INS)[number]): void { if (entry.signOut) runInPane(entry.signOut, `Sign out · ${entry.account}`) }
