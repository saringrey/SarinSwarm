import { describe, expect, it } from 'vitest'
import { agentStatus, type AgentSession } from '../src/renderer/lib/sessions'
import { splashGlassOpacity } from '../src/renderer/components/SplashLandscape'
import type { RunTask, SwarmRun } from '../src/shared/bridge'

const agent: Pick<AgentSession, 'id' | 'state' | 'exitCode'> = { id: 'agent-1', state: 'idle' }
const task = (patch: Partial<RunTask> = {}): RunTask => ({ id: 'task-1', title: 'Build', role: 'builder', targetId: agent.id, prompt: 'Build', dependsOn: [], status: 'running', output: '', attempts: 1, ...patch })
const run = (tasks: RunTask[], status: SwarmRun['status'] = 'running'): SwarmRun => ({ id: 'run-1', prompt: 'Build', status, tasks, targets: [], summary: '', startedAt: 1 })

describe('agent status uses task evidence', () => {
  it('does not mistake a quiet terminal for a request for input', () => {
    expect(agentStatus(agent, null)).toMatchObject({ label: 'Quiet', variant: 'neutral' })
    expect(agentStatus(agent, run([task()]))).toMatchObject({ label: 'Working', variant: 'accent' })
  })
  it('distinguishes review, approval and blocked results', () => {
    expect(agentStatus(agent, run([task({ role: 'reviewer' })])).label).toBe('Reviewing')
    expect(agentStatus(agent, run([task({ status: 'queued' })], 'awaiting_approval')).label).toBe('Needs approval')
    expect(agentStatus(agent, run([task({ status: 'failed' })]))).toMatchObject({ label: 'Blocked', variant: 'error' })
  })
  it('shows dependency waits and paused work separately', () => {
    expect(agentStatus(agent, run([task({ id: 'dependency', targetId: 'agent-2' }), task({ status: 'queued', dependsOn: ['dependency'] })])).label).toBe('Waiting on task')
    expect(agentStatus(agent, run([task({ status: 'paused' })])).label).toBe('Paused')
  })
  it('retains uncertainty when completed work is unverified', () => {
    expect(agentStatus(agent, run([task({ status: 'completed', result: { outcome: 'unverified', files: [], evidence: [], tests: [], limitations: ['Needs verification'], remainingWork: [] } })], 'completed'))).toMatchObject({ label: 'Needs review', variant: 'warning' })
    expect(agentStatus(agent, run([task({ status: 'completed' })], 'completed')).label).toBe('Finished')
  })
  it('does not show another agent’s state', () => {
    expect(agentStatus(agent, run([task({ targetId: 'agent-2' })])).label).toBe('Quiet')
    expect(agentStatus({ ...agent, state: 'exited', exitCode: 1 }, null)).toMatchObject({ label: 'Failed', variant: 'error' })
    expect(agentStatus({ ...agent, state: 'exited' }, null)).toMatchObject({ label: 'Stopped', variant: 'neutral' })
  })
})

describe('adaptive splash glass', () => {
  it('adds tint over brighter scenery and bounds malformed input', () => {
    expect(splashGlassOpacity(.9)).toBeGreaterThan(splashGlassOpacity(.1))
    expect(splashGlassOpacity(-1)).toBe(.16)
    expect(splashGlassOpacity(2)).toBeCloseTo(.42)
    expect(splashGlassOpacity(NaN)).toBeCloseTo(.29)
  })
})
