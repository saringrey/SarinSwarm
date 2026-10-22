/**
 * Orchestrator Module - Shared Types
 * 
 * Domain types for the Orchestrator module.
 * Uses terminology from GLOSSARY.md
 */

import type { RunIntent, RunRequest, RunTarget, RunTask, SwarmRun, TaskResult } from '../../shared/bridge'
import type { RuntimeResourceSample } from '../runtime-controls'

// Re-export bridge types for convenience
export type { RunIntent, RunRequest, RunTarget, RunTask, SwarmRun, TaskResult }

/**
 * WorkerRole - Roles that can be assigned to Workers (excluding controller)
 * @see GLOSSARY.md#Role
 */
export const WORKER_ROLES = ['planner', 'builder', 'debugger', 'reviewer', 'scout'] as const
export type WorkerRole = typeof WORKER_ROLES[number]

/**
 * Read-only roles that should not modify files
 * @see GLOSSARY.md#Role
 */
export const READ_ONLY_ROLES = ['planner', 'reviewer', 'scout'] as const

/**
 * All run roles including controller
 * @see GLOSSARY.md#Role
 */
export const RUN_ROLES = ['controller', ...WORKER_ROLES] as const
export type RunRole = typeof RUN_ROLES[number]

/**
 * Active run states where work is in progress
 * @see GLOSSARY.md#Run
 */
export const ACTIVE_RUN_STATES = ['planning', 'running', 'reviewing', 'paused', 'awaiting_approval'] as const

/**
 * Harness names that support automated execution
 * @see GLOSSARY.md#Harness
 */
export { AUTOMATED_HARNESSES } from '../../shared/orchestrator-options'

/**
 * Guidance text for each worker role
 * @see GLOSSARY.md#Role
 */
export const ROLE_GUIDANCE: Record<WorkerRole, string> = {
  planner: 'Structure a concrete plan, surface risks and acceptance criteria; avoid overlapping file ownership.',
  builder: 'Implement the assigned product or code changes and verify the owned scope.',
  debugger: 'Reproduce the reported failure, trace its cause, fix it, and report evidence from a focused regression check.',
  reviewer: 'Inspect the assigned changes for correctness, regressions, and missing verification; do not edit unless specifically assigned a fix.',
  scout: 'Read-only reconnaissance: inspect code, docs, and behavior, then report findings. Do not modify files.'
}

/**
 * Services interface for Orchestrator
 * These are the dependencies injected into the Orchestrator
 * @see GLOSSARY.md#Seam
 */
export interface OrchestratorServices {
  userData: string
  environment(ids: string[] | null): Record<string, string>
  skills(ids: string[], cwd: string): Promise<string>
  screenshot(windowId: number): Promise<Buffer>
  input(request: unknown, owner?: string): Promise<void>
  resources?(target: RunTarget): string[]
  claim?(windowId: number, owner: string): void
  release?(owner: string): void | Promise<void>
  emit(run: SwarmRun): void
  runtimeResources?(): RuntimeResourceSample | null
  beginReview?(cwd: string, runId: string): Promise<void>
  execute?(target: RunTarget, prompt: string, readOnly: boolean, signal: AbortSignal, output: (text: string) => void, request: RunRequest, image?: string): Promise<string>
}

/**
 * Arguments for spawning a harness command
 * @see GLOSSARY.md#Harness
 */
export interface RunnerArguments {
  command: string
  args: string[]
}
