import type { SkillRecord } from '../shared/bridge'

/** Skills that ship with SarinSwarm. They are plain instructions the orchestrator adds to its prompt when selected. */
const SKILLS: { id: string; name: string; description: string; content: string }[] = [
  {
    id: 'builtin-autoswarm',
    name: 'autoswarm',
    description: 'Split any task into independent slices, fan them out across every agent, then merge and verify.',
    content: `# Autoswarm
Turn one request into parallel work without being told how.
1. Read the request and the repository layout. List the deliverables.
2. Cut the work into slices that touch DIFFERENT files or modules. Two slices must never edit the same file; if they would, merge them or sequence them.
3. Give each available agent exactly one slice, with its goal, the files it owns, and what "done" looks like. Prefer more small slices over a few large ones, up to the number of agents.
4. Slices that need another slice's output go in a later wave. Everything else starts at once.
5. When workers report back, integrate their results, run the project's checks, and send failures back to the worker that owns the file.
6. Finish with one summary: what changed, what was verified, what is left.`
  },
  {
    id: 'builtin-fan-out-fan-in',
    name: 'fan-out / fan-in',
    description: 'Research or review in parallel, then reduce many answers into one.',
    content: `# Fan-out / fan-in
Use when the work is many similar questions (audit each module, review each file, try each approach).
- Fan out: one agent per item, each with the same instructions and a read-only brief.
- Each agent returns a short structured result: item, finding, evidence, confidence.
- Fan in: the orchestrator de-duplicates, ranks by severity or value, and writes a single answer. Do not paste raw worker output.`
  },
  {
    id: 'builtin-disjoint-ownership',
    name: 'disjoint file ownership',
    description: 'Keep parallel agents from colliding: every file has exactly one owner.',
    content: `# Disjoint file ownership
Before any agent starts editing, write an ownership table: file or directory -> agent.
- An agent edits only files it owns. If it needs a change elsewhere, it asks the owner (via the orchestrator) instead of editing.
- Shared files (package.json, lockfiles, routers, index files) belong to the orchestrator, who applies those edits after the workers finish.
- If two slices cannot be separated, run them one after the other, not in parallel.`
  },
  {
    id: 'builtin-worktree-isolation',
    name: 'worktree isolation',
    description: 'Run risky or overlapping agents in their own git worktrees and merge cleanly.',
    content: `# Worktree isolation
When agents may touch overlapping code, give each its own git worktree and branch.
- Name branches after the task (swarm/<task>). Never let two agents share a worktree.
- Each agent commits small, focused changes with clear messages.
- The orchestrator merges one branch at a time, runs the checks after each merge, and resolves conflicts itself rather than asking workers to guess.
- Delete merged worktrees when finished.`
  },
  {
    id: 'builtin-parallel-reviewers',
    name: 'parallel reviewers',
    description: 'Review a change from several angles at once: correctness, security, performance, tests.',
    content: `# Parallel reviewers
After an implementation, start independent read-only reviewers, one lens each: correctness and edge cases, security, performance, test coverage, readability.
- Reviewers never edit; they report findings with file and line.
- The orchestrator merges the reports, drops duplicates and nitpicks, and sends only real problems back to the implementer.
- Re-review only the changed lines after fixes.`
  },
  {
    id: 'builtin-verify-before-done',
    name: 'verify before done',
    description: 'No task is complete until its checks have actually run and passed.',
    content: `# Verify before done
A worker may not report "done" on belief alone.
- Run the project's type check, tests and linter relevant to the change, and include the command and result in the report.
- If a check cannot run, say so plainly instead of claiming success.
- The orchestrator re-runs the full checks once after integrating all workers and reports any failure as a blocker.`
  },
  {
    id: 'builtin-scout-then-swarm',
    name: 'scout then swarm',
    description: 'One agent maps the codebase first so the parallel workers start with a plan.',
    content: `# Scout then swarm
For an unfamiliar or large repository, spend one read-only agent on reconnaissance before fanning out.
- The scout returns: entry points, module boundaries, conventions, how to run tests, and risky areas.
- The orchestrator uses that map to draw slice boundaries, then passes the relevant part of the map to each worker.`
  }
]

export const BUILTIN_PREFIX = 'builtin-'

export function builtinSkills(): SkillRecord[] {
  return SKILLS.map(skill => ({ id: skill.id, name: skill.name, description: skill.description, path: `builtin:${skill.id}`, source: 'Built-in' }))
}

export function builtinContext(ids: string[]): string {
  return SKILLS.filter(skill => ids.includes(skill.id)).map(skill => `\n<skill name=${JSON.stringify(skill.name)}>\n${skill.content}\n</skill>\n`).join('')
}
