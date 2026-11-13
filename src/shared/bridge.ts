import type { DiagnosticSelection } from '../main/diagnostic-selection'
import type { RuntimeLimits, RuntimeSnapshot } from '../main/runtime-controls'
import type { RunRecovery } from '../main/run-recovery'
import type { ChangeReviewReport, ReviewAction } from '../main/change-review'
import type { ProviderDiagnostic, ConnectionResult, ConnectionRequest } from '../main/provider-diagnostics'
export interface SpawnRequest {
  id: string
  enabledProviderIds?: string[] | null
  shell?: string
  cwd?: string
  env?: Record<string, string>
  args?: string[]
  /** A program to start in the shell straight away, instead of typing it at a prompt. */
  command?: string
  cols?: number
  rows?: number
  worktree?: boolean
}
export interface PtyData { id: string; data: string }
export interface PtyExit { id: string; exitCode: number; signal?: number }
export interface SessionInfo { id: string; pid: number; shell: string; cwd: string; /** True when the shell was started running the requested command, so nothing needs typing. */ launched?: boolean }
/**
 * A model provider this machine can already reach. Note what is NOT here: the
 * key itself. Discovery reports the name, the kind, where it was found and a
 * four-character fingerprint, and that is all the renderer is allowed to see.
 */
export type ProviderKind = 'subscription' | 'api-key' | 'local'
export interface ProviderRecord {
  id: string
  name: string
  kind: ProviderKind
  /** Where it was found, in words the user can act on. */
  detail: string
  /** The environment variable the agent CLIs read. Empty for a local server. */
  env: string
  /** Never the secret: length and last four characters at most. */
  fingerprint: string
  /** Agent CLIs this provider can drive. */
  agents: string[]
  baseUrl?: string
  /** True only for providers the user added by hand. */
  saved: boolean
}
export interface AgentCli { command: string; label: string; path: string }
export interface ProviderScan { providers: ProviderRecord[]; agents: AgentCli[]; scannedAt: number }
export interface NativeAppRecord { id: string; name: string; path: string; installed: boolean; source: 'featured' | 'installed' | 'added'; icon?: string }
export interface NativeWindow { id: string; windowId: number; pid: number; title: string; appName: string; appPath: string; icon?: string; preview?: string; x?: number; y?: number; width?: number; height?: number }
export interface NativeInput { windowId: number; kind: 'pointer' | 'scroll' | 'key' | 'text' | 'menu'; path?: number[]; x?: number; y?: number; phase?: 'down' | 'up' | 'move'; button?: number; key?: string; /** Physical key position (KeyboardEvent.code), so shortcuts match on any layout. */ code?: string; text?: string; modifiers?: string[]; deltaX?: number; deltaY?: number }
export interface NativeMenuItem { path: number[]; label: string; title: string; enabled: boolean }
/** A pane's size in screen points. With `x` and `y` (the pane's top left on screen) the window is also tucked behind the pane; `fit: false` moves it there without resizing. */
export interface NativeSize { windowId: number; width: number; height: number; x?: number; y?: number; fit?: boolean }
/** Text caret geometry in global screen points, for verified pointer mapping. */
export interface NativeCaret { x: number; y: number; width: number; height: number; length: number }
export interface NativePermissions { screen: string; accessibility: boolean; /** False when this copy of the app has no real signature, so macOS will not keep either grant. */ signed?: boolean }
export interface SkillRecord { id: string; name: string; description: string; path: string; source: string }
export interface ModelRecord { id: string; provider: string; name: string }
export type RunRole = 'controller' | 'planner' | 'builder' | 'debugger' | 'reviewer' | 'scout'
export type RunIntent = 'plan' | 'fix' | 'review' | 'build' | 'ship'
export type WorkerRole = Exclude<RunRole, 'controller'>
export interface RunTarget { id: string; name: string; mention?: string; harness?: string; model?: string; panelId?: string; windowId?: number; args?: string[] }
export interface TaskResult { outcome: 'completed' | 'blocked' | 'unverified'; files: string[]; evidence: string[]; tests: string[]; limitations: string[]; remainingWork: string[] }
export interface RunEvent { at: number; taskId?: string; type: 'state' | 'ownership' | 'retry' | 'error'; message: string }
export interface RunTask { id: string; title: string; role: WorkerRole; targetId: string; prompt: string; dependsOn: string[]; requiresApproval?: boolean; resources?: string[]; resourceKeys?: string[]; ownsResources?: boolean; result?: TaskResult; attemptsHistory?: { attempt: number; startedAt: number; endedAt?: number; targetId: string; error?: string; outcome?: string }[]; status: 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'; output: string; attempts: number; startedAt?: number; endedAt?: number; error?: string; priority?: number }
export interface SwarmRun { id: string; cwd?: string; prompt: string; intent?: RunIntent; status: 'planning' | 'awaiting_approval' | 'running' | 'paused' | 'reviewing' | 'completed' | 'failed' | 'cancelled'; tasks: RunTask[]; targets: RunTarget[]; summary: string; result?: TaskResult; startedAt: number; endedAt?: number; steering?: string[]; events?: RunEvent[]; persistenceError?: string; error?: string }
export interface RunRequest { prompt: string; intent?: RunIntent; reviewPlan?: boolean; cwd: string; coordinator: string; model?: string; /** Thinking effort for Claude agents; see orchestrator-options. */ effort?: import('./orchestrator-options').EffortChoice; targets: RunTarget[]; providerIds: string[] | null; skillIds: string[]; concurrency: number; retries: number; timeoutMinutes: number }
export interface UsageTotals { input: number; output: number; cached: number }
export interface UsageRange { total: UsageTotals; claude: UsageTotals; codex: UsageTotals; series: { label: string; tokens: number }[] }
export interface UsageSummary {
  updatedAt: number
  /** True until the first pass over the saved agent logs has finished. */
  scanning: boolean
  live: { perMinute: number[]; lastMinute: number; lastFive: number; today: UsageTotals }
  ranges: { '7d': UsageRange; '30d': UsageRange; all: UsageRange }
}
export interface SpotifyState {state:'offline'|'playing'|'paused'|'stopped';title:string;artist:string;album:string;position:number;duration:number;/** The album art's dominant colour, as #rrggbb. */color?:string}
export interface MediaAsset { id: string; name: string; mime: string; size: number; url: string }
export interface SwarmBridge {
  spotify:{control(action:'status'|'toggle'|'previous'|'next'|'open'):Promise<SpotifyState>}
  platform: string
  pty: {
    spawn(request: SpawnRequest): Promise<SessionInfo>
    write(request: PtyData): Promise<void>
    resize(request: { id: string; cols: number; rows: number }): Promise<void>
    kill(request: { id: string }): Promise<void>
    onData(callback: (event: PtyData) => void): () => void
    onExit(callback: (event: PtyExit) => void): () => void
  }
  app: { info(): Promise<{ home: string; version: string }>; chooseDirectory(): Promise<string | null>; openProject(path: string): Promise<string>; createProject(request: { parent: string; name: string }): Promise<string>; relaunch(): void; reportStatus(report: import('./status').StatusReport): void; snapshot(): Promise<string | null>; onTrayCommand(callback: (command: import('./status').TrayCommand) => void): () => void }
  apps: { list(): Promise<NativeAppRecord[]>; choose(replaceId?: string): Promise<NativeAppRecord | null>; open(id: string, background?: boolean): Promise<NativeAppRecord> }
  native: { windows(): Promise<NativeWindow[]>; prepare(id: string): Promise<void>; input(request: NativeInput): Promise<void>; resize(request: NativeSize): Promise<void>; restore(windowId: number): Promise<void>; mirroring(live: boolean): Promise<void>; menu(windowId: number): Promise<NativeMenuItem[]>; caret(windowId: number): Promise<NativeCaret>; permissions(): Promise<NativePermissions>; settings(kind: 'screen' | 'accessibility'): Promise<void>; repair(): Promise<void>; relaunch(): Promise<void> }
  git: { worktree(request: { cwd: string; name: string; existing?: string }): Promise<{ path: string; branch: string } | null>; status(cwd: string): Promise<{ branch: string; changed: number } | null> }
  usage: { summary(): Promise<UsageSummary> }
  skills: { list(cwd?: string): Promise<SkillRecord[]>; add(): Promise<SkillRecord | null> }
  runtime: { snapshot(): Promise<RuntimeSnapshot>; setLimits(limits: RuntimeLimits): Promise<RuntimeSnapshot> }
  changes: { capture(runId: string): Promise<ChangeReviewReport>; apply(request: ReviewAction): Promise<ChangeReviewReport> }
  runs: { recovery(): Promise<RunRecovery[]>; recover(id:string,taskIds:string[],replacements?:RunTarget[]):Promise<string>; discardRecovery(id:string):Promise<void>; current(): Promise<SwarmRun | null>; history(page?: { limit?: number; offset?: number }): Promise<SwarmRun[]>; get(id: string): Promise<SwarmRun | null>; start(request: RunRequest): Promise<string>; steer(id: string, prompt: string): Promise<void>; pause(id: string, taskId?: string): Promise<void>; resume(id: string, taskId?: string): Promise<void>; retry(id: string, taskId: string): Promise<void>; reassign(id: string, taskId: string, targetId: string): Promise<void>; approve(id: string): Promise<void>; cancel(id: string): Promise<void>; onChange(callback: (run: SwarmRun) => void): () => void }
  providers: {
    diagnostics(selection?: DiagnosticSelection): Promise<ProviderDiagnostic[]>
    testConnection(request: ConnectionRequest): Promise<ConnectionResult>
    /** Cached until something it reads changes; `force` rescans now. */
    scan(force?: boolean): Promise<ProviderScan>
    add(request: { name: string; baseUrl: string; apiKey: string; env: string }): Promise<ProviderRecord>
    remove(request: { id: string }): Promise<void>
    /** Variable names the add form offers, so a key lands where CLIs look. */
    envNames(): Promise<string[]>
    models(providerIds?:string[]|null): Promise<ModelRecord[]>
  }
  media: {
    list(): Promise<MediaAsset[]>
    add(request: { name: string; mime: string; bytes: ArrayBuffer }): Promise<MediaAsset>
    rename(request: { id: string; name: string }): Promise<void>
    remove(request: { id: string }): Promise<void>
  }
  window: { minimize(): void; maximize(): void; close(): void; quit(): void; onCloseRequest(callback: (request: { quit: boolean }) => void): () => void; completeClose(shouldClose: boolean): Promise<void>; present(mode: 'launch' | 'workspace', animate?: boolean): Promise<void> }
  /** Resource monitoring types for agent health */
  resource: {
    subscribe(): Promise<{ success: boolean }>
    unsubscribe(): Promise<{ success: boolean }>
    /** Readings for every running pane, about every two seconds while subscribed. */
    onUpdate(callback: (snapshots: AgentResourceSnapshot[]) => void): () => void
    getMetrics(panelId: string): Promise<ResourceMetrics | undefined>
  }
}

/** Resource metrics for a single agent/PTY process */
export interface ResourceMetrics {
  cpu: number // percent of one core, summed over the pane's process tree (can exceed 100)
  memory: number // MB of resident memory, summed over the tree
  uptime: number // seconds
  network?: { rx: number; tx: number } // bytes, optional
}

/** A snapshot of resource metrics for an agent at a point in time */
export interface AgentResourceSnapshot {
  panelId: string
  agentIndex: number
  metrics: ResourceMetrics
  timestamp: number
}

/** Thresholds for resource-based alerts */
export interface ResourceThresholds {
  cpuWarning: number // default 80
  cpuCritical: number // default 95
  memoryWarning: number // default 1024 MB
  memoryCritical: number // default 2048 MB
}

declare global { interface Window { swarm?: SwarmBridge } }
