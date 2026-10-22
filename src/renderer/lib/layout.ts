import type { SerializedDockview } from 'dockview-react'
import { presets } from './sessions'
import { validApp } from './projects'

const components = new Set(['terminal', 'visualizer', 'gif', 'broadcast', 'native', 'workflow'])

/**
 * The agent ceiling for the launch screen. DockControls.add() already refuses a
 * 25th terminal and validLayout() rejects a layout holding 25 of them, so the
 * count is clamped here rather than trusted: every agent is a live PTY plus an
 * xterm, and 24 of them already cost more than this window can paint smoothly.
 */
export const AGENT_LIMIT = 24
/**
 * The counts offered up front on the opening screen. Anything else is reached by
 * typing a number in the cockpit, which is where the old dedicated screen went:
 * two composer surfaces meant two places to learn the same thing.
 */
export const AGENT_CHOICES = [2, 4, 6] as const

/** DockControls.grid() clamps each side to 4, so a grid tops out at 16. */
const GRID_SIDE = 4

export interface SwarmPlan {
  columns: number
  rows: number
  /** Agents that will not fit the grid and have to be added one at a time. */
  overflow: number
  /** The count actually planned, after clamping. */
  count: number
  /** True when the request asked for more than the ceiling allows. */
  clamped: boolean
}

/**
 * Turns a requested agent count into a grid plus whatever overflow it needs.
 * The grid is the most square one that never overshoots the count, so nothing
 * is silently added; the remainder is applied with add() to land exactly on the
 * number asked for. 3 becomes 3 × 1, 5 becomes 2 × 2 plus one, 20 becomes
 * 4 × 4 plus four.
 */
export function planSwarm(requested: number): SwarmPlan {
  const wanted = Number.isFinite(requested) ? Math.round(requested) : Number.NaN
  const count = Number.isFinite(wanted) ? Math.min(AGENT_LIMIT, Math.max(1, wanted)) : 1
  let columns = 1
  let rows = 1
  for (let c = 1; c <= GRID_SIDE; c++) {
    for (let r = 1; r <= GRID_SIDE; r++) {
      const total = c * r
      if (total > count) continue
      const spare = count - total
      const bestSpare = count - columns * rows
      if (spare > bestSpare) continue
      // Square first, then as wide as possible: 2 agents sit side by side rather
      // than stacked, and 6 becomes 3 × 2 rather than 2 × 3.
      const square = Math.abs(c - r)
      const bestSquare = Math.abs(columns - rows)
      if (spare < bestSpare || square < bestSquare || (square === bestSquare && c > columns)) { columns = c; rows = r }
    }
  }
  return { columns, rows, overflow: count - columns * rows, count, clamped: !Number.isFinite(wanted) || count !== wanted }
}

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}
export function validLayout(raw: unknown): raw is SerializedDockview {
  if (!object(raw) || !object(raw.grid) || !object(raw.panels)) return false
  const panels = Object.values(raw.panels)
  if (panels.length > 40) return false
  let terminals = 0
  return panels.every(panel => {
    if (!object(panel) || typeof panel.contentComponent !== 'string' || !components.has(panel.contentComponent)) return false
    if (panel.contentComponent === 'native') {
      if (!object(panel.params)) return false
      if (panel.params.app !== undefined && !validApp(panel.params.app)) return false
      if (!object(panel.params.window)) return validApp(panel.params.app)
      const window = panel.params.window
      return typeof window.id === 'string' && Number.isInteger(window.windowId) && Number(window.windowId) > 0 && Number.isInteger(window.pid) && typeof window.appName === 'string' && typeof window.title === 'string' && typeof window.appPath === 'string'
    }
    if (panel.contentComponent === 'workflow') { const params = panel.params; return object(params) && ['runId','taskId','title'].every(key => typeof params[key] === 'string') }
    if (panel.contentComponent !== 'terminal') return true
    if (++terminals > 24) return false
    if (panel.params === undefined) return true
    if (!object(panel.params)) return false
    const { preset, number, custom, task, model } = panel.params
    return (model === undefined || (typeof model === 'string' && /^[a-zA-Z0-9._/:+-]{1,200}$/.test(model))) && (preset === undefined || (typeof preset === 'string' && presets.some(item => item.id === preset))) &&
      (number === undefined || (Number.isInteger(number) && Number(number) >= 1 && Number(number) <= 1000000)) &&
      (custom === undefined || (typeof custom === 'string' && custom.length <= 8192 && !/[\r\n\x00-\x08\x0b-\x1f\x7f]/.test(custom))) &&
      // A brief is typed into an interactive CLI, so it has to stay on one line
      // for the same reason a custom command does.
      (task === undefined || (typeof task === 'string' && task.length <= 400 && !/[\r\n\x00-\x08\x0b-\x1f\x7f]/.test(task)))
  })
}
