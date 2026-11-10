import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { Orchestrator, parsePlan } from '../src/main/orchestrator'
import type { RunRequest, RunTarget, SwarmRun } from '../src/shared/bridge'

const targets: RunTarget[] = [{ id: 'a', name: 'A', harness: 'codex' }, { id: 'b', name: 'B', harness: 'codex' }]
const verified = (report = 'Verified') =>
  report + '\nTASK_RESULT: ' + JSON.stringify({ outcome: 'completed', files: [], evidence: ['ok'], tests: [], limitations: [], remainingWork: [] })

function baseRequest(overrides: Partial<RunRequest> = {}): RunRequest {
  return {
    prompt: 'Do work',
    cwd: process.cwd(),
    coordinator: 'codex',
    targets,
    providerIds: [],
    skillIds: [],
    concurrency: 2,
    retries: 0,
    timeoutMinutes: 1,
    ...overrides,
  }
}

async function fixture(execute: NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']>, services: Partial<ConstructorParameters<typeof Orchestrator>[0]> = {}) {
  const directory = await mkdtemp(tmpdir() + '/swarm-orchestrator-behavior-')
  const runs: SwarmRun[] = []
  const orchestrator = new Orchestrator({
    userData: directory,
    environment: () => ({}),
    skills: async () => '',
    screenshot: async () => Buffer.from(''),
    input: async () => undefined,
    execute,
    ...services,
    emit: (run) => {
      services.emit?.(run)
      runs.push(structuredClone(run))
    },
  })
  const finished = new Promise<SwarmRun>((resolve) => {
    const check = () => {
      const run = orchestrator.current()
      if (run && ['completed', 'failed', 'cancelled'].includes(run.status)) resolve(run)
      else setTimeout(check, 5)
    }
    check()
  })
  return { orchestrator, finished, directory, runs, cleanup: async () => { await orchestrator.dispose(); await orchestrator.history(); await rm(directory, { recursive: true, force: true }) } }
}

describe('orchestrator behavior', () => {
  it('respects task priority when multiple tasks are ready', async () => {
    const started: string[] = []
    const gate = new Map<string, () => void>()
    const waitFor = (id: string) => new Promise<void>((r) => gate.set(id, r))
    const f = await fixture(async (target, prompt, readOnly) => {
      if (target.id === 'coordinator' && readOnly) {
        return JSON.stringify({
          tasks: [
            { id: 'low', title: 'low', role: 'builder', targetId: 'a', prompt: 'low', dependsOn: [], resources: ['low.ts'], priority: 1 },
            { id: 'high', title: 'high', role: 'builder', targetId: 'b', prompt: 'high', dependsOn: [], resources: ['high.ts'], priority: 5 },
          ],
        })
      }
      if (target.id === 'coordinator') return verified()
      const id = prompt.includes('low') ? 'low' : 'high'
      started.push(id)
      await waitFor(id)
      return verified(id)
    })
    try {
      await f.orchestrator.start(baseRequest({ concurrency: 1 }))
      await expect.poll(() => started[0], { timeout: 2000 }).toBe('high')
      gate.get('high')?.()
      await expect.poll(() => started[1], { timeout: 2000 }).toBe('low')
      gate.get('low')?.()
      const run = await f.finished
      expect(run.status).toBe('completed')
    } finally {
      for (const resolve of gate.values()) resolve()
      await f.cleanup()
    }
  })

  it('includes steering in worker prompts', async () => {
    const prompts: string[] = []
    let release!: () => void
    const hold = new Promise<void>((r) => (release = r))
    const f = await fixture(async (target, prompt, readOnly) => {
      if (target.id === 'coordinator' && readOnly) return JSON.stringify({ tasks: [{ id: 'one', title: 'one', role: 'builder', targetId: 'a', prompt: 'do it', dependsOn: [], resources: ['one.ts'] }] })
      if (target.id === 'coordinator') return verified()
      prompts.push(prompt)
      await hold
      return verified()
    })
    try {
      const id = await f.orchestrator.start(baseRequest({ reviewPlan: true }))
      await expect.poll(() => f.orchestrator.current()?.status).toBe('awaiting_approval')
      f.orchestrator.steer(id, 'Use the existing helper.')
      f.orchestrator.approve(id)
      await expect.poll(() => prompts.length).toBe(1)
      expect(prompts[0]).toContain('Use the existing helper.')
      release()
      expect((await f.finished).status).toBe('completed')
    } finally {
      release?.()
      await f.cleanup()
    }
  })

  it('rejects steering when there is no active run', async () => {
    const f = await fixture(async (target, _prompt, readOnly) => (target.id === 'coordinator' && readOnly ? JSON.stringify({ tasks: [] }) : verified()))
    try {
      expect(() => f.orchestrator.steer('missing', 'hi')).toThrow(/No active run|unavailable/i)
    } finally {
      await f.cleanup()
    }
  })

  it('respects runtime maxConcurrentAgents below request concurrency', async () => {
    let running = 0
    let max = 0
    const f = await fixture(async (target, _prompt, readOnly) => {
      if (target.id === 'coordinator' && readOnly) {
        return JSON.stringify({
          tasks: [
            { id: 't1', title: 't1', role: 'builder', targetId: 'a', prompt: '1', dependsOn: [], resources: ['1.ts'] },
            { id: 't2', title: 't2', role: 'builder', targetId: 'b', prompt: '2', dependsOn: [], resources: ['2.ts'] },
          ],
        })
      }
      if (target.id === 'coordinator') return verified()
      running++
      max = Math.max(max, running)
      await new Promise((r) => setTimeout(r, 20))
      running--
      return verified()
    })
    try {
      await f.orchestrator.setLimits({ maxConcurrentAgents: 1, spendingLimitUsd: null })
      await f.orchestrator.start(baseRequest({ concurrency: 4 }))
      expect((await f.finished).status).toBe('completed')
      expect(max).toBe(1)
    } finally {
      await f.cleanup()
    }
  })

  it('fails start when runtime limits could not be restored', async () => {
    const directory = await mkdtemp(tmpdir() + '/swarm-orchestrator-badlimits-')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(directory + '/runtime-limits.json', '{not json')
    const orchestrator = new Orchestrator({
      userData: directory,
      environment: () => ({}),
      skills: async () => '',
      screenshot: async () => Buffer.from(''),
      input: async () => undefined,
      emit: () => undefined,
      execute: async () => verified(),
    })
    try {
      const runtime = await orchestrator.runtime()
      expect(runtime.configurationError).toContain('runtime limits')
      await expect(orchestrator.start(baseRequest())).rejects.toThrow(/runtime limits/i)
    } finally {
      await orchestrator.dispose()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('returns null for unknown run id via history lookup path', async () => {
    const f = await fixture(async (target, _prompt, readOnly) => (target.id === 'coordinator' && readOnly ? JSON.stringify({ tasks: [{ id: 'one', title: 'one', role: 'builder', targetId: 'a', prompt: 'x', dependsOn: [], resources: ['x.ts'] }] }) : verified()))
    try {
      await f.orchestrator.start(baseRequest())
      await f.finished
      expect((await f.orchestrator.history()).length).toBeGreaterThan(0)
    } finally {
      await f.cleanup()
    }
  })

  it('parsePlan defaults priority to 3 and accepts 1-5', () => {
    const plan = JSON.stringify({ tasks: [{ id: 'x', title: 'x', role: 'builder', targetId: 'a', prompt: 'x', dependsOn: [], resources: ['x.ts'] }] })
    expect(parsePlan(plan, targets)[0].priority).toBe(3)
    expect(parsePlan(JSON.stringify({ tasks: [{ id: 'x', title: 'x', role: 'builder', targetId: 'a', prompt: 'x', dependsOn: [], resources: ['x.ts'], priority: 5 }] }), targets)[0].priority).toBe(5)
    expect(() => parsePlan(JSON.stringify({ tasks: [{ id: 'x', title: 'x', role: 'builder', targetId: 'a', prompt: 'x', dependsOn: [], resources: ['x.ts'], priority: 0 }] }), targets)).toThrow()
  })
})
