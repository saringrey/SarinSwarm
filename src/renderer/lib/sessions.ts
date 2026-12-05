import { useSyncExternalStore } from 'react'
import type { SwarmRun } from '../../shared/bridge'
const STORAGE_KEY = 'swarm.v1.sessions'
// PTYs are tied to this renderer process; their IDs cannot be resumed after restart.
// Remove the old persisted list so stale runs do not return as duplicate agents.
try { globalThis.localStorage?.removeItem(STORAGE_KEY) } catch { /* storage may be unavailable */ }
export type AgentPreset = 'claude' | 'aider' | 'codex' | 'opencode' | 'gemini' | 'agy' | 'qwen' | 'crush' | 'goose' | 'cursor-agent' | 'hermes' | 'freebuff' | 'cline' | 'zsh' | 'custom'
export type SessionState = 'ready' | 'starting' | 'active' | 'idle' | 'exited' | 'error'
export interface AgentSession { id: string; panel: string; name: string; number: number; preset: AgentPreset; state: SessionState; exitCode?: number; task?: string; model?: string; lastPrompt?: string; lastSentAt?: number; pid?: number; startedAt?: number; endedAt?: number; lastActivityAt?: number; lastOutputAt?: number; outputChars?: number }
let snapshot: AgentSession[] = []
let focused: string | undefined
const listeners = new Set<() => void>()
function notify(): void { listeners.forEach(listener => listener()) }
/** Panels register in mount order, which the dock does not guarantee. Sort by agent number so the rail reads 1, 2, 3, 4. */
function order(list: AgentSession[]): AgentSession[] {
  return [...list].sort((a, b) => Number(a.number) - Number(b.number))
}
export const sessions = {
  register(session: AgentSession): void { snapshot = order([...snapshot.filter(item => item.id !== session.id), session]); notify() },
  /** Applies a patch; a patch that changes nothing leaves the snapshot alone and wakes no listeners. */
  update(id: string, patch: Partial<AgentSession>): void {
    const current = snapshot.find(item => item.id === id)
    if (!current || (Object.keys(patch) as (keyof AgentSession)[]).every(key => Object.is(current[key], patch[key]))) return
    snapshot = snapshot.map(item => item === current ? { ...item, ...patch } : item); notify()
  },
  remove(id: string): void { snapshot = snapshot.filter(item => item.id !== id); if (focused === id) focused = undefined; notify() },
  focus(id: string): void { if (focused !== id) { focused = id; notify() } },
  focused(): string | undefined { return focused },
  clear(): void { snapshot = []; focused = undefined; try { globalThis.localStorage?.removeItem(STORAGE_KEY) } catch { /* storage may be unavailable */ }; notify() }
}
export function useSessions(): AgentSession[] {
  return useSyncExternalStore(callback => { listeners.add(callback); return () => { listeners.delete(callback) } }, () => snapshot)
}
export function useFocusedSession(): AgentSession | undefined {
  return useSyncExternalStore(callback => { listeners.add(callback); return () => { listeners.delete(callback) } }, () => snapshot.find(agent => agent.id === focused) ?? snapshot[0])
}
export function isRunning(session: AgentSession): boolean { return session.state === 'active' || session.state === 'idle' }
export function runtimeLabel(preset: AgentPreset): string { return presets.find(item => item.id === preset)?.label ?? 'Custom agent' }
export function stateLabel(state: SessionState, exitCode?: number): string {
  if (state === 'ready') return 'Not started'
  if (state === 'exited') return `Exited (${exitCode})`
  if (state === 'starting') return 'Starting'
  if (state === 'error') return 'Failed to start'
  if (state === 'idle') return 'Idle'
  return 'Running'
}
export type AgentStatus = { label: string; variant: 'success' | 'warning' | 'error' | 'accent' | 'neutral'; icon: 'Play' | 'Pause' | 'TriangleAlert' | 'Search' | 'Square' | 'ChevronRight' }

/** Map label to status category for color customization */
function getStatusCategory(label: string): 'working' | 'idle' | 'error' | 'waiting' | 'success' {
  if (label.includes('Working') || label.includes('Reviewing') || label.includes('Running') || label.includes('Starting')) return 'working'
  if (label.includes('Quiet') || label.includes('Idle') || label === 'Ready' || label.includes('Not started')) return 'idle'
  if (label.includes('Failed') || label.includes('Blocked') || label.includes('Error')) return 'error'
  if (label.includes('Waiting') || label.includes('Queued') || label.includes('Paused') || label.includes('Needs')) return 'waiting'
  if (label.includes('Finished') || label.includes('Completed') || label === 'Exited (0)') return 'success'
  return 'idle'
}

/** Task evidence takes precedence; a quiet PTY alone cannot establish that input is needed. */
export function agentStatus(session: Pick<AgentSession, 'id' | 'state' | 'exitCode'>, run: SwarmRun | null, prefs?: { statusColors?: Record<'working' | 'idle' | 'error' | 'waiting' | 'success', 'success' | 'warning' | 'error' | 'accent' | 'neutral'> }): AgentStatus {
  const tasks = run?.tasks.filter(task => task.targetId === session.id) ?? []
  const task = tasks.find(item => item.status === 'running') ?? tasks.find(item => item.status === 'paused') ?? tasks.find(item => item.status === 'queued') ?? tasks.at(-1)
  
  // Get color customization from preferences
  const statusColors = prefs?.statusColors
  
  // Helper to get variant with customization
  const getVariant = (label: string, defaultVariant: 'success' | 'warning' | 'error' | 'accent' | 'neutral'): 'success' | 'warning' | 'error' | 'accent' | 'neutral' => {
    const category = getStatusCategory(label)
    return statusColors?.[category] ?? defaultVariant
  }
  
  if (task) {
    if (task.status === 'failed' || task.result?.outcome === 'blocked') return { label: 'Blocked', variant: getVariant('Blocked', 'error'), icon: 'TriangleAlert' }
    if (run?.status === 'awaiting_approval' && task.status === 'queued') return { label: 'Needs approval', variant: getVariant('Needs approval', 'warning'), icon: 'Pause' }
    if (task.status === 'paused' || run?.status === 'paused' && task.status !== 'completed') return { label: 'Paused', variant: getVariant('Paused', 'warning'), icon: 'Pause' }
    if (task.status === 'running') return { label: task.role === 'reviewer' ? 'Reviewing' : 'Working', variant: getVariant(task.role === 'reviewer' ? 'Reviewing' : 'Working', 'accent'), icon: task.role === 'reviewer' ? 'Search' : 'Play' }
    if (task.status === 'queued') return { label: task.dependsOn.some(id => run?.tasks.some(item => item.id === id && item.status !== 'completed')) ? 'Waiting on task' : 'Queued', variant: getVariant(task.dependsOn.some(id => run?.tasks.some(item => item.id === id && item.status !== 'completed')) ? 'Waiting on task' : 'Queued', 'neutral'), icon: 'ChevronRight' }
    if (task.status === 'completed') return { label: task.result?.outcome === 'unverified' ? 'Needs review' : 'Finished', variant: getVariant(task.result?.outcome === 'unverified' ? 'Needs review' : 'Finished', task.result?.outcome === 'unverified' ? 'warning' : 'success'), icon: task.result?.outcome === 'unverified' ? 'Search' : 'Square' }
    if (task.status === 'cancelled') return { label: 'Stopped', variant: getVariant('Stopped', 'neutral'), icon: 'Square' }
  }
  if (session.state === 'error' || session.state === 'exited' && session.exitCode !== undefined && session.exitCode !== 0) return { label: 'Failed', variant: getVariant('Failed', 'error'), icon: 'TriangleAlert' }
  if (session.state === 'starting') return { label: 'Starting', variant: getVariant('Starting', 'accent'), icon: 'Play' }
  if (session.state === 'active') return { label: 'Working', variant: getVariant('Working', 'accent'), icon: 'Play' }
  if (session.state === 'idle') return { label: 'Quiet', variant: getVariant('Quiet', 'neutral'), icon: 'Pause' }
  if (session.state === 'exited') return { label: session.exitCode === 0 ? 'Finished' : 'Stopped', variant: getVariant(session.exitCode === 0 ? 'Finished' : 'Stopped', session.exitCode === 0 ? 'success' : 'neutral'), icon: 'Square' }
  return { label: 'Ready', variant: getVariant('Ready', 'neutral'), icon: 'ChevronRight' }
}
/**
 * The runtimes the cockpit knows how to start. Each one is a command on your
 * PATH, so a missing CLI simply fails to launch and says so — the cockpit never
 * installs anything and never downloads a model client on your behalf.
 */
export const presets: { id: AgentPreset; label: string; command?: string }[] = [
  { id: 'claude', label: 'Claude Code', command: 'claude' },
  { id: 'opencode', label: 'OpenCode', command: 'opencode' },
  { id: 'hermes', label: 'Hermes', command: 'hermes' },
  { id: 'freebuff', label: 'Freebuff', command: 'freebuff' },
  { id: 'cline', label: 'Cline', command: 'cline' },
  { id: 'codex', label: 'Codex CLI', command: 'codex' },
  { id: 'gemini', label: 'Gemini CLI', command: 'gemini' },
  { id: 'agy', label: 'Antigravity CLI', command: 'agy' },
  { id: 'aider', label: 'Aider', command: 'aider' },
  { id: 'qwen', label: 'Qwen Code', command: 'qwen' },
  { id: 'crush', label: 'Crush', command: 'crush' },
  { id: 'goose', label: 'Goose', command: 'goose' },
  { id: 'cursor-agent', label: 'Cursor Agent', command: 'cursor-agent' },
  { id: 'zsh', label: 'Local shell' },
  { id: 'custom', label: 'Custom command' }
]

/**
 * The order agents are assigned runtimes in when a grid is built. OpenCode is
 * second because it can drive nearly every provider on the machine, which makes
 * it the most useful default when a swarm is split across several subscriptions.
 */
export const runtimeRotation: AgentPreset[] = ['claude', 'opencode', 'codex', 'gemini', 'agy', 'aider', 'qwen', 'crush', 'goose', 'cursor-agent', 'hermes', 'freebuff', 'cline', 'zsh']

/** Runtime choices for selectors: every preset, by label. */
export const harnessOptions = presets.map(p => ({ value: p.id, label: p.label }))
