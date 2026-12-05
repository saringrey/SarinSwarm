import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile, rm, readdir, readFile, rename, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { RunIntent, RunRequest, RunTarget, RunTask, SwarmRun } from '../shared/bridge'
import { launchCommand, which } from './provider-scan'
import { AUTOMATED_HARNESSES, WORKER_ROLES, ROLE_GUIDANCE, isReadOnlyRole, parsePlan, taskResult, resourcePath, conflicts } from './orchestrator/task-graph'
import { RunRecoveryStore, type RunRecovery } from './run-recovery'
import { RuntimeControls, validateRuntimeLimits, type RuntimeLimits, type RuntimeResourceSample, type RuntimeSnapshot, type RuntimeUsageReport } from './runtime-controls'
import { COORDINATORS, effortFor, isEffortChoice, type EffortChoice, type EffortPhase } from '../shared/orchestrator-options'
import { claudeMessage } from './orchestrator/claude-output'

export { AUTOMATED_HARNESSES, RUN_ROLES, WORKER_ROLES, ROLE_GUIDANCE, parsePlan, taskResult, resourcePath, conflicts, isWorkerRole, isReadOnlyRole } from './orchestrator/task-graph'

/** taskkill arguments that end a Windows agent and every process it started. */
export function treeKillArgs(pid: number): string[] { return ['/PID', String(pid), '/T', '/F'] }

export function runnerArguments(harness: string, prompt: string, readOnly = false, model = '', image = '', custom?: string[]): { command: string; args: string[] } {
  if (readOnly && !COORDINATORS.some(command => command === harness)) throw Object.assign(new Error(`${harness} does not support read-only assignments.`),{retryable:false})
  const modelArgs = model ? ['--model',model] : []
  if (harness === 'codex') return { command: 'codex', args: ['exec','--skip-git-repo-check','--color','never','--sandbox',readOnly ? 'read-only' : 'workspace-write',...modelArgs,...(image ? ['--image',image] : []),prompt] }
  // Writers run in auto mode: acceptEdits denies every unattended shell command, so a builder could never
  // run a build or a test. Auto lets Claude Code's own safety check decide instead of a prompt nobody answers.
  if (harness === 'claude') return { command:'claude', args:['--print','--output-format','stream-json','--verbose','--permission-prompts','none','--permission-mode',readOnly ? 'plan' : 'auto',...modelArgs,prompt] }
  if (harness === 'gemini' || harness === 'qwen') return { command:harness, args:['--prompt',prompt,'--approval-mode',readOnly ? 'plan' : harness === 'gemini' ? 'auto_edit' : 'auto-edit',...modelArgs] }
  // Antigravity CLI print mode runs in its `auto` mode: workspace edits and safe commands go ahead, anything that
  // needs approval is soft-denied. It signs in from the OS keychain and ignores GEMINI_API_KEY unless its own
  // settings pick the API-key provider, so a saved Gemini key never moves it off the Google AI plan.
  if (harness === 'agy') return { command:harness, args:['-p',prompt,...modelArgs] }
  if (harness === 'opencode') return { command:harness, args:['run',...(readOnly ? ['--agent','plan'] : []),...modelArgs,...(image ? ['--file',image] : []),prompt] }
  if (harness === 'crush') return { command:harness, args:['run','--quiet',...modelArgs,prompt] }
  if (harness === 'aider') return { command:harness, args:['--message',prompt,'--yes-always',...modelArgs] }
  if (harness === 'goose') return { command:harness, args:['run','--text',prompt,...modelArgs] }
  if (harness === 'cursor-agent') return { command:harness, args:['--print',prompt,...modelArgs] }
  if (harness === 'custom' && custom?.length && custom.length <= 64 && custom.every(arg => typeof arg === 'string' && arg.length < 8192 && !arg.includes('\0')) && custom.some(arg => arg.includes('{prompt}'))) return { command:custom[0], args:custom.slice(1).map(arg => arg.replaceAll('{prompt}',prompt)) }
  throw new Error(`Configure a headless command for ${harness} before using automation.`)
}

/**
 * Extra environment for one Claude Code agent: its effort level, and room for 128K-token replies at the
 * top levels, where long whole-file edits otherwise hit the CLI's default output cap. Environment
 * variables rather than flags, so an older CLI ignores them instead of refusing to start. A value the
 * person exported themselves wins unless they picked a level in SarinSwarm.
 */
export function claudeEnvironment(harness: string | undefined, choice: EffortChoice | undefined, phase: EffortPhase, inherited: Record<string, string | undefined> = process.env): Record<string, string> {
  if (harness !== 'claude') return {}
  const level = effortFor(choice, phase), extra: Record<string, string> = {}
  if (level && (choice !== 'auto' && choice !== undefined || !inherited.CLAUDE_CODE_EFFORT_LEVEL)) extra.CLAUDE_CODE_EFFORT_LEVEL = level
  const effective = extra.CLAUDE_CODE_EFFORT_LEVEL ?? inherited.CLAUDE_CODE_EFFORT_LEVEL
  if ((effective === 'xhigh' || effective === 'max') && !inherited.CLAUDE_CODE_MAX_OUTPUT_TOKENS) extra.CLAUDE_CODE_MAX_OUTPUT_TOKENS = '128000'
  return extra
}

const ACTIVE_RUN_STATES = ['planning','running','reviewing','paused','awaiting_approval']
const RESULT_INSTRUCTION = 'Finish your final report with TASK_RESULT: {"outcome":"completed|blocked|unverified","files":[],"evidence":[],"tests":[],"limitations":[],"remainingWork":[]}. Report actual checks and observations only. Completed requires supporting evidence and no remaining work; otherwise use blocked or unverified. Preserve your explanation before this JSON.'
const reviewPassed = (report: string) => [...report.matchAll(/^\s*REVIEW:\s*(PASS|BLOCK)\b/gim)].at(-1)?.[1].toUpperCase() === 'PASS'

interface Services {
  userData: string
  environment(ids: string[] | null): Record<string,string>
  skills(ids: string[], cwd: string): Promise<string>
  screenshot(windowId: number): Promise<Buffer>
  input(request: unknown, owner?: string): Promise<void>
  resources?(target: RunTarget): string[]
  claim?(windowId: number, owner: string): void
  release?(owner: string): void | Promise<void>
  emit(run: SwarmRun): void
  runtimeResources?(): RuntimeResourceSample | null
  beginReview?(cwd: string, runId: string): Promise<void>
  execute?: (target: RunTarget, prompt: string, readOnly: boolean, signal: AbortSignal, output: (text: string) => void, request: RunRequest, image?: string) => Promise<string>
}

export class Orchestrator {
  private run: SwarmRun | null = null
  private controller?: AbortController
  private finishing = false
  private children = new Map<ChildProcess,string | undefined>()
  private launchingProcesses = 0
  private clocks = new Map<ChildProcess,{remaining:number;startedAt:number;timer?:ReturnType<typeof setTimeout>;expire:()=>void}>()
  private flushTimer?: ReturnType<typeof setTimeout>
  private checkpointTimer?: ReturnType<typeof setTimeout>
  private request?: RunRequest
  private pausedStatus?: SwarmRun['status']
  private pausedTasks = new Set<string>()
  private pausedTaskStates = new Map<string,RunTask['status']>()
  private waiters = new Set<() => void>()
  private approvalPending = false
  private retryLimits = new Map<string,number>()
  private persistence: Promise<void> = Promise.resolve()
  private flow: Promise<void> = Promise.resolve()
  private recoveryStore: RunRecoveryStore
  private controls = new RuntimeControls()
  private controlsReady: Promise<void>
  private configurationError?: string
  private savedRequests = new Set<string>()
  private limitWrites: Promise<void> = Promise.resolve()
  constructor(private services: Services) {
    this.recoveryStore = new RunRecoveryStore(services.userData)
    this.controlsReady = readFile(join(services.userData,'runtime-limits.json'),'utf8').then(value => { this.controls.setLimits(JSON.parse(value)) }).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.configurationError = `Could not restore runtime limits: ${String(error)}`
    })
  }
  current(): SwarmRun | null { return this.run }
  async runtime(): Promise<RuntimeSnapshot> {
    await this.controlsReady
    return {limits:this.controls.getLimits(),spending:this.controls.spending(),resources:this.services.runtimeResources?.() ?? null,activeAgents:this.children.size || this.run?.tasks.filter(task => task.status === 'running' || task.status === 'paused').length || 0,queuedAgents:this.run?.tasks.filter(task => task.status === 'queued').length ?? 0,...(this.configurationError ? {configurationError:this.configurationError} : {})}
  }
  async setLimits(value: RuntimeLimits): Promise<RuntimeSnapshot> {
    await this.controlsReady
    const limits = validateRuntimeLimits(value), path = join(this.services.userData,'runtime-limits.json')
    const save = this.limitWrites.then(async () => {
      await mkdir(this.services.userData,{recursive:true,mode:0o700})
      await writeFile(path+'.tmp',JSON.stringify(limits),{mode:0o600}); await rename(path+'.tmp',path)
      this.controls.setLimits(limits); this.configurationError = undefined
      this.enforceSpendingLimit(); this.wake()
    })
    this.limitWrites = save.catch(() => undefined)
    await save
    return this.runtime()
  }
  // Only trusted main-process adapters may report cumulative provider costs.
  reportUsage(runId: string, report: RuntimeUsageReport): void {
    this.available(runId); this.controls.reportUsage(report); this.enforceSpendingLimit()
  }
  private enforceSpendingLimit(): void {
    if (this.run && ACTIVE_RUN_STATES.includes(this.run.status) && this.controls.spending().limitReached) {
      this.event('state','Reported spending limit reached. Stopping active work; delayed and unreported charges may still arrive.')
      void this.cancel(this.run.id).catch(error => { if (this.run) { this.run.error = `Spending-limit cleanup failed: ${String(error)}`; this.emit(true) } })
    }
  }
  async recovery(): Promise<RunRecovery[]> { await this.history(); return this.recoveryStore.list() }
  async discardRecovery(id: string): Promise<void> {
    await this.recoveryStore.claim(id)
    try { await this.recoveryStore.resolve(id) } catch (error) { await this.recoveryStore.release(id); throw error }
  }
  async recover(id: string, taskIds: string[], replacements: RunTarget[] = []): Promise<string> {
    if (!Array.isArray(taskIds) || taskIds.length > 24 || taskIds.some(id => typeof id !== 'string') || new Set(taskIds).size !== taskIds.length || !Array.isArray(replacements) || replacements.length > 24 || replacements.some(target => !target || typeof target !== 'object') || new Set(replacements.map(target => target.id)).size !== replacements.length) throw new Error('Choose unique interrupted assignments and current replacement targets to recover.')
    const entry = await this.recoveryStore.claim(id)
    let started = false
    try {
      if (!entry.request) throw new Error(entry.reason ?? 'The saved launch configuration is unavailable.')
      if (entry.processIds === null) throw new Error('Saved agent process identities are unavailable. Inspect existing processes and start a new run manually instead of replaying it.')
      if (entry.liveProcessIds.length) throw new Error(`Saved agent processes are still present (${entry.liveProcessIds.join(', ')}). Stop or inspect them before recovery.`)
      if (taskIds.some(id => !entry.resumableTaskIds.includes(id)) || (entry.resumableTaskIds.length && !taskIds.length)) throw new Error('Choose at least one available interrupted assignment.')
      const tasks = entry.run.tasks.filter(task => task.status === 'completed' || taskIds.includes(task.id))
      if (tasks.some(task => task.dependsOn.some(id => !tasks.some(dependency => dependency.id === id)))) throw new Error('Include the unfinished dependencies of the selected assignments.')
      const request = structuredClone(entry.request)
      request.targets = request.targets.map(target => replacements.find(replacement => replacement.id === target.id) ?? target)
      if (tasks.some(task => taskIds.includes(task.id) && entry.run.targets.find(target => target.id === task.targetId)?.windowId !== undefined && !replacements.some(target => target.id === task.targetId))) throw new Error('Reattach a current app window before recovering its assignments; saved window IDs cannot be reused.')
      if (tasks.length) parsePlan(JSON.stringify({tasks}),request.targets,request.intent)
      const selected = tasks.filter(task => taskIds.includes(task.id))
      if (selected.length) request.prompt = `Recover only these interrupted assignments: ${selected.map(task => task.id).join(', ')}. Inspect existing changes before continuing. Other unfinished assignments from the original run are excluded; do not execute them or report the original mission complete. Original objective for context:\n${request.prompt.slice(0,26000)}`
      const runId = await this.launch(request,tasks.length ? {source:entry.run,tasks,todo:new Set(taskIds)} : undefined)
      started = true
      await this.recoveryStore.resolve(id,runId)
      return runId
    } catch (error) { if (!started) await this.recoveryStore.release(id); throw error }
  }
  private emit(immediate = false): void {
    const publish = () => { this.flushTimer = undefined; if (this.run) this.services.emit(structuredClone(this.run)) }
    if (immediate) { clearTimeout(this.flushTimer); clearTimeout(this.checkpointTimer); this.checkpointTimer = undefined; publish(); if (this.run) void this.persist(this.run) }
    else {
      if (!this.flushTimer) this.flushTimer = setTimeout(publish,100)
      if (!this.checkpointTimer) { this.checkpointTimer = setTimeout(() => { this.checkpointTimer = undefined; if (this.run) void this.persist(this.run) },1000); this.checkpointTimer.unref() }
    }
  }
  private event(type: NonNullable<SwarmRun['events']>[number]['type'], message: string, taskId?: string): void {
    if (this.run) this.run.events = [...(this.run.events ?? []),{at:Date.now(),type,message,taskId}].slice(-400)
  }
  private persist(run: SwarmRun): Promise<void> {
    const snapshot = structuredClone(run)
    const savedRequest = this.request && this.run?.id === run.id ? structuredClone(this.request) : undefined
    const processIds = savedRequest ? [...this.children.keys()].flatMap(child => child.pid ? [child.pid] : []) : undefined
    const launching = this.launchingProcesses > 0
    this.persistence = this.persistence.then(async () => {
      const directory = join(this.services.userData,'runs'), temporary = join(directory,`${run.id}.tmp`)
      try {
        await mkdir(directory,{recursive:true,mode:0o700})
        if (savedRequest && !this.savedRequests.has(snapshot.id)) { await this.recoveryStore.saveRequest(snapshot.id,savedRequest); this.savedRequests.add(snapshot.id) }
        if (processIds) await this.recoveryStore.saveProcesses(snapshot.id,processIds,launching)
        await writeFile(temporary,JSON.stringify(snapshot),{mode:0o600})
        await rename(temporary,join(directory,`${run.id}.json`))
        if (run.persistenceError) { delete run.persistenceError; this.services.emit(structuredClone(run)) }
      } catch (error) {
        run.persistenceError = `Could not save execution history: ${String(error)}`
        this.services.emit(structuredClone(run))
      }
    })
    return this.persistence
  }
  /** Parsed run files keyed by name, reused while the file's modification time is unchanged. */
  private parsedRuns = new Map<string,{time:number;run:SwarmRun}>()
  /** Newest first. `limit`/`offset` page the result; unchanged files are not re-read. */
  async history(page: { limit?: number; offset?: number } = {}): Promise<SwarmRun[]> {
    await this.persistence
    const directory = join(this.services.userData,'runs')
    let names: string[]
    try { names = await readdir(directory) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return this.run ? [structuredClone(this.run)] : []; throw new Error(`Could not load execution history: ${String(error)}`) }
    const reports: {name:string;time:number;size:number}[] = []
    for (const name of names.filter(name => /^[a-f0-9-]{36}\.json$/.test(name))) {
      try { const info = await stat(join(directory,name)); if (info.isFile() && info.size <= 4*1024*1024) reports.push({name,time:info.mtimeMs,size:info.size}) } catch { }
    }
    const runs: SwarmRun[] = []
    for (const report of reports.sort((a,b) => b.time-a.time).slice(0,100)) {
      try {
        const cached = this.parsedRuns.get(report.name)
        const run = cached && cached.time === report.time ? structuredClone(cached.run) : JSON.parse(await readFile(join(directory,report.name),'utf8')) as SwarmRun
        if (!cached || cached.time !== report.time) this.parsedRuns.set(report.name,{time:report.time,run:structuredClone(run)})
        if (!run || run.id+'.json' !== report.name || !Number.isFinite(run.startedAt) || typeof run.prompt !== 'string' || typeof run.summary !== 'string' || !Array.isArray(run.tasks) || !Array.isArray(run.targets) || ![...ACTIVE_RUN_STATES,'completed','failed','cancelled'].includes(run.status)) continue
        if (run.id !== this.run?.id && ACTIVE_RUN_STATES.includes(run.status)) {
          await this.recoveryStore.remember(run)
          const at = Date.now()
          run.status = 'cancelled'; run.endedAt = at; run.error = 'Swarm stopped before this run finished. Review the saved evidence before retrying.'
          for (const task of run.tasks) {
            task.ownsResources = false
            if (['queued','running','paused'].includes(task.status)) { task.status = 'cancelled'; task.endedAt = at; task.error ??= 'Interrupted when Swarm stopped.' }
          }
          run.events = [...(run.events ?? []),{at,type:'state' as const,message:'Interrupted run recovered from saved history; stale resource ownership cleared.'}].slice(-400)
          await this.persist(run)
        } else if (run.id !== this.run?.id && run.tasks.some(task => task.ownsResources)) {
          for (const task of run.tasks) task.ownsResources = false
          await this.persist(run)
        }
        runs.push(run)
      } catch { }
    }
    if (this.run) { const previous = runs.findIndex(run => run.id === this.run!.id); if (previous >= 0) runs.splice(previous,1); runs.push(structuredClone(this.run)) }
    const offset = Math.max(0, Math.floor(page.offset ?? 0)), limit = Math.min(100, Math.max(1, Math.floor(page.limit ?? 100)))
    return runs.sort((a,b) => b.startedAt-a.startedAt).slice(0,100).slice(offset, offset+limit)
  }
  private available(id: string): SwarmRun {
    if (!this.run || this.run.id !== id) throw new Error('Run is unavailable.')
    return this.run
  }
  private wake(): void { for (const resolve of this.waiters) resolve(); this.waiters.clear() }
  private async changed(signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw new Error('Run cancelled')
    await new Promise<void>(resolve => { const done = () => { this.waiters.delete(done); signal.removeEventListener('abort',done); resolve() }; this.waiters.add(done); signal.addEventListener('abort',done,{once:true}) })
  }
  private async checkpoint(signal: AbortSignal, taskId?: string): Promise<void> {
    while (!signal.aborted && (this.pausedStatus || (taskId && this.pausedTasks.has(taskId)))) await this.changed(signal)
    if (signal.aborted) throw new Error('Run cancelled')
  }
  private processSignal(child: ChildProcess, signal: NodeJS.Signals): void {
    if (process.platform === 'win32') throw new Error('Pausing running agents requires Unix process-group support.')
    try { if (child.pid) process.kill(-child.pid,signal) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error }
    const clock = this.clocks.get(child)
    if (!clock) return
    if (signal === 'SIGSTOP' && clock.timer) { clearTimeout(clock.timer); clock.timer = undefined; clock.remaining -= Date.now()-clock.startedAt }
    if (signal === 'SIGCONT' && !clock.timer) { clock.startedAt = Date.now(); clock.timer = setTimeout(clock.expire,Math.max(0,clock.remaining)) }
  }
  pause(id: string, taskId?: string): void {
    const run = this.available(id)
    if (!ACTIVE_RUN_STATES.includes(run.status)) throw new Error('Only active runs can pause.')
    const task = taskId ? run.tasks.find(task => task.id === taskId) : undefined
    if (taskId && (!task || !['queued','running','paused'].includes(task.status))) throw new Error('Only queued or running tasks can pause.')
    for (const [child,owner] of this.children) if (!taskId || owner === taskId) this.processSignal(child,'SIGSTOP')
    if (taskId) this.pausedTasks.add(taskId)
    else if (!this.pausedStatus) { this.pausedStatus = run.status; run.status = 'paused' }
    for (const item of task ? [task] : run.tasks.filter(item => item.status === 'running')) {
      if (item.status !== 'paused') { this.pausedTaskStates.set(item.id,item.status); item.status = 'paused' }
    }
    this.event('state',taskId ? 'Task paused; ownership retained.' : 'Run paused; ownership retained.',taskId); this.emit(true); this.wake()
  }
  resume(id: string, taskId?: string): void {
    const run = this.available(id)
    if (taskId) { if (!this.pausedTasks.delete(taskId)) throw new Error('Task is not paused.') }
    else { if (!this.pausedStatus) throw new Error('Run is not paused.'); run.status = this.pausedStatus; this.pausedStatus = undefined }
    for (const item of run.tasks) if (item.status === 'paused' && !this.pausedStatus && !this.pausedTasks.has(item.id)) { item.status = this.pausedTaskStates.get(item.id) ?? 'queued'; this.pausedTaskStates.delete(item.id) }
    for (const [child,owner] of this.children) if (!this.pausedStatus && (!owner || !this.pausedTasks.has(owner))) this.processSignal(child,'SIGCONT')
    this.event('state',taskId ? 'Task resumed.' : 'Run resumed.',taskId); this.emit(true); this.wake()
  }
  approve(id: string): void {
    const run = this.available(id)
    if (!this.approvalPending) throw new Error('This run is not awaiting plan approval.')
    this.approvalPending = false
    if (this.pausedStatus === 'awaiting_approval') this.pausedStatus = 'running'; else if (run.status === 'awaiting_approval') run.status = 'running'
    this.event('state','Execution plan approved.'); this.emit(true); this.wake()
  }
  private keys(task: RunTask): string[] {
    const target = this.request!.targets.find(target => target.id === task.targetId)!
    const scopes = task.resources?.length ? task.resources.map(path => 'file:'+resourcePath(path,this.request!.cwd)) : ['workspace:'+resourcePath('.',this.request!.cwd)]
    return [...new Set(['target:'+target.id,...scopes,...(this.services.resources?.(target) ?? (target.windowId === undefined ? [] : ['native-window:'+target.windowId]))])]
  }
  retry(id: string, taskId: string): void {
    const run = this.available(id), task = run.tasks.find(task => task.id === taskId)
    if (!task || !['failed','queued'].includes(task.status) || !['failed',...ACTIVE_RUN_STATES].includes(run.status)) throw new Error('Only failed or queued assignments can retry.')
    if (run.status === 'failed' && this.finishing) throw new Error('The previous attempt is still stopping. Try again shortly.')
    task.status = 'queued'; task.error = undefined; task.endedAt = undefined; task.result = undefined
    this.retryLimits.set(task.id,task.attempts+this.request!.retries+1)
    for (const dependent of run.tasks) if (dependent.status === 'failed' && dependent.error === 'A dependency failed.') { dependent.status = 'queued'; dependent.error = undefined; dependent.endedAt = undefined }
    this.event('retry','Retry requested; prior attempts preserved.',task.id); this.emit(true); this.wake()
    if (run.status === 'failed') { run.status = 'running'; run.error = undefined; run.endedAt = undefined; run.result = undefined; this.begin(true) }
  }
  reassign(id: string, taskId: string, targetId: string): void {
    const run = this.available(id), task = run.tasks.find(task => task.id === taskId), target = run.targets.find(target => target.id === targetId)
    if (!task || !target || !['failed','queued'].includes(task.status) || (isReadOnlyRole(task.role) && target.windowId !== undefined)) throw new Error('Choose an available target for a failed or queued task.')
    if (task.ownsResources) throw new Error('Recover the retained resource cleanup with Retry before reassigning this task.')
    if (run.status === 'failed' && this.finishing) throw new Error('The previous attempt is still stopping. Try again shortly.')
    const keys = this.keys({...task,targetId})
    task.targetId = targetId; task.resourceKeys = keys; this.event('ownership',`Assignment moved to ${target.name}.`,task.id)
    this.retry(id,taskId)
  }
  private begin(reusePlan = false): void {
    this.controller = new AbortController(); this.finishing = true
    this.flow = this.runFlow(this.request!,this.controller.signal,reusePlan).finally(() => { this.finishing = false; this.wake() })
  }
  async start(request: RunRequest): Promise<string> { return this.launch(request) }
  private async launch(request: RunRequest, restored?: {source: SwarmRun; tasks: RunTask[]; todo: Set<string>}): Promise<string> {
    await this.controlsReady
    if (this.configurationError) throw new Error(this.configurationError+' Review and save runtime limits before starting another run.')
    if (this.finishing) throw new Error('The previous run is still stopping. Try again shortly.')
    if (this.run && ACTIVE_RUN_STATES.includes(this.run.status)) throw new Error('Stop the active run before starting another.')
    if (this.run?.tasks.some(task => task.ownsResources)) throw new Error('Recover retained native resource cleanup before starting another run.')
    if (!request || typeof request.prompt !== 'string' || !request.prompt.trim() || request.prompt.length > 32000 || typeof request.cwd !== 'string' || !Array.isArray(request.targets) || !request.targets.length || request.targets.length > 24 || !['codex','claude','gemini','qwen','opencode'].includes(request.coordinator) || !Array.isArray(request.skillIds) || request.skillIds.some(id => typeof id !== 'string') || request.skillIds.length > 100 || !Number.isInteger(request.concurrency) || request.concurrency < 1 || request.concurrency > 8 || !Number.isInteger(request.retries) || request.retries < 0 || request.retries > 2 || !Number.isFinite(request.timeoutMinutes) || request.timeoutMinutes < 1 || request.timeoutMinutes > 120) throw new Error('Invalid orchestration request.')
    if (request.intent !== undefined && !['plan','fix','review','build','ship'].includes(request.intent)) throw new Error('Invalid mission intent.')
    if (request.reviewPlan !== undefined && typeof request.reviewPlan !== 'boolean') throw new Error('Invalid plan review selection.')
    if (request.model !== undefined && (typeof request.model !== 'string' || request.model.length > 200)) throw new Error('Invalid coordinator model.')
    if (request.effort !== undefined && !isEffortChoice(request.effort)) throw new Error('Invalid effort level.')
    if (request.providerIds !== null && (!Array.isArray(request.providerIds) || request.providerIds.some(id => typeof id !== 'string'))) throw new Error('Invalid provider selection.')
    if (request.targets.some(target => !target || typeof target !== 'object')) throw new Error('Invalid orchestration target.')
    if (new Set(request.targets.map(item => item.id)).size !== request.targets.length) throw new Error('Each target needs a unique id.')
    for (const target of request.targets) {
      if (typeof target.id !== 'string' || typeof target.name !== 'string' || target.name.length > 160 || (target.windowId !== undefined ? !Number.isInteger(target.windowId) || target.windowId < 1 : !AUTOMATED_HARNESSES.some(harness => harness === target.harness))) throw new Error('Invalid orchestration target.')
      if (target.model !== undefined && (typeof target.model !== 'string' || target.model.length > 200)) throw new Error('Invalid target model.')
      if (target.windowId === undefined) runnerArguments(target.harness!, '', false, target.model, '', target.args)
    }
    if (!this.services.execute) {
      const executableTargets = request.targets.filter(target => target.windowId === undefined && (!restored || restored.tasks.some(task => task.targetId === target.id && restored.todo.has(task.id))))
      for (const target of [{harness:request.coordinator,model:request.model},...executableTargets]) {
        const invocation = runnerArguments(target.harness!, '',false,target.model,'','args' in target ? target.args : undefined)
        if (!which(invocation.command,process.env,process.platform)) throw new Error(`${invocation.command} is not installed on PATH.`)
      }
    }
    if (request.targets.some(target => target.windowId !== undefined) && !['codex','opencode'].includes(request.coordinator)) throw new Error('Choose Codex or OpenCode as coordinator for screenshot-based app assignments.')
    this.request = structuredClone(request); this.pausedStatus = undefined; this.pausedTasks.clear(); this.pausedTaskStates.clear(); this.approvalPending = false; this.retryLimits.clear()
    this.run = { id:randomUUID(), prompt:request.prompt.trim(), cwd:request.cwd, intent:request.intent ?? 'build', status:'planning', tasks:[], targets:structuredClone(request.targets), summary:'', startedAt:Date.now(),events:[] }
    this.controls.resetUsage()
    if (restored) {
      this.run.tasks = structuredClone(restored.tasks).map(task => {
        task.ownsResources = false
        if (restored.todo.has(task.id)) { task.status = 'queued'; task.error = 'Interrupted prior attempt. Inspect the saved output and existing effects before continuing.'; task.endedAt = undefined; task.result = undefined }
        task.resourceKeys = this.keys(task); this.retryLimits.set(task.id,task.attempts+request.retries+1)
        return task
      })
      this.run.steering = restored.source.steering
      this.approvalPending = request.reviewPlan === true || request.intent === 'ship' || this.run.tasks.some(task => task.requiresApproval && task.status !== 'completed')
      this.run.status = this.approvalPending ? 'awaiting_approval' : 'running'
      this.event('state',`Recovery explicitly requested from ${restored.source.id}; saved evidence retained. Native ownership starts unclaimed.`)
    } else this.event('state','Run started; coordinator planning.')
    this.finishing = true
    try { await this.services.beginReview?.(request.cwd,this.run.id); if (this.run.status === 'cancelled') throw new Error('Run cancelled before the change-review baseline finished.') }
    catch (error) { this.finishing = false; if (this.run.status !== 'cancelled') this.run.status = 'failed'; this.run.endedAt = Date.now(); this.run.error = `Could not capture the change-review baseline: ${String(error)}`; this.event('error',this.run.error); this.emit(true); throw error }
    this.emit(true)
    this.begin(Boolean(restored))
    return this.run.id
  }
  steer(id: string, prompt: string): void {
    if (!this.run || this.run.id !== id || !ACTIVE_RUN_STATES.includes(this.run.status)) throw new Error('No active run is available to steer.')
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000) throw new Error('Steering prompt must be 1–8000 characters.')
    this.run.steering = [...(this.run.steering ?? []),prompt.trim()].slice(-20)
    this.emit(true)
  }
  cancel(id: string): Promise<void> {
    if (!this.run || this.run.id !== id) throw new Error('Run is unavailable.')
    this.controller?.abort()
    for (const child of this.children.keys()) this.kill(child)
    if (ACTIVE_RUN_STATES.includes(this.run.status)) this.run.status = 'cancelled'
    for (const task of this.run.tasks) if (['queued','running','paused'].includes(task.status)) { task.status = 'cancelled'; task.endedAt = Date.now() }
    this.approvalPending = false; this.pausedStatus = undefined; this.pausedTasks.clear(); this.pausedTaskStates.clear(); this.wake()
    this.event('state','Cancellation requested; waiting for active work to stop.')
    this.emit(true)
    return this.flow.then(async () => { await this.releaseRetained(); await this.persistence })
  }
  private async releaseRetained(): Promise<void> {
    const run = this.run
    if (!run) return
    const errors: string[] = []
    for (const task of run.tasks.filter(task => task.ownsResources)) {
      const owner = `run:${run.id}:task:${task.id}`
      try { await this.services.release?.(owner); task.ownsResources = false; this.event('ownership',`Retained resources released by ${owner}.`,task.id) }
      catch (error) { task.error = `Native ownership cleanup failed: ${String(error)}`; errors.push(task.error); this.event('error',task.error,task.id) }
    }
    if (errors.length) run.error = errors.join('; ')
    if (run.tasks.length) this.emit(true)
    await this.persistence
    if (errors.length) throw new Error(errors.join('; '))
  }
  private kill(child: ChildProcess): void {
    // Windows has no process groups: taskkill /T walks the tree instead.
    if (process.platform === 'win32' && child.pid) { execFile('taskkill', treeKillArgs(child.pid), { windowsHide: true }, error => { if (error) try { child.kill() } catch { } }); return }
    const escalation = setTimeout(() => { try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid,'SIGKILL'); else child.kill('SIGKILL') } catch { } },1500)
    escalation.unref(); child.once('close',() => clearTimeout(escalation))
    try { if (process.platform !== 'win32' && child.pid) { process.kill(-child.pid,'SIGCONT'); process.kill(-child.pid,'SIGTERM') } else child.kill() } catch { }
  }
  private async execute(target: RunTarget, prompt: string, readOnly: boolean, signal: AbortSignal, output: (text: string) => void, request: RunRequest, image = '', taskId?: string): Promise<string> {
    await this.checkpoint(signal,taskId)
    if (this.controls.spending().limitReached) throw new Error('Reported spending limit reached. Raise or remove the limit before continuing.')
    signal.throwIfAborted()
    if (this.services.execute) return this.services.execute(target,prompt,readOnly,signal,output,request,image)
    const invocation = runnerArguments(target.harness!,prompt,readOnly,target.model,image,target.args)
    const binary = which(invocation.command, process.env, process.platform)
    if (!binary) throw new Error(`${invocation.command} is not installed on PATH.`)
    const savedEnv = this.services.environment(request.providerIds)
    const phase: EffortPhase = target.id === 'coordinator' ? (readOnly ? 'plan' : 'integrate') : this.run?.tasks.find(task => task.id === taskId)?.role ?? (readOnly ? 'scout' : 'builder')
    const env = { ...process.env,...savedEnv }
    Object.assign(env, claudeEnvironment(target.harness, request.effort, phase, env))
    delete env.ELECTRON_RUN_AS_NODE
    const secrets = [...new Set(Object.entries(env).flatMap(([name,value]) => typeof value === 'string' && value.length > 0 && /(?:^|_)(?:API_KEY|KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?)(?:_|$)/i.test(name) ? [value] : []))].sort((a,b) => b.length-a.length)
    const redact = (text: string) => secrets.reduce((safe,value) => safe.replaceAll(value,'[redacted]'),text)
    const retainedLength = Math.max(0,...secrets.map(value => value.length-1))
    // Persist uncertainty before spawn, so a crash cannot make an unrecorded child safe to replay.
    this.launchingProcesses++
    try { await this.persist(this.run!); if (this.run?.persistenceError) throw new Error('Cannot launch an agent without a durable process record. '+this.run.persistenceError); signal.throwIfAborted() }
    finally { this.launchingProcesses-- }
    return new Promise((resolve,reject) => {
      const launch = launchCommand(binary,invocation.args,env)
      const child = spawn(launch.command,launch.args,{ cwd:request.cwd, env, detached:process.platform !== 'win32', stdio:['ignore','pipe','pipe'], windowsHide:true })
      this.children.set(child,taskId)
      void this.persist(this.run!)
      output(`Starting ${target.harness} ${readOnly ? 'inspection' : 'assignment'}…\n`)
      let stdout = '', stderr = '', ended = false
      const pending = {stdout:'',stderr:''}
      const consume = (stream:'stdout'|'stderr',chunk = '',flush = false) => {
        pending[stream] = redact(pending[stream]+chunk)
        const length = flush ? pending[stream].length : Math.max(0,pending[stream].length-retainedLength)
        const text = pending[stream].slice(0,length); pending[stream] = pending[stream].slice(length)
        if (stream === 'stdout') stdout = (stdout+text).slice(-128000); else stderr = (stderr+text).slice(-8000)
        if (text) output(text)
      }
      let stopError: Error | undefined
      let claudeFailure: Error | undefined, claudeRateLimited = false, claudeUsedTools = false
      let claudeBuffer = '', claudeResult: string | undefined
      const readClaude = (chunk: string, flush = false) => {
        try {
          claudeBuffer += chunk
          if (claudeBuffer.length > 1024 * 1024) throw new Error('Claude stream message exceeded the size limit.')
          const lines = claudeBuffer.split('\n'); claudeBuffer = flush ? '' : lines.pop()!
          for (const line of lines) {
            if (!line.trim()) continue
            const message = claudeMessage(line)
            if (message.rateLimited !== undefined) claudeRateLimited = message.rateLimited
            claudeUsedTools ||= message.usedTools === true
            if (message.output) consume('stdout', message.output)
            if (message.result !== undefined) claudeResult = redact(message.result)
            if (message.error) stopError = claudeFailure = Object.assign(new Error(redact(message.error)), { retryable: false })
          }
        } catch { stopError = Object.assign(new Error('Claude returned malformed or oversized stream output. Check its CLI installation.'), { retryable: false }); this.kill(child) }
      }
      const stop = () => { stopError = new Error('Run cancelled'); this.kill(child) }
      const clock = {remaining:request.timeoutMinutes*60000,startedAt:Date.now(),timer:undefined as ReturnType<typeof setTimeout> | undefined,expire:() => { stopError = Object.assign(new Error('Agent timed out. Inspect its account or permission settings.'),{retryable:readOnly}); this.kill(child) }}
      clock.timer = setTimeout(clock.expire,clock.remaining); this.clocks.set(child,clock)
      const finish = (error?: Error) => {
        if (ended) return; ended = true
        consume('stdout','',true); consume('stderr','',true)
        clearTimeout(clock.timer); this.clocks.delete(child); signal.removeEventListener('abort',stop); this.children.delete(child)
        void this.persist(this.run!)
        error ? reject(error) : resolve(claudeResult ?? stdout.trim())
      }
      signal.addEventListener('abort',stop,{ once:true })
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
      child.stdout.on('data',chunk => target.harness === 'claude' ? readClaude(String(chunk)) : consume('stdout',String(chunk)))
      child.stderr.on('data',chunk => consume('stderr',String(chunk)))
      child.on('error',error => finish(error))
      child.on('close',code => {
        if (target.harness === 'claude') readClaude('',true)
        if (stopError && stopError === claudeFailure && claudeRateLimited && !claudeUsedTools) Object.assign(stopError,{unavailable:true})
        consume('stderr','',true)
        const diagnostic = stderr.split('\n').filter(line => /^(ERROR:|Error:)/i.test(line)).join('\n') || stderr || stdout
        finish(stopError ?? (code !== 0 ? Object.assign(new Error(`Agent exited ${code}: ${diagnostic.slice(-2000)}`),{retryable:readOnly}) : target.harness === 'claude' && claudeResult === undefined ? new Error('Claude exited without a final result. Inspect its CLI connection and permissions.') : undefined))
      })
    })
  }
  private async desktopTask(target: RunTarget, prompt: string, request: RunRequest, signal: AbortSignal, output: (text: string) => void, taskId: string, owner: string): Promise<string> {
    const directory = join(this.services.userData,'runs',this.run!.id)
    await mkdir(directory,{ recursive:true,mode:0o700 })
    const image = join(directory,`${randomUUID()}.png`)
    const history: string[] = []; let actionsDispatched = 0, failure: unknown
    const held = new Map<number,{x:number;y:number}>()
    try {
      for (let step = 0; step < 40; step++) {
        await this.checkpoint(signal,taskId)
        signal.throwIfAborted()
        await writeFile(image,await this.services.screenshot(target.windowId!),{mode:0o600})
        const instruction = `Control only the pictured desktop application to complete this task: ${prompt}\nRead the screenshot at ${image}. Return ONLY JSON: {"done":boolean,"summary":string,"actions":[{"kind":"pointer","x":0.5,"y":0.5,"phase":"down"},{"kind":"pointer","x":0.5,"y":0.5,"phase":"up"},{"kind":"text","text":"..."},{"kind":"key","key":"Enter","modifiers":[]}]}. Coordinates are normalized 0..1. At most 4 actions per step. Do not use shell commands or edit files to control this app. Never send messages, make purchases, delete files, or publish changes; if needed return done:false with no actions explaining the required user action. Previous steps: ${history.slice(-6).join('\n')}`
        const result = await this.execute({ id:'desktop-controller', name:'Desktop controller', harness:request.coordinator, model:request.model },instruction,true,signal,() => undefined,request,image,taskId)
        const json = JSON.parse(result.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''))
        if (typeof json.done !== 'boolean' || typeof json.summary !== 'string' || json.summary.length > 8000 || !Array.isArray(json.actions) || json.actions.length > 4 || json.actions.some((action:unknown) => !action || typeof action !== 'object')) throw new Error('Desktop controller returned invalid actions.')
        output(`Step ${step+1}: ${json.summary}\n`); history.push(json.summary)
        if (json.done === true) return json.summary+'\nTASK_RESULT: '+JSON.stringify({outcome:'completed',files:[],evidence:[`Controller observed ${history.length} app frames and reported completion after ${actionsDispatched} dispatched actions.`,json.summary],tests:[],limitations:['Native outcome is based on observed application frames; no automated acceptance tests were reported.'],remainingWork:[]})
        if (!json.actions.length) throw new Error(json.summary || 'Desktop task needs user attention.')
        for (const action of json.actions) {
          await this.checkpoint(signal,taskId)
          signal.throwIfAborted()
          const button = action.button ?? 0
          if (action.kind === 'pointer' && Number.isFinite(action.x) && Number.isFinite(action.y)) {
            for (const key of held.keys()) held.set(key,{x:action.x,y:action.y})
            if (action.phase === 'down') held.set(button,{x:action.x,y:action.y})
          }
          actionsDispatched++; await this.services.input({ ...action,windowId:target.windowId },owner)
          if (action.kind === 'pointer' && action.phase === 'up') held.delete(button)
        }
        await new Promise(resolve => setTimeout(resolve,500))
      }
      throw new Error('Desktop task reached its 40-step limit. Review the app before continuing.')
    } catch (error) { failure = error; throw error }
    finally {
      const errors: string[] = []
      for (const [button,position] of held) {
        try { await this.services.input({kind:'pointer',phase:'up',button,...position,windowId:target.windowId},owner) } catch (error) { errors.push(String(error)) }
      }
      await rm(image,{ force:true }).catch(() => undefined)
      if (errors.length) throw new Error(`${failure ? String(failure)+' ' : ''}Native pointer release failed: ${errors.join('; ')}. Check the application before continuing.`)
    }
  }
  private async runFlow(request: RunRequest, signal: AbortSignal, reusePlan = false): Promise<void> {
    const run = this.run!
    const active = new Map<string,Promise<void>>()
    try {
      const skills = await this.services.skills(request.skillIds,request.cwd)
      const coordinator: RunTarget = { id:'coordinator', name:'Coordinator', harness:request.coordinator, model:request.model }
      const missionIntent: RunIntent = request.intent ?? 'build'
      // No stated intent: the coordinator reads the request and chooses the kind of work itself.
      const decides = request.intent === undefined
      const missionDirective = decides ? 'MISSION INTENT: YOU DECIDE. Read the request and choose what it needs. A question, an explanation, a plan or a review is inspection only: assign scout or planner tasks and never modify files. A change to make is implementation: assign builder or debugger tasks, and add a reviewer only to gate that work.' : missionIntent === 'plan' ? 'MISSION INTENT: PLAN ONLY. Assign planner and scout reconnaissance tasks; never assign implementation. The final controller must provide a prioritized plan without modifying files.' : missionIntent === 'review' ? 'MISSION INTENT: REVIEW ONLY. Assign reviewer and scout inspection tasks; never assign fixes. The final controller must report findings only without modifying files.' : missionIntent === 'fix' ? 'MISSION INTENT: DEBUG AND FIX. Prioritize a debugger to reproduce and repair the described defect with regression verification.' : missionIntent === 'ship' ? 'MISSION INTENT: SHIP END-TO-END. Implement, independently review, and verify the requested outcome; summarize readiness and caveats.' : 'MISSION INTENT: BUILD. Implement the requested outcome and verify it.'
      if (!reusePlan) {
        const planPrompt = `${missionDirective}\nAct as the controller for this master task and delegate to the available worker roles: ${run.prompt}\nAvailable targets: ${JSON.stringify(request.targets.map(target => ({id:target.id,name:target.name,harness:target.harness,model:target.model,windowId:target.windowId,roles:target.windowId === undefined && COORDINATORS.some(command => command === target.harness) ? WORKER_ROLES : ['builder','debugger']})))}. Assign roles only from each target's supported roles. Assign concrete, non-overlapping scopes; declare resources as exact project-relative file or directory paths, with no wildcards. Omitted resources claim the whole workspace. Dependencies must finish before dependent tasks start. Set requiresApproval:true for destructive, irreversible, sensitive, or externally consequential tasks (data deletion, credential/security changes, purchases, publishing, deployment, or sending messages). Routine reversible local edits do not require approval. Select each task's role from ${WORKER_ROLES.join(', ')}. Use planner for scoped decomposition, builder for implementation, debugger for investigating/fixing failures, reviewer for independent checks, and scout for read-only reconnaissance. ${missionIntent === 'plan' ? 'Use planner/scout tasks only.' : missionIntent === 'review' ? 'Use reviewer/scout tasks only.' : 'For non-trivial implementation, include a reviewer task that depends on the implementation.'} Desktop targets can interact only with their pictured application. Return ONLY JSON {"tasks":[{"id":"task-1","title":"...","role":"planner|builder|debugger|reviewer|scout","targetId":"one available target id","prompt":"specific task and acceptance criteria","resources":["src/example.ts"],"requiresApproval":false,"priority":3,"dependsOn":[]}]}. Include at least one task, at most 24. Use the fewest tasks that cover the work: give each target one substantial, self-contained scope rather than a string of small steps, and add a scout only when a builder could not find what it needs itself. Priority is 1 (lowest) to 5 (highest); use higher priority for blocking/critical-path work. The coordinator remains controller and handles integration and independent verification after workers finish.\n${skills}`
        let correction = ''
        for (let attempt = 0; ; attempt++) {
          const plan = await this.execute(coordinator,planPrompt+correction,true,signal,text => { run.summary = (run.summary+text).slice(-20000); this.emit() },request)
          await this.checkpoint(signal)
          signal.throwIfAborted()
          try {
            const tasks = parsePlan(plan,request.targets,missionIntent)
            for (const task of tasks) task.resourceKeys = this.keys(task)
            run.tasks = tasks
            break
          } catch (error) {
            if (attempt >= request.retries) throw error
            correction = `\nYour previous plan was rejected: ${String(error)}. Return a corrected JSON plan using only the available target IDs, supported roles, valid dependencies and project-relative resources.\nRejected plan:\n${plan.slice(-24000)}`
            run.summary = ''; this.event('retry',correction.trim()); this.emit(true)
          }
        }
        if (decides && run.tasks.every(task => isReadOnlyRole(task.role))) {
          run.intent = run.tasks.some(task => task.role === 'reviewer') ? 'review' : 'plan'
        }
        for (const task of run.tasks) this.retryLimits.set(task.id,request.retries+1)
        run.summary = ''; this.approvalPending = request.reviewPlan === true || missionIntent === 'ship' || run.tasks.some(task => task.requiresApproval)
        run.status = this.approvalPending ? 'awaiting_approval' : 'running'
        this.event('state',this.approvalPending ? 'Execution plan ready for approval.' : 'Execution plan ready; assignments queued.'); this.emit(true)
      }
      while (this.approvalPending && !signal.aborted) await this.changed(signal)
      await this.checkpoint(signal)
      const launch = (task: RunTask) => {
        const retained = task.ownsResources === true
        task.status = 'running'; task.attempts++; task.startedAt = Date.now(); task.endedAt = undefined
        const attempt = {attempt:task.attempts,startedAt:task.startedAt,targetId:task.targetId,endedAt:undefined as number | undefined,error:undefined as string | undefined,outcome:undefined as string | undefined}
        task.attemptsHistory = [...(task.attemptsHistory ?? []),attempt]
        const target = request.targets.find(item => item.id === task.targetId)!
        const owner = `run:${run.id}:task:${task.id}`
        const context = task.dependsOn.map(id => { const previous = run.tasks.find(item => item.id === id)!; return `${previous.title}: ${JSON.stringify(previous.result)}\n${previous.output.slice(-6000)}` }).join('\n')
        const steering = run.steering?.map(item => `- ${item}`).join('\n') ?? ''
        const prompt = `Master task: ${run.prompt}\nYour assigned role: ${task.role.toUpperCase()}. ${ROLE_GUIDANCE[task.role]}\nYour assigned scope: ${task.prompt}\nOwned resources: ${task.resources?.length ? task.resources.join(', ') : 'whole workspace'}\nDependencies: ${context}\n${steering ? `Controller steering for this run:\n${steering}\n` : ''}${task.error ? `Previous attempt failed: ${task.error}. Inspect existing effects before retrying.` : ''}\nWork only within your assigned scope, and do the work yourself: start sub-agents only for clearly independent parallel work. Do not commit, publish, deploy, or message people.\n${task.role === 'reviewer' ? 'Review only; do not edit. Begin your final response with exactly REVIEW: PASS when the assigned acceptance checks pass, or REVIEW: BLOCK followed by specific blocking findings.' : ''}\n${RESULT_INSTRUCTION}\n${skills}`
        const output = (text: string) => { task.output = (task.output+text).slice(-64000); this.emit() }
        const readOnly = isReadOnlyRole(task.role)
        let claimed = retained && target.windowId !== undefined
        task.ownsResources = true
        this.event('ownership',`Resources acquired by ${owner}: ${(task.resourceKeys ?? []).join(', ')}`,task.id); this.emit(true)
        const promise = Promise.resolve().then(async () => {
          await this.checkpoint(signal,task.id)
          signal.throwIfAborted()
          if (claimed) { await this.services.release?.(owner); claimed = false }
          if (target.windowId !== undefined) { this.services.claim?.(target.windowId,owner); claimed = true }
          const result = target.windowId !== undefined ? await this.desktopTask(target,prompt,request,signal,output,task.id,owner) : await this.execute(target,prompt,readOnly,signal,output,request,'',task.id)
          await this.checkpoint(signal,task.id)
          signal.throwIfAborted()
          if (result.trim() && !task.output.includes(result)) task.output = (task.output+'\n'+result).trim().slice(-64000)
          const report = result.trim() || task.output
          task.result = taskResult(report)
          // Legacy read-only findings may be plain text; explicit blockers never unlock dependencies.
          if (task.result.outcome === 'blocked' || task.result.remainingWork.length || ((!readOnly || report.includes('TASK_RESULT:')) && task.result.outcome !== 'completed')) throw Object.assign(new Error('Assignment is unverified or blocked. Return TASK_RESULT with actual acceptance evidence and remaining work before completing.'),{retryable:false})
          if (task.role === 'reviewer' && !reviewPassed(report)) throw Object.assign(new Error(`Review gate blocked integration (${task.title}): reviewer did not finish with REVIEW: PASS.`),{retryable:false})
          if (!readOnly && task.resources?.length && task.result.files.some(path => !task.resources!.some(scope => { const owned = resourcePath(scope,request.cwd), changed = resourcePath(path,request.cwd); return owned === changed || changed.startsWith(owned+sep) }))) throw Object.assign(new Error('The reported changed files exceed the assigned resource ownership. Review the changes before continuing.'),{retryable:false})
          task.status = 'completed'; task.error = undefined
        }).catch(error => {
          task.error = String(error)
          const replacement = !signal.aborted && target.windowId === undefined && error?.unavailable === true && task.attempts < (this.retryLimits.get(task.id) ?? 1)
            ? request.targets.find(candidate => candidate.windowId === undefined && candidate.harness !== target.harness && !task.attemptsHistory?.some(previous => previous.targetId === candidate.id) && (!readOnly || COORDINATORS.some(harness => harness === candidate.harness)))
            : undefined
          const safeRetry = target.windowId === undefined && ((error as {retryable?:boolean}).retryable === true || (readOnly && (error as {retryable?:boolean}).retryable !== false))
          if (replacement) {
            task.targetId = replacement.id; task.resourceKeys = this.keys(task)
            this.event('retry',`${target.name} is unavailable before tool execution; reassigned to ${replacement.name}.`,task.id)
          }
          task.status = signal.aborted ? 'cancelled' : replacement || safeRetry && task.attempts < (this.retryLimits.get(task.id) ?? 1) ? 'queued' : 'failed'
          this.event(task.status === 'queued' ? 'retry' : 'error',task.error,task.id)
        }).finally(async () => {
          task.endedAt = Date.now(); attempt.endedAt = task.endedAt; attempt.error = task.error; attempt.outcome = task.status
          let released = true
          if (claimed) try { await this.services.release?.(owner) } catch (error) { released = false; task.error = `Native ownership cleanup failed: ${String(error)}`; task.status = signal.aborted ? 'cancelled' : 'failed'; attempt.error = task.error; attempt.outcome = task.status; this.event('error',task.error,task.id) }
          this.pausedTasks.delete(task.id); this.pausedTaskStates.delete(task.id)
          if (released) task.ownsResources = false
          active.delete(task.id); this.event('ownership',released ? `Resources released by ${owner}.` : `Native ownership retained for ${owner}; cleanup needs attention.`,task.id); this.emit(true); this.wake()
        })
        active.set(task.id,promise)
      }
      while (!signal.aborted) {
        await this.checkpoint(signal)
        signal.throwIfAborted()
        for (const task of run.tasks.filter(item => item.status === 'queued').sort((a,b) => (b.priority ?? 0) - (a.priority ?? 0))) {
          if (task.dependsOn.some(id => ['failed','cancelled'].includes(run.tasks.find(item => item.id === id)!.status))) { task.status = 'failed'; task.error = 'A dependency failed.'; task.endedAt = Date.now(); this.event('error',task.error,task.id); this.emit(true); continue }
          if (active.size >= Math.min(request.concurrency,this.controls.getLimits().maxConcurrentAgents) || run.tasks.some(other => other.id !== task.id && other.ownsResources && conflicts(task,other))) continue
          if (task.dependsOn.every(id => run.tasks.find(item => item.id === id)!.status === 'completed')) launch(task)
        }
        if (!active.size) {
          if (run.tasks.some(task => task.status === 'queued' && task.dependsOn.some(id => run.tasks.find(item => item.id === id)?.status === 'failed'))) continue
          if (run.tasks.some(task => task.status === 'paused')) { await this.changed(signal); continue }
          break
        }
        await Promise.race(active.values())
      }
      await this.checkpoint(signal)
      if (run.tasks.some(item => item.status !== 'completed')) throw new Error(`Some assignments failed. ${run.tasks.find(task => task.error && task.error !== 'A dependency failed.')?.error ?? 'Review the task outputs before starting another run.'}`)
      run.status = 'reviewing'; this.event('state','Workers finished; controller verifying outcomes.'); this.emit(true)
      const reviewerTasks = missionIntent === 'plan' || missionIntent === 'review' ? [] : run.tasks.filter(task => task.role === 'reviewer')
      const blockedReview = reviewerTasks.find(task => !reviewPassed(task.output) || task.error)
      if (blockedReview) throw new Error(`Review gate blocked integration (${blockedReview.title}): ${blockedReview.error ?? (blockedReview.output.slice(-2000) || 'Reviewer did not return REVIEW: PASS.')}`)
      const finalIntent = run.intent ?? missionIntent
      const readOnlyMission = finalIntent === 'plan' || finalIntent === 'review'
      run.summary = await this.execute(coordinator,`You are the controller for a ${finalIntent.toUpperCase()} mission. ${readOnlyMission ? 'Do not modify files; synthesize the worker findings into a plan or review report only.' : 'Integrate this swarm end-to-end and independently verify the actual acceptance criteria; worker exit codes and self-reports are insufficient.'} Master task: ${run.prompt}\nWorker roles and reports: ${JSON.stringify(run.tasks.map(item => ({role:item.role,title:item.title,result:item.result,report:item.output.slice(-12000)})))}\n${readOnlyMission ? 'Synthesize the worker reports without editing files.' : 'Inspect actual changes and application outcomes, resolve integration issues, implement remaining work, and run appropriate verification. Native interaction is available only through assigned native tasks; report unverified if you cannot independently confirm a native outcome from available evidence.'} Address controller steering: ${(run.steering ?? []).join('\n')}\nDo not commit, publish, deploy, or message people. Report actual verification and unresolved issues. ${RESULT_INSTRUCTION}\n${skills}`,readOnlyMission,signal,text => { run.summary = (run.summary+text).slice(-64000); this.emit() },request)
      await this.checkpoint(signal)
      run.result = taskResult(run.summary)
      if (run.result.outcome === 'blocked' || run.result.remainingWork.length || ((!readOnlyMission || run.summary.includes('TASK_RESULT:')) && run.result.outcome !== 'completed')) throw new Error('Controller verification is unverified or blocked. Inspect its report and provide actual acceptance evidence before completing the mission.')
      run.status = 'completed'
    } catch (error) { run.status = signal.aborted ? 'cancelled' : 'failed'; run.error = String(error) }
    finally {
      await Promise.allSettled(active.values())
      run.endedAt = Date.now(); this.event(run.status === 'failed' ? 'error' : 'state',run.error ?? `Run ${run.status}.`)
      await this.persist(run)
      this.emit(true)
    }
  }
  async dispose(): Promise<void> {
    try {
      if (this.run && ACTIVE_RUN_STATES.includes(this.run.status)) await this.cancel(this.run.id)
      else { this.controller?.abort(); this.wake(); for (const child of this.children.keys()) this.kill(child); await this.flow; await this.releaseRetained(); await this.persistence }
    } finally { clearTimeout(this.flushTimer); clearTimeout(this.checkpointTimer) }
  }
}
