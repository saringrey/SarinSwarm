/**
 * Orchestrator Module - Task Graph
 * 
 * This is a DEEP MODULE that handles the parsing, validation, and dependency resolution
 * of RunTasks within a SwarmRun.
 * 
 * The interface is simple:
 * - parsePlan(text, targets, intent) - Parse coordinator output into validated tasks
 * - conflicts(a, b) - Check if two tasks have conflicting resource ownership
 * - taskResult(text) - Parse TASK_RESULT JSON from agent output
 * - resourcePath(path, cwd) - Resolve project-relative path to canonical path
 * 
 * The implementation handles:
 * - JSON parsing with error recovery
 * - Task validation (IDs, roles, dependencies, resources)
 * - Circular dependency detection
 * - Path resolution and validation
 * - Structured result parsing
 * 
 * @module orchestrator/task-graph
 * @see GLOSSARY.md#TaskGraph
 * @see GLOSSARY.md#Task
 * @see GLOSSARY.md#Dependency
 */

import { existsSync, realpathSync } from 'node:fs'
import { resolve, relative, dirname, isAbsolute, sep } from 'node:path'
import type { RunIntent, RunTarget, RunTask, WorkerRole } from '../types'
import { WORKER_ROLES, READ_ONLY_ROLES, ROLE_GUIDANCE } from '../types'
import { COORDINATORS } from '../../../shared/orchestrator-options'

// ============================================================================
// Type Guards
// ============================================================================

/**
 * Check if a value is a valid worker role
 */
function isWorkerRole(role: unknown): role is RunTask['role'] {
  return typeof role === 'string' && WORKER_ROLES.includes(role as typeof WORKER_ROLES[number])
}

/**
 * Check if a role is read-only (should not modify files)
 */
function isReadOnlyRole(role: RunTask['role']): boolean {
  return READ_ONLY_ROLES.includes(role as typeof READ_ONLY_ROLES[number])
}

// ============================================================================
// Result Parsing
// ============================================================================

/**
 * Parse TASK_RESULT JSON from agent output
 * 
 * @param text - The agent's output text
 * @returns The parsed TaskResult, or a default 'unverified' result if parsing fails
 * 
 * @see GLOSSARY.md#Task
 * @see GLOSSARY.md#Resource
 */
export function taskResult(text: string): NonNullable<RunTask['result']> {
  const absent: NonNullable<RunTask['result']> = {
    outcome: 'unverified',
    files: [],
    evidence: [],
    tests: [],
    limitations: ['No valid structured verification was reported.'],
    remainingWork: []
  }

  const marker = text.lastIndexOf('TASK_RESULT:')

  try {
    const result = JSON.parse(
      (marker < 0 ? text : text.slice(marker + 12))
        .trim()
        .replace(/^```(?:json)?\s*/, '')
        .replace(/\s*```$/, '')
    )

    if (!result || !['completed', 'blocked', 'unverified'].includes(result.outcome)) {
      return absent
    }

    const arrayKeys = ['files', 'evidence', 'tests', 'limitations', 'remainingWork'] as const
    for (const key of arrayKeys) {
      if (!Array.isArray(result[key]) || result[key].length > 100) return absent
      if (result[key].some((value: unknown) => typeof value !== 'string' || value.length > 8000)) return absent
    }

    if (result.outcome === 'completed' && (!result.evidence.length || result.remainingWork.length)) {
      return { ...result, outcome: 'unverified' }
    }

    return result
  } catch {
    return absent
  }
}

// ============================================================================
// Path Resolution
// ============================================================================

/**
 * Resolve a project-relative path to a canonical absolute path
 * 
 * @param path - The project-relative path (e.g., "src/api/user.ts")
 * @param cwd - The current working directory (workspace root)
 * @returns The canonical absolute path
 * @throws Error if the path resolves outside the project
 * 
 * @see GLOSSARY.md#Resource
 * @see GLOSSARY.md#Scope
 */
export function resourcePath(path: string, cwd: string): string {
  const root = realpathSync(cwd)
  let ancestor = resolve(root, path)
  const suffix: string[] = []

  while (!existsSync(ancestor)) {
    suffix.unshift(ancestor.slice(dirname(ancestor).length + 1))
    ancestor = dirname(ancestor)
  }

  const canonical = resolve(realpathSync(ancestor), ...suffix)
  const distance = relative(root, canonical)

  if (distance === '..' || distance.startsWith('..' + sep) || isAbsolute(distance)) {
    throw new Error('A task resource resolves outside the project.')
  }

  return canonical
}

// ============================================================================
// Conflict Detection
// ============================================================================

/**
 * Check if two tasks have conflicting resource ownership
 * 
 * Two tasks conflict if:
 * - They share the same resource and both can write to it
 * - One task's resource is a subpath of another's and both can write
 * 
 * Read-only tasks never conflict with each other.
 * 
 * @param a - First task
 * @param b - Second task
 * @returns true if the tasks conflict, false otherwise
 * 
 * @see GLOSSARY.md#Conflict
 * @see GLOSSARY.md#Scope
 */
export function conflicts(a: RunTask, b: RunTask): boolean {
  return (a.resourceKeys ?? []).some(left =>
    (b.resourceKeys ?? []).some(right => {
      // If both are not file/workspace resources, compare directly
      if (!/^(file|workspace):/.test(left) || !/^(file|workspace):/.test(right)) {
        return left === right
      }

      // Read-only roles don't conflict with each other
      if (isReadOnlyRole(a.role) && isReadOnlyRole(b.role)) return false

      // Extract the path part after the prefix
      const first = left.slice(left.indexOf(':') + 1)
      const second = right.slice(right.indexOf(':') + 1)

      // Check for exact match or subpath conflicts
      return first === second ||
        first.startsWith(second + sep) ||
        second.startsWith(first + sep)
    })
  )
}

// ============================================================================
// Main Entry Point: parsePlan
// ============================================================================

/**
 * Parse and validate a coordinator's task plan
 * 
 * This is the primary function of the Task Graph module. It takes the coordinator's
 * JSON output and transforms it into validated RunTask objects, checking:
 * - Valid JSON structure
 * - Task count limits (1-24 tasks)
 * - Valid task IDs (alphanumeric, 1-60 chars)
 * - Valid titles (1-160 chars)
 * - Valid prompts (1-32000 chars)
 * - Valid roles (planner, builder, debugger, reviewer, scout)
 * - Intent compatibility (plan intent only allows planner/scout, etc.)
 * - Target existence
 * - Read-only role constraints (cannot target native windows)
 * - Valid dependencies (array of strings, existing task IDs)
 * - Valid resources (array of project-relative paths, no traversal)
 * - No duplicate task IDs
 * - No circular dependencies
 * 
 * @param text - The coordinator's plan output (JSON string)
 * @param targets - Available targets for assignment
 * @param intent - The mission intent (plan, fix, review, build, ship)
 * @returns Array of validated RunTask objects
 * @throws Error if the plan is invalid
 * 
 * @see GLOSSARY.md#TaskGraph
 * @see GLOSSARY.md#Task
 * @see GLOSSARY.md#Mission
 */
export function parsePlan(text: string, targets: RunTarget[], intent?: RunIntent): RunTask[] {
  // Clean the JSON input by removing markdown code blocks
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/, '')
    .replace(/\s*```$/, '')

  let parsed: { tasks: unknown[] }

  // Try parsing the JSON directly
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    // If direct parse fails, try to find JSON within the text
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('The coordinator returned an invalid task plan.')
    }
    parsed = JSON.parse(cleaned.slice(start, end + 1))
  }

  // Validate tasks array
  if (!Array.isArray(parsed.tasks)) {
    throw new Error('The coordinator returned an invalid task plan.')
  }
  if (parsed.tasks.length === 0 || parsed.tasks.length > 24) {
    throw new Error('The coordinator returned an invalid task plan.')
  }

  // Map each raw task to a validated RunTask
  const tasks = parsed.tasks.map(raw => {
    if (!raw || typeof raw !== 'object') {
      throw new Error('The coordinator returned an invalid task.')
    }

    const item = raw as Partial<RunTask>
    const role = item.role
    const target = targets.find(target => target.id === item.targetId)

    // Validate intent compatibility
    const roleAllowedForIntent =
      intent === 'plan' ? role === 'planner' || role === 'scout' :
      intent === 'review' ? role === 'reviewer' || role === 'scout' :
      true

    // Validate required fields
    if (typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,60}$/.test(item.id)) {
      throw new Error('The coordinator returned an invalid task.')
    }
    if (typeof item.title !== 'string' || item.title.length > 160) {
      throw new Error('The coordinator returned an invalid task.')
    }
    if (typeof item.prompt !== 'string' || !item.prompt.trim() || item.prompt.length > 32000) {
      throw new Error('The coordinator returned an invalid task.')
    }
    if (!isWorkerRole(role)) {
      throw new Error('The coordinator returned an invalid task.')
    }
    if (!roleAllowedForIntent) {
      throw new Error('The coordinator returned an invalid task.')
    }
    if (!target) {
      throw new Error(`Task ${item.id} has unknown targetId ${JSON.stringify(item.targetId)}. Copy an exact available target ID: ${targets.map(target => target.id).join(', ')}.`)
    }
    if (isReadOnlyRole(role) && target.windowId !== undefined) {
      throw new Error('The coordinator returned an invalid task.')
    }
    if (isReadOnlyRole(role) && !COORDINATORS.some(harness => harness === target.harness)) {
      throw new Error(`${target.name} (${target.harness}) does not support read-only ${role} assignments. Choose a compatible target.`)
    }
    if (!Array.isArray(item.dependsOn)) {
      throw new Error('The coordinator returned an invalid task.')
    }
    if (item.dependsOn.some((id: unknown) => typeof id !== 'string')) {
      throw new Error('The coordinator returned an invalid task.')
    }

    // Validate resources
    if (item.resources !== undefined) {
      if (!Array.isArray(item.resources) || item.resources.length > 64) {
        throw new Error('The coordinator returned invalid resource ownership. Use exact project-relative file or directory paths.')
      }

      for (const path of item.resources) {
        if (typeof path !== 'string' || !path.trim() || path.length > 1024) {
          throw new Error('The coordinator returned invalid resource ownership. Use exact project-relative file or directory paths.')
        }
        if (isAbsolute(path) || /[\0\\*?\[\]{}]/.test(path) || path.split('/').includes('..')) {
          throw new Error('The coordinator returned invalid resource ownership. Use exact project-relative file or directory paths.')
        }
      }
    }

    // Validate requiresApproval
    if (item.requiresApproval !== undefined && typeof item.requiresApproval !== 'boolean') {
      throw new Error('The coordinator returned an invalid approval classification.')
    }

    // Validate priority (optional, 1-5, default 3)
    if (item.priority !== undefined && (typeof item.priority !== 'number' || !Number.isInteger(item.priority) || item.priority < 1 || item.priority > 5)) {
      throw new Error('The coordinator returned an invalid task priority.')
    }

    // Build the validated task
    return {
      id: item.id,
      title: item.title,
      role: role as RunTask['role'],
      prompt: item.prompt,
      targetId: item.targetId!,
      dependsOn: item.dependsOn,
      resources: item.resources,
      requiresApproval: item.requiresApproval,
      priority: item.priority ?? 3,
      status: 'queued',
      output: '',
      attempts: 0
    } as RunTask
  })

  // Validate we have tasks
  if (!tasks.length || tasks.length > 24) {
    throw new Error('The coordinator returned no tasks for this mission.')
  }

  // Check for duplicate task IDs
  const taskIds = tasks.map(item => item.id)
  if (new Set(taskIds).size !== taskIds.length) {
    throw new Error('The coordinator repeated a task id.')
  }

  // Detect circular dependencies using DFS
  const visited = new Set<string>()
  const visiting = new Set<string>()

  function visit(id: string): void {
    if (visiting.has(id)) {
      throw new Error('The coordinator returned circular dependencies.')
    }
    if (visited.has(id)) return

    const task = tasks.find(item => item.id === id)
    if (!task) {
      throw new Error('The coordinator referenced a missing dependency.')
    }

    visiting.add(id)
    task.dependsOn.forEach(visit)
    visiting.delete(id)
    visited.add(id)
  }

  // Visit all tasks to check for cycles
  tasks.forEach(item => visit(item.id))

  return tasks
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Get guidance text for a specific role
 * 
 * @param role - The worker role
 * @returns The guidance string for that role
 */
export function getRoleGuidance(role: WorkerRole): string {
  return ROLE_GUIDANCE[role]
}

/**
 * Check if a role is read-only
 * 
 * @param role - The role to check
 * @returns true if the role is read-only
 */
export function isRoleReadOnly(role: unknown): boolean {
  if (typeof role !== 'string' || !isWorkerRole(role)) return true
  return isReadOnlyRole(role as RunTask['role'])
}

// Re-export type guards for use in other modules
/**
 * Compute the critical path (longest dependency chain) through a task graph.
 * Returns the ordered list of task IDs on the longest chain.
 * When durations are unavailable, each task counts as one unit.
 */
export function criticalPath(tasks: RunTask[]): string[] {
  const byId = new Map(tasks.map(t => [t.id, t]))
  const memo = new Map<string, string[]>()
  const visiting = new Set<string>()
  function longest(id: string): string[] {
    if (memo.has(id)) return memo.get(id)!
    if (visiting.has(id)) return [id] // cycle guard
    visiting.add(id)
    const task = byId.get(id)
    if (!task) { visiting.delete(id); memo.set(id, []); return [] }
    let best: string[] = []
    for (const dep of task.dependsOn) {
      const chain = longest(dep)
      if (chain.length > best.length) best = chain
    }
    const result = [...best, id]
    visiting.delete(id)
    memo.set(id, result)
    return result
  }
  let overall: string[] = []
  for (const task of tasks) {
    const chain = longest(task.id)
    if (chain.length > overall.length) overall = chain
  }
  return overall
}

export { isWorkerRole, isReadOnlyRole }
export { AUTOMATED_HARNESSES, RUN_ROLES, WORKER_ROLES, ROLE_GUIDANCE } from '../types'
