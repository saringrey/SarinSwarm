import { presets, type AgentPreset } from './sessions'
import { readSetting, saveSetting } from './storage'
import type { NativeAppRecord } from '../../shared/bridge'
import type { PaneAppearance } from './pane-appearance'
export type AppProgram = Pick<NativeAppRecord, 'id' | 'name' | 'path'>
/** `isolated` runs the agent in its own git worktree and branch. */
export interface AgentConfig { preset: AgentPreset; task: string; custom: string; appearance?: PaneAppearance; app?: AppProgram; isolated?: boolean }
export type PaneArrangement = 'balanced' | 'columns' | 'rows'
export interface Project { arrangement?: PaneArrangement; name: string; path: string; agents: AgentConfig[]; updatedAt: number }
export interface ProjectState { completed: boolean; current: Project | null; recent: Project[] }
const empty = (): ProjectState => ({ completed: false, current: null, recent: [] })
const validLine = (value: unknown, limit: number) => typeof value === 'string' && value.length <= limit && !/[\r\n\x00-\x1f\x7f]/.test(value)
export function validApp(value: unknown): value is AppProgram {
  if (!value || typeof value !== 'object') return false
  const app = value as AppProgram
  return validLine(app.id,512) && app.id.length > 0 && validLine(app.name,256) && app.name.length > 0 && validLine(app.path,4096) && app.path.startsWith('/') && app.path.endsWith('.app')
}
function validAgent(agent: unknown): agent is AgentConfig {
  return Boolean(agent && typeof agent === 'object' && ((agent as AgentConfig).isolated === undefined || typeof (agent as AgentConfig).isolated === 'boolean') && presets.some(p => p.id === (agent as AgentConfig).preset) && validLine((agent as AgentConfig).task,400) && validLine((agent as AgentConfig).custom,8192) && ((agent as AgentConfig).app === undefined ? (agent as AgentConfig).preset !== 'custom' || (agent as AgentConfig).custom.trim().length > 0 : validApp((agent as AgentConfig).app)))
}
export function validAgents(value: unknown): value is AgentConfig[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= 24 && value.every(validAgent)
}
export function validProject(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false
  const p = value as Project
  return typeof p.path === 'string' && (p.path.startsWith('/') || /^[a-z]:[\\/]/i.test(p.path)) && !/[\x00-\x1f]/.test(p.path) && typeof p.name === 'string' && p.name.trim().length > 0 && Array.isArray(p.agents) && p.agents.length <= 24 && p.agents.every(validAgent) && Number.isFinite(p.updatedAt) && (p.arrangement === undefined || ['balanced','columns','rows'].includes(p.arrangement))
}
export function readProjects(): ProjectState {
  const raw = readSetting<Partial<ProjectState> | null>('projects', null)
  if (!raw || typeof raw !== 'object') return empty()
  const current = validProject(raw.current) ? raw.current : null
  return { current, completed: raw.completed === true && current !== null, recent: Array.isArray(raw.recent) ? raw.recent.filter(validProject) : [] }
}
export function saveProject(project: Project): ProjectState {
  if (!validProject(project)) throw new Error('Invalid project or agent configuration.')
  const previous = readProjects()
  const next = { completed: true, current: project, recent: [project, ...previous.recent.filter(p => p.path !== project.path)] }
  saveSetting('projects', next)
  return next
}
export function projectName(path: string): string { return path.split(/[\\/]/).filter(Boolean).pop() || path }
