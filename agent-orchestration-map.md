# Sarin's Swarm: Agent Orchestration Map

## 1. Agent Process Spawning / Lifecycle

**What EXISTS:**

- **`src/main/pty-manager.ts`** — The core PTY manager using `node-pty`. Maintains a `Map<string, Entry>` of active sessions, capped at 24. `spawn(owner, raw)` creates a new pty session via `pty.spawn(shell, args, {cwd, env, cols, rows})`, returns `SessionInfo {id, pid, shell, cwd}`. Tracks subscriptions for `onData` and `onExit`. `write(owner, raw)` pipes keystrokes into the PTY (sliced at 64 KiB). `resize(owner, raw)` resizes the terminal. `kill(owner, raw)` kills the underlying process and emits `pty:exit`. `cleanup(owner?)` kills all sessions for a given owner.
- **`src/main/orchestrator.ts`** — Uses `node:child_process.spawn` for automated harnesses (codex, claude, gemini, etc.). `execute(target, ...)` spawns child processes with `stdio: ['ignore','pipe','pipe']`, captures stdout/stderr, enforces timeout (configurable 1–120 min), and kills on exit or signal. `runFlow` launches tasks as concurrent promises in a `active` Map, respecting `concurrency` limit and `dependsOn` DAG detection (circular deps thrown). Retries up to `retries` (0–2) on failure; after exhaustion status becomes `failed`.
- **`src/renderer/lib/sessions.ts`** — In-memory `snapshot: AgentSession[]` + `focused: string | undefined` managed via `useSyncExternalStore`. Each `AgentSession` has `id, panel, name, number, preset, state, exitCode, task, model, pid, startedAt, endedAt, lastActivityAt, lastOutputAt, outputChars`. States: `ready | starting | active | idle | exited | error`. `sessions.register/update/remove/focus` notify listeners. `useSessions()` / `useFocusedSession()` reactively read the snapshot.
- **Renderer `AgentTerminal.tsx`** — On mount, registers session via `sessions.register({id, panel, name, number, preset, state: 'ready', task, model})`. Starts PTY lifecycle: `pty.spawn` → writes command + brief → monitors quiet → on exit calls `sessions.update(id, {pid: undefined, endedAt: ...})` → `status('exited')`. `kill()` button sends `pty.kill({id})`. A `setInterval` 2s marks `idle` after 4s of no output. Launch sequence: `pty.kill` (reset), `pty.spawn`, write command, wait for quiet, write brief, focus terminal.

**What is ABSENT:**

- No explicit "resume" or "restart" lifecycle beyond killing and re-spawning. The `launch()` function always kills any existing session first (`pty.kill`), then spawns fresh.
- No per-agent process tree management (e.g., no process groups, no orphan cleanup beyond the PTY manager's 24-session cap).
- No session persistence to disk — sessions exist only in memory + localStorage (see section 7).

---

## 2. Agent / Session State Model

**What EXISTS:**

- **`src/renderer/lib/sessions.ts`** defines the state model:
  - `AgentSession` interface with 17 fields: `id, panel, name, number, preset, state, exitCode, task, model, lastPrompt, lastSentAt, pid, startedAt, endedAt, lastActivityAt, lastOutputAt, outputChars`
  - `SessionState` union: `'ready' | 'starting' | 'active' | 'idle' | 'exited' | 'error'`
  - Global in-memory store: `let snapshot: AgentSession[] = []` + `let focused: string | undefined`
  - `sessions.register/update/remove/focus` are the only mutators; they notify via `listeners.forEach(listener => listener())`
  - `useSessions()` / `useFocusedSession()` react via `useSyncExternalStore` from React
  - `runtimeLabel(preset)` maps preset id → human label; `stateLabel(state, exitCode)` → human label
  - `runtimeRotation: AgentPreset[]` defines rotation order for grid assignment
  - Preset list includes: claude, opencode, hermes, freebuff, cline, codex, gemini, agy (Antigravity CLI), aider, qwen, crush, goose, cursor-agent, zsh, custom

- **`src/main/index.ts`** — The `PtyManager` emits `pty:data` and `pty:exit` channels; each renderer terminal subscribes via `window.swarm?.pty.onData(event => ...)` and `window.swarm?.pty.onExit(event => ...)` to keep its local state in sync.

- **`src/renderer/components/Sidebar.tsx`** — Reads `useSessions()` to display agents by number, runtime label, and state dot. Footer shows `running` count.

**What is ABSENT:**

- No persistent store for `AgentSession` beyond the in-memory snapshot. Sessions are lost on app restart (see section 7).
- No separate "task" model beyond what the Orchestrator defines (`RunTask {id, title, targetId, prompt, dependsOn, status, output, attempts, error}`) — the renderer's `AgentSession.task` is a brief string, not a full task plan.
- No per-agent `error` field in the session state (only `exitCode`). Errors from PTY exits appear as `state: 'error'` but without a text message.

---

## 3. Orchestration Logic

**What EXISTS:**

- **`src/main/orchestrator.ts`** `Orchestrator` class with explicit scheduling:
  - `concurrency: number` (1–8, set in `RunRequest`) limits how many tasks run in parallel.
  - `dependsOn: string[]` per task forms a DAG — `parsePlan` validates no circular deps, and `runFlow` checks `task.dependsOn.every(id => run.tasks.find(item => item.id === id)!.status === 'completed')` before launching.
  - `active: Map<string, Promise<void>>` tracks in-flight task promises; `active.delete(task.id)` on completion.
  - `launch(task)` sets `status: 'running'`, increments `attempts`, runs either `desktopTask` (screenshot-based) or `execute` (PTY-based). On completion/catch: sets `status: 'completed'` / `status: 'failed'` / `status: 'cancelled'` (if retries remain, reverts to `'queued'`).
  - `retries: number` (0–2) controls retry behavior: if a task fails and `attempts <= retries`, status goes back to `'queued'`; otherwise `'failed'`.
  - `signal: AbortController` for cancellation via `orchestrator.cancel(id)`.
  - `planSwarm(requested: number)` in `src/renderer/lib/layout.ts` plans the most-square grid fitting `requested` agents up to the 24-agent limit.
  - The orchestrator emits `runs:change` IPC to the renderer with the full `SwarmRun` state.

- **Dependency/blocked handling**: `runFlow` line 180-182 checks `task.dependsOn.some(id => ['failed','cancelled'].includes(run.tasks.find(item => item.id === id)!.status))` → marks task as `failed`. And line 182: `task.dependsOn.every(id => run.tasks.find(item => item.id === id)!.status === 'completed')` → allows launch.

**What is ABSENT:**

- No explicit priority system beyond the rotation order in `runtimeRotation` and the concurrency slot.
- No DAG beyond `dependsOn` linear checks — no critical-path scheduling, no resource-based blocking.
- No auto-retry with backoff — retry is a simple count (`attempts <= request.retries`).
- No queueing data structure beyond the `run.tasks` array where status flips between `queued`/`running`/`completed`/`failed`/`cancelled`.
- No persistent task state across restarts — the `SwarmRun` is written to `userData/runs/{run.id}.json` only after completion (section 7).

---

## 4. IPC Surface (Main ↔ Renderer)

**What EXISTS:**

All IPC goes through `src/main/index.ts` `installIPC()`, using Electron's `ipcMain.handle` (sync-style request/response) and `ipcMain.on` (fire-and-forest). Channels and semantics:

| Channel | Direction | Payload | Purpose |
|---|---|---|---|
| `pty:spawn` | R → M | `SpawnRequest` | Create a new PTY session; renderer calls `window.swarm.pty.spawn(request)` |
| `pty:write` | R → M | `PtyData {id, data}` | Write keystrokes to a PTY; renderer calls `window.swarm.pty.write({id, data})` |
| `pty:resize` | R → M | `{id, cols, rows}` | Resize a PTY terminal |
| `pty:kill` | R → M | `{id}` | Kill a PTY session |
| `pty:onData` | M → R | `PtyData` | Subscription: PTY output events; renderer registers via `window.swarm.pty.onData(cb)` |
| `pty:onExit` | M → R | `PtyExit {id, exitCode, signal}` | Subscription: PTY exit events |
| `runs:start` | R → M | `RunRequest` | Start an orchestrated run |
| `runs:cancel` | R → M | `id: string` | Cancel current run |
| `runs:current` | R → M | — | Get current `SwarmRun` |
| `runs:change` | M → R | `SwarmRun` | Emitted when run state changes; renderer subscribes via `window.swarm.runs.onChange(cb)` |
| `providers:scan` | R → M | — | Scan for available CLIs/providers |
| `providers:models` | R → M | — | List available models per CLI |
| `skills:list` | R → M | `cwd?: string` | List skills |
| `app:info` | R → M | — | Electron app info |
| `window:present` | R → M | `'launch' \| 'workspace'` | Change window presentation mode |
| `native:windows` | R → M | — | List native windows |
| `native:input` | R → M | `NativeInput` | Send pointer/keyboard input to a native window |
| `media:list/add/rename/remove` | R ↔ M | — | Media asset management |

**Authentication:** All main-handlers call `trusted(event)` which verifies the sender is the main window, preventing spoofing.

**What is ABSENT:**

- No per-agent IPC channels (e.g., no `agent:start`, `agent:stop` beyond the generic PTY ones).
- No broadcast/task-dispatch channel beyond the orchestrator's `runs:change` event.
- No direct agent-to-agent communication channel.

---

## 5. Worktree / Git Isolation / Branch-per-Agent

**What EXISTS:**

- **None.** There is no git integration, no worktree support, no branch-per-agent mechanism, no repo detection, and no file-level isolation between agents. The orchestrator's `codex` harness accepts `--skip-git-repo-check` but that is a codex CLI flag, not an app feature.

- The only path-related handling is `cwd` (working directory) per PTY session, which can be set to any local directory but does not tie into git or branching.

**What is ABSENT:**

- No `git` binary invocation beyond codex's `--skip-git-repo-check`.
- No per-agent working directory persistence or git state tracking.
- No repo/branch awareness in the UI or orchestration logic.

---

## 6. Message Passing, Task Dispatch, Worker Done

**What EXISTS:**

- **PTY-level messaging:** `pty:data` carries `{id, data}` from main to renderer; each terminal inspects `event.id` and writes to its xterm. `pty:exit` carries `{id, exitCode, signal}`.
- **Orchestrator task dispatch:** `runFlow` launches tasks concurrently. Each task promise resolves/rejects, then `active.delete(task.id)` fires, then `this.emit(true)` broadcasts the updated `SwarmRun`. The renderer subscribes via `window.swarm.runs.onChange(publish)` → `useRun()`.
- **Completion signaling:** When `execute`'s child process closes, `finish()` resolves with `stdout.trim()`, the task's `status` becomes `'completed'`, `output` is set, and `emit()` broadcasts.
- **Error signaling:** `catch` sets `task.error = String(error)`; if `attempts <= retries`, status reverts to `'queued'` for retry; otherwise `'failed'`.
- **Desktop task flow:** `desktopTask` takes screenshots, sends actions via `services.input`, and checks `json.done` to decide completion.

**What is ABSENT:**

- No "task done" / "worker done" callback pattern beyond the promise resolve/emit cycle.
- No per-task progress updates (only final `output` string, sliced to -64KiB).
- No task cancellation from the renderer — only `orchestrator.cancel(id)` from main.
- No fan-out/dispatch to multiple workers per task; each task runs once against one target.
- No message queues or persistence of dispatched tasks.

---

## 7. Session Persistence / Restoration Across App Restarts

**What EXISTS:**

- **Layout persistence:** `dockview-react` saves layouts via `localStorage` key `swarm.v1.lastLayout.{projectPath}`. The `DockLayout` component persists on `beforeunload` with a 400ms debounce (`persist()`). Load/save/rename/remove layouts via Settings → Layouts. Layouts include panel arrangement, runtimes, and agent configs.
- **Project persistence:** `src/renderer/lib/projects.ts` stores `Project {arrangement, name, path, agents, updatedAt}` under `swarm.v1.projects` in `localStorage`. `readProjects()` / `saveProject()` manage a state machine with `completed`, `current`, and `recent` projects.
- **Theme/body persistence:** `src/renderer/lib/storage.ts` uses `localStorage` keys `swarm.v1.{key}` for theme body, custom theme knobs, and connected providers.
- **Connected providers:** `src/renderer/lib/providers.ts` key `swarm.v1.connectedProviders` stores which provider IDs the user has chosen.
- **Automation preferences:** `swarm.v1.automation` stores coordinator, model, concurrency, retries, timeout, skillIds, customArgs, displayName.
- **Preset names:** `swarm.v1.presetNames` stores saved layout names.

- **`app.on('before-quit')`** hook: `manager.cleanup()` kills all PTY sessions, `native.dispose()`, `orchestrator?.dispose()`.

**What is ABSENT:**

- **Agent sessions are NOT persisted.** The in-memory `AgentSession[]` snapshot is lost on restart. When the app relaunches, `DockLayout.ready()` rebuilds the swarm from the project's `AgentConfig[]` (which stores `preset, task, custom, app` — but NOT `pid`, `startedAt`, `state`, etc.). Agents are re-spawned by the user launching them again, or via a saved layout that includes terminal panels.
- **No session state restoration** (no `startedAt`, `lastActivityAt`, `outputChars`, `lastOutputAt` recovery). The renderer starts each agent in `state: 'ready'`.
- **No run persistence across restarts** except the final `SwarmRun.json` written after a completed orchestrated run. In-progress runs are lost.
- **No workspace-wide "resume from crash"** beyond the explicit `Resume previous session` layout load in Settings. The design note in `DockLayout.tsx` (line 353-361) deliberately does NOT restore the previous panel arrangement on launch, treating it as the user's own work: "It deliberately does NOT restore the previous panel arrangement. That arrangement is a session, and a session is the user's own work."
- **No per-agent PTY persistence** — if a PTY crashes, `window.webContents.on('render-process-gone')` calls `manager.cleanup(owner)` which kills remaining sessions, and the renderer reloads the window.

---