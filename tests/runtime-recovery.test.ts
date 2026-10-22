import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Orchestrator, parsePlan } from '../src/main/orchestrator'
import { RuntimeControls } from '../src/main/runtime-controls'
import { RunRecoveryStore } from '../src/main/run-recovery'
import type { RunRequest, RunTarget, SwarmRun } from '../src/shared/bridge'

const targets: RunTarget[] = [{id:'a',name:'A',harness:'codex'},{id:'b',name:'B',harness:'opencode'}]
const request: RunRequest = {prompt:'Original objective',cwd:process.cwd(),coordinator:'codex',targets,providerIds:[],skillIds:[],concurrency:2,retries:0,timeoutMinutes:1}
const assignment = (id: string, targetId = 'a', dependsOn: string[] = []) => ({id,targetId,dependsOn,title:id,prompt:'Implement '+id,role:'builder',resources:[id+'.ts']})
const verified = () => 'Verified actual acceptance criteria.\nTASK_RESULT: '+JSON.stringify({outcome:'completed',files:[],evidence:['Acceptance checks passed.'],tests:[],limitations:[],remainingWork:[]})
const services = (directory: string, execute: NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']>) => ({userData:directory,environment:() => ({}),skills:async () => '',screenshot:async () => Buffer.from(''),input:async () => undefined,emit:() => undefined,execute})
const complete = async (orchestrator: Orchestrator) => { await expect.poll(() => orchestrator.current()?.status).toMatch(/^(completed|failed|cancelled)$/); await orchestrator.history(); return orchestrator.current()! }
async function interrupted(directory: string, changes: Partial<RunRequest> = {}) {
  const launch = {...request,...changes}
  const tasks = parsePlan(JSON.stringify({tasks:[assignment('done'),assignment('recover','b',['done']),assignment('excluded')]}),launch.targets)
  tasks[0].status = 'completed'; tasks[0].output = 'Saved completed evidence.'; tasks[0].result = {outcome:'completed',files:[],evidence:['Saved check.'],tests:[],limitations:[],remainingWork:[]}
  tasks[1].status = 'running'; tasks[1].ownsResources = true; tasks[1].output = 'Unfinished work already on disk.'; tasks[1].attempts = 1
  const run: SwarmRun = {id:randomUUID(),prompt:launch.prompt,status:'running',startedAt:Date.now()-500,tasks,targets:launch.targets,summary:'Saved controller findings.'}
  await mkdir(join(directory,'runs'),{recursive:true})
  await writeFile(join(directory,'runs',run.id+'.json'),JSON.stringify(run))
  await new RunRecoveryStore(directory).saveRequest(run.id,launch)
  await new RunRecoveryStore(directory).saveProcesses(run.id,[])
  return run
}

describe('reported resource and spending controls',() => {
  it('requires valid limits after a corrupt settings file instead of silently losing a ceiling',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-limits-invalid-'))
    await writeFile(join(directory,'runtime-limits.json'),'invalid settings')
    let calls = 0
    const orchestrator = new Orchestrator(services(directory,async () => { calls++; return verified() }))
    try {
      expect((await orchestrator.runtime()).configurationError).toContain('Could not restore')
      await expect(orchestrator.start(request)).rejects.toThrow(/Review and save runtime limits/)
      expect(calls).toBe(0)
      expect((await orchestrator.setLimits({maxConcurrentAgents:2,spendingLimitUsd:null})).configurationError).toBeUndefined()
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('keeps unknown, estimated and reported costs distinct and validates cumulative reports',() => {
    const controls = new RuntimeControls()
    controls.setLimits({maxConcurrentAgents:1,spendingLimitUsd:5})
    expect(controls.spending()).toMatchObject({reportedUsd:null,estimatedUsd:null,coverage:'unavailable',limitReached:false})
    controls.reportUsage({source:'provider-account',kind:'estimated',costUsd:30,at:1})
    expect(controls.spending()).toMatchObject({reportedUsd:null,estimatedUsd:30,limitReached:false})
    controls.reportUsage({source:'provider-account',kind:'reported',costUsd:5,at:2})
    expect(controls.spending()).toMatchObject({reportedUsd:5,estimatedUsd:null,coverage:'partial',limitReached:true})
    expect(() => controls.reportUsage({source:'provider-account',kind:'reported',costUsd:4,at:3})).toThrow(/cumulative/)
    expect(() => controls.reportUsage({source:'provider-account',kind:'reported',costUsd:6,at:1})).toThrow(/current/)
    expect(() => controls.reportUsage({source:'provider-account',kind:'estimated',costUsd:50,at:4})).toThrow(/estimate/)
    for (const maxConcurrentAgents of [0,9,1.5,NaN]) expect(() => controls.setLimits({maxConcurrentAgents,spendingLimitUsd:null})).toThrow()
    for (const spendingLimitUsd of [0,-1,Infinity,NaN]) expect(() => controls.setLimits({maxConcurrentAgents:2,spendingLimitUsd})).toThrow()
    controls.resetUsage(); expect(controls.spending().reportedUsd).toBeNull()
  })
  it('persists the cap and enforces it without changing the requested concurrency',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-limits-'))
    let active = 0, maximum = 0
    const execute: NonNullable<ConstructorParameters<typeof Orchestrator>[0]['execute']> = async (target,_prompt,readOnly) => {
      if (target.id === 'coordinator') return readOnly ? JSON.stringify({tasks:[assignment('first'),assignment('second','b')]}) : verified()
      active++; maximum = Math.max(maximum,active); await new Promise(resolve => setTimeout(resolve,15)); active--; return verified()
    }
    const orchestrator = new Orchestrator(services(directory,execute))
    try {
      await orchestrator.setLimits({maxConcurrentAgents:1,spendingLimitUsd:null})
      await orchestrator.start(request); expect((await complete(orchestrator)).status).toBe('completed'); expect(maximum).toBe(1)
      const restored = new Orchestrator(services(directory,execute))
      expect((await restored.runtime()).limits.maxConcurrentAgents).toBe(1); await restored.dispose()
      expect(request.concurrency).toBe(2)
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('stops active work only for reported costs and rejects stale run reports',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-spending-'))
    const orchestrator = new Orchestrator(services(directory,async (target,_prompt,readOnly,signal) => {
      if (target.id === 'coordinator') return readOnly ? JSON.stringify({tasks:[assignment('first')]}) : verified()
      await new Promise<void>((_resolve,reject) => signal.addEventListener('abort',() => reject(new Error('aborted')),{once:true}))
      return verified()
    }))
    try {
      await orchestrator.setLimits({maxConcurrentAgents:2,spendingLimitUsd:5})
      const id = await orchestrator.start(request)
      await expect.poll(() => orchestrator.current()?.tasks[0]?.status).toBe('running')
      orchestrator.reportUsage(id,{source:'cli',kind:'estimated',costUsd:100,at:1})
      expect(orchestrator.current()?.status).toBe('running')
      expect(() => orchestrator.reportUsage(randomUUID(),{source:'cli',kind:'reported',costUsd:5,at:2})).toThrow(/unavailable/)
      orchestrator.reportUsage(id,{source:'cli',kind:'reported',costUsd:5,at:2})
      const run = await complete(orchestrator)
      expect(run.status).toBe('cancelled'); expect(run.events?.some(event => /spending limit reached/i.test(event.message))).toBe(true)
      expect((await orchestrator.runtime()).spending.reportedUsd).toBe(5)
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
})

describe('explicit interrupted-run recovery',() => {
  it('blocks recovery while a saved process is alive without signaling or killing it',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-recovery-live-'))
    const source = await interrupted(directory)
    await new RunRecoveryStore(directory).saveProcesses(source.id,[process.pid])
    let calls = 0
    const orchestrator = new Orchestrator(services(directory,async () => { calls++; return verified() }))
    try {
      const entries = await orchestrator.recovery()
      expect(entries[0].liveProcessIds).toEqual([process.pid]); expect(entries[0].reason).toContain('still present')
      await expect(orchestrator.recover(source.id,['recover'])).rejects.toThrow(/still present/)
      expect(calls).toBe(0); expect((await orchestrator.recovery())[0].state).toBe('pending')
      expect(() => process.kill(process.pid,0)).not.toThrow()
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('blocks replay when a crash interrupted the process-launch record',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-recovery-launch-'))
    const source = await interrupted(directory)
    await new RunRecoveryStore(directory).saveProcesses(source.id,[],true)
    const orchestrator = new Orchestrator(services(directory,async () => verified()))
    try {
      const entries = await orchestrator.recovery()
      expect(entries[0].processIds).toBeNull(); expect(entries[0].reason).toContain('identities are unavailable')
      await expect(orchestrator.recover(source.id,['recover'])).rejects.toThrow(/process identities are unavailable/)
      expect(orchestrator.current()).toBeNull()
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('checkpoints streamed output before a long-running assignment finishes',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-recovery-output-'))
    let finish!: () => void
    const gate = new Promise<void>(resolve => { finish = resolve })
    const orchestrator = new Orchestrator(services(directory,async (target,_prompt,readOnly,_signal,output) => {
      if (target.id === 'coordinator') return readOnly ? JSON.stringify({tasks:[assignment('first')]}) : verified()
      output('Evidence emitted while this worker is still running.')
      await gate; return verified()
    }))
    try {
      const id = await orchestrator.start(request)
      await expect.poll(async () => { const run = JSON.parse(await readFile(join(directory,'runs',id+'.json'),'utf8')); return run.tasks[0]?.output },{timeout:2500}).toContain('Evidence emitted while this worker is still running.')
      expect(orchestrator.current()?.status).toBe('running')
      finish(); expect((await complete(orchestrator)).status).toBe('completed')
    } finally { finish(); await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('does not restart on discovery and resumes only a chosen subset with saved dependency evidence',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-recovery-'))
    const source = await interrupted(directory,{reviewPlan:true})
    const seen: string[] = []
    const orchestrator = new Orchestrator(services(directory,async (_target,prompt) => { seen.push(prompt); return verified() }))
    try {
      const entries = await orchestrator.recovery()
      expect(entries).toHaveLength(1); expect(seen).toEqual([]); expect(orchestrator.current()).toBeNull()
      expect(entries[0].resumableTaskIds).toEqual(['recover','excluded'])
      expect(entries[0].run.tasks[1].output).toBe(source.tasks[1].output)
      const id = await orchestrator.recover(source.id,['recover'])
      expect(id).not.toBe(source.id)
      expect(orchestrator.current()?.status).toBe('awaiting_approval'); expect(seen).toHaveLength(0)
      orchestrator.approve(id)
      const run = await complete(orchestrator)
      expect(run.status).toBe('completed'); expect(run.tasks.map(task => task.id)).toEqual(['done','recover'])
      expect(run.tasks[0].result).toEqual(source.tasks[0].result)
      expect(run.tasks[1].output).toContain(source.tasks[1].output)
      expect(seen[0]).toContain('Saved completed evidence.')
      expect(seen.at(-1)).toContain('Other unfinished assignments from the original run are excluded')
      const original = (await orchestrator.history()).find(run => run.id === source.id)!
      expect(original.status).toBe('cancelled'); expect(original.tasks[1].output).toBe(source.tasks[1].output)
      expect(await orchestrator.recovery()).toEqual([])
      await expect(orchestrator.recover(source.id,['recover'])).rejects.toThrow(/stale/)
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('rejects missing dependencies and stale native IDs, retaining the pending choice',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-recovery-guard-'))
    const source = await interrupted(directory,{targets:[targets[0],{id:'b',name:'App',windowId:123}]})
    source.tasks[0].status = 'queued'
    await writeFile(join(directory,'runs',source.id+'.json'),JSON.stringify(source))
    const orchestrator = new Orchestrator(services(directory,async () => verified()))
    try {
      await orchestrator.recovery()
      await expect(orchestrator.recover(source.id,['recover'])).rejects.toThrow(/dependencies/)
      await expect(orchestrator.recover(source.id,['done','recover'])).rejects.toThrow(/Reattach/)
      expect((await orchestrator.recovery())[0].state).toBe('pending')
      await orchestrator.discardRecovery(source.id)
      expect(await orchestrator.recovery()).toEqual([])
      expect((await orchestrator.history())[0].tasks[1].output).toBe(source.tasks[1].output)
      await expect(orchestrator.discardRecovery(source.id)).rejects.toThrow(/stale/)
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('makes recovery claims exclusive and keeps claimed records visible after an interrupted recovery',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-recovery-claim-'))
    const source = await interrupted(directory)
    const store = new RunRecoveryStore(directory)
    try {
      await store.remember(source)
      const claims = await Promise.allSettled([store.claim(source.id),store.claim(source.id)])
      expect(claims.filter(result => result.status === 'fulfilled')).toHaveLength(1)
      const entries = await new RunRecoveryStore(directory).list()
      expect(entries[0]).toMatchObject({state:'claimed',id:source.id})
      expect(entries[0].reason).toContain('automatic replay is disabled')
      await expect(store.claim('../escape')).rejects.toThrow(/Invalid/)
      expect(JSON.parse(await readFile(join(directory,'runs','recovery',source.id+'.json'),'utf8')).run.summary).toBe(source.summary)
    } finally { await rm(directory,{recursive:true,force:true}) }
  })
  it('does not execute an agent if the change-review baseline cannot be captured',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-review-start-'))
    let calls = 0
    const orchestrator = new Orchestrator({...services(directory,async () => { calls++; return verified() }),beginReview:async () => { throw new Error('Cannot inspect workspace') }})
    try {
      await expect(orchestrator.start(request)).rejects.toThrow('Cannot inspect workspace')
      expect(calls).toBe(0); expect(orchestrator.current()?.status).toBe('failed')
      expect(orchestrator.current()?.error).toContain('change-review baseline')
    } finally { await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
  it('does not start workers when cancellation arrives during baseline capture',async () => {
    const directory = await mkdtemp(join(tmpdir(),'swarm-review-cancel-'))
    let captured!: () => void, calls = 0
    const gate = new Promise<void>(resolve => { captured = resolve })
    const orchestrator = new Orchestrator({...services(directory,async () => { calls++; return verified() }),beginReview:async () => gate})
    try {
      const starting = orchestrator.start(request)
      const rejected = expect(starting).rejects.toThrow(/cancelled/)
      await expect.poll(() => orchestrator.current()?.id).toBeTypeOf('string')
      await orchestrator.cancel(orchestrator.current()!.id)
      await expect(orchestrator.start(request)).rejects.toThrow(/still stopping/)
      captured(); await rejected
      expect(calls).toBe(0); expect(orchestrator.current()?.status).toBe('cancelled')
    } finally { captured(); await orchestrator.dispose(); await rm(directory,{recursive:true,force:true}) }
  })
})
