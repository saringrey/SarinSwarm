import { describe, expect, it } from 'vitest'
import { swarmStats } from '../src/renderer/lib/swarm-stats'
import type { SwarmRun } from '../src/shared/bridge'

const now = new Date(2026, 9, 22, 12).getTime(), day = 86_400_000
const run = (startedAt: number, tasks: Partial<SwarmRun['tasks'][number]>[], harness = 'claude'): SwarmRun => ({ id: String(startedAt), prompt: '', status: 'completed', summary: '', startedAt, targets: [{ id: 't', name: 'Agent 1', harness }], tasks: tasks.map((task, i) => ({ id: String(i), title: '', role: 'builder', targetId: 't', prompt: '', dependsOn: [], status: 'completed', output: '', attempts: 1, ...task })) as SwarmRun['tasks'] })

describe('swarm stats', () => {
  it('counts runs per day, finished tasks, average time and busiest runtime', () => {
    const stats = swarmStats([
      run(now, [{ startedAt: now, endedAt: now + 60_000 }, { status: 'failed' }]),
      run(now - day, [{ startedAt: now, endedAt: now + 120_000 }], 'codex'),
      run(now - day, [{}], 'codex'),
      run(now - 30 * day, [{}])
    ], now)
    expect(stats.runs).toBe(3)
    expect(stats.tasksDone).toBe(3)
    expect(stats.averageTaskMs).toBe(90_000)
    expect(stats.perDay).toHaveLength(14)
    expect(stats.perDay.at(-1)!.runs).toBe(1)
    expect(stats.perDay.at(-2)!.runs).toBe(2)
    expect(stats.runtimes[0]).toEqual({ name: 'codex', tasks: 2 })
  })
  it('handles no history', () => {
    const stats = swarmStats([], now)
    expect(stats.runs).toBe(0)
    expect(stats.averageTaskMs).toBeNull()
    expect(stats.runtimes).toEqual([])
  })
})
