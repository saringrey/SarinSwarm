import { describe, expect, it } from 'vitest'
import { AGENT_LIMIT, planSwarm, validLayout } from '../src/renderer/lib/layout'

describe('saved dock layout validation', () => {
  it('accepts registered panel types and runtime configuration', () => {
    expect(validLayout({ grid: {}, panels: {
      agent: { contentComponent: 'terminal', params: { preset: 'custom', number: 1, custom: 'echo hello', task: 'fix the flaky auth test' } },
      audio: { contentComponent: 'visualizer' },
      images: { contentComponent: 'gif' },
      prompts: { contentComponent: 'broadcast' }
    } })).toBe(true)
  })
  it('rejects malformed storage without throwing', () => {
    for (const value of [null, [], { grid: {}, panels: [] }, { grid: {}, panels: { broken: null } }, { grid: {}, panels: { broken: 1 } }, { grid: {}, panels: { broken: { contentComponent: 'unknown' } } }]) {
      expect(() => validLayout(value)).not.toThrow()
      expect(validLayout(value)).toBe(false)
    }
  })
  it('rejects invalid runtime configuration', () => {
    for (const params of [null, [], { preset: 'not-a-runtime' }, { number: '1' }, { number: -1 }, { custom: 'echo x\r' }, { custom: 'a'.repeat(8193) }]) expect(validLayout({ grid: {}, panels: { agent: { contentComponent: 'terminal', params } } })).toBe(false)
  })
  it('treats a brief as single-line input, because it is typed into a live CLI', () => {
    const layout = (task: unknown) => ({ grid: {}, panels: { agent: { contentComponent: 'terminal', params: { number: 1, task } } } })
    expect(validLayout(layout('ship the migration'))).toBe(true)
    expect(validLayout(layout('a'.repeat(400)))).toBe(true)
    for (const task of [7, null, 'run this\rrm -rf /', 'a'.repeat(401)]) expect(validLayout(layout(task))).toBe(false)
  })
  it('bounds the number of restored panels and terminals', () => {
    const make = (count: number, contentComponent: string) => ({ grid: {}, panels: Object.fromEntries(Array.from({ length: count }, (_, index) => [`panel-${index}`, { contentComponent }])) })
    expect(validLayout(make(24, 'terminal'))).toBe(true)
    expect(validLayout(make(25, 'terminal'))).toBe(false)
    expect(validLayout(make(40, 'gif'))).toBe(true)
    expect(validLayout(make(41, 'gif'))).toBe(false)
  })
})

describe('opening agent plan', () => {
  it('lays the offered counts out as square grids', () => {
    expect(planSwarm(2)).toMatchObject({ columns: 2, rows: 1, overflow: 0, count: 2 })
    expect(planSwarm(4)).toMatchObject({ columns: 2, rows: 2, overflow: 0, count: 4 })
    expect(planSwarm(6)).toMatchObject({ columns: 3, rows: 2, overflow: 0, count: 6 })
  })
  it('never overshoots the count, and never asks the grid for more than 16', () => {
    for (let wanted = 1; wanted <= AGENT_LIMIT; wanted++) {
      const plan = planSwarm(wanted)
      expect(plan.count).toBe(wanted)
      expect(plan.columns).toBeGreaterThanOrEqual(1)
      expect(plan.rows).toBeGreaterThanOrEqual(1)
      expect(plan.columns).toBeLessThanOrEqual(4)
      expect(plan.rows).toBeLessThanOrEqual(4)
      expect(plan.columns * plan.rows + plan.overflow).toBe(wanted)
    }
  })
  it('tops the grid out at 4 by 4 and spills the rest', () => {
    expect(planSwarm(16)).toMatchObject({ columns: 4, rows: 4, overflow: 0 })
    expect(planSwarm(17)).toMatchObject({ columns: 4, rows: 4, overflow: 1 })
    expect(planSwarm(AGENT_LIMIT)).toMatchObject({ columns: 4, rows: 4, overflow: AGENT_LIMIT - 16 })
  })
  it('clamps nonsense and out-of-range requests instead of throwing', () => {
    // Rounding is not clamping; substituting or trimming a count is.
    const rows: [number, number, boolean][] = [[4, 4, false], [1.4, 1, false], [2.6, 3, false], [0, 1, true], [-7, 1, true], [Number.NaN, 1, true], [Number.POSITIVE_INFINITY, 1, true], [9999, AGENT_LIMIT, true]]
    for (const [wanted, count, clamped] of rows) {
      const plan = planSwarm(wanted)
      expect(plan.count).toBe(count)
      expect(plan.clamped).toBe(clamped)
      expect(plan.columns * plan.rows + plan.overflow).toBe(count)
    }
  })
})
