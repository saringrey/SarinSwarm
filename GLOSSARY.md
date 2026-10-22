# Sarin's Swarm - Domain Glossary

> **Purpose:** This file defines the canonical vocabulary for Sarin's Swarm architecture. Use these terms exactly in code, tests, and documentation. These terms come from the README.md domain descriptions and have been sharpened during the architecture review.

> **Rule:** When naming a deepened module after a concept in this glossary, use the term here. When adding a new concept that needs a module, add it to this file first.

---

## Core Domain

### Swarm
A **composed collection of Agents** running in parallel within a Workspace. A Swarm is defined once (how many agents, which harness each runs, what each is for) and can be launched stopped every time.

- **Synonyms:** cockpit, parallel agents
- **Owned by:** Orchestrator module
- **Representation:** `Project.agents` array in project composition
- **Lifecycle:** Composed → Launched (stopped) → Working → Stopped

### Agent
An **independent coding assistant** that runs in its own terminal session. Each Agent has:
- A **harness** (CLI tool: Codex, Claude, OpenCode, etc.)
- A **brief** (what it is for - single line, max 400 chars)
- A **number** (position in the swarm: 1, 2, 3...)
- A **panel** (UI container in the dock layout)

- **Synonyms:** coding agent, CLI agent, worker
- **Owned by:** Sessions module, AgentTerminal component
- **Representation:** `AgentSession` in renderer/lib/sessions.ts
- **States:** ready, starting, active, idle, exited, error

### Harness
The **CLI command** that an Agent runs. A harness is a command on the user's PATH that accepts prompts and executes coding tasks.

- **Known harnesses:** codex, claude, gemini, qwen, opencode, crush, aider, goose, cursor-agent, hermes, freebuff, cline, zsh, custom
- **Owned by:** Providers module (scanning), Sessions module (runtime)
- **Representation:** `AgentPreset` in renderer/lib/sessions.ts
- **Constraint:** The cockpit never installs a harness; it only discovers and uses what's on PATH

### Workspace
The **working directory** where a Swarm operates. All Agents in a Swarm share the same Workspace.

- **Synonyms:** project directory, cwd, working directory
- **Owned by:** Projects module
- **Representation:** `Project.path` string
- **Constraint:** Must be a valid, readable directory

### Project
A **saved Swarm configuration** with its Workspace path. A Project is what gets launched.

- **Owned by:** Projects module
- **Representation:** `Project` interface in renderer/lib/projects.ts
- **Contents:** name, path (workspace), agents array, createdAt, updatedAt
- **Lifecycle:** Created → Opened → (Swarm launched) → Closed

---

## Orchestration Domain

### Mission
A **coordinated task** executed by a Swarm. A Mission has:
- A **prompt** (the outcome to achieve)
- An **intent** (plan, fix, review, build, ship)
- **Targets** (which Agents or Apps to use)
- **Tasks** (the work breakdown, assigned to specific targets)

- **Synonyms:** run, coordinated task, master prompt
- **Owned by:** Orchestrator module
- **Representation:** `RunRequest` in shared/bridge.ts
- **Lifecycle:** Queued → Planning → Running → Reviewing → Completed/Failed/Cancelled

### Run
A **single execution** of a Mission. A Run produces a `SwarmRun` record with tasks, outputs, and results.

- **Owned by:** Orchestrator module
- **Representation:** `SwarmRun` in shared/bridge.ts
- **Persistent:** Saved to `userData/runs/` for history
- **Identifier:** UUID (run id)

### Task
A **unit of work** within a Run. Each Task:
- Has a **role** (planner, builder, debugger, reviewer, scout)
- Is assigned to a specific **target** (Agent or App)
- Has **dependencies** on other tasks
- Owns specific **resources** (files, workspace areas)
- Produces **output** and potentially a **result**

- **Synonyms:** work item, assignment
- **Owned by:** Orchestrator → Task Graph module
- **Representation:** `RunTask` in shared/bridge.ts
- **States:** queued, running, paused, completed, failed, cancelled

### Task Graph
The **dependency structure** of Tasks within a Run. The Task Graph:
- Is a Directed Acyclic Graph (DAG)
- Defines execution order
- Prevents resource conflicts
- Is validated before execution begins

- **Owned by:** Orchestrator → Task Graph module
- **Operations:** parse, validate, resolve dependencies, detect cycles
- **Input:** Coordinator output (JSON plan)
- **Output:** Array of validated `RunTask` objects

### Worker
An **active Agent** executing a Task. A Worker:
- Runs in its own process (headless CLI)
- Has a **role** matching its assigned Task's role
- Operates within its **scope** (assigned resources)
- Can be **read-only** (planner, reviewer, scout) or **write-enabled** (builder, debugger)

- **Owned by:** Orchestrator → Coordination module
- **Synonyms:** active agent, running session
- **Concurrency limit:** Maximum 8 concurrent workers
- **Lifecycle:** Assigned → Starting → Running → Completed/Failed

### Target
A **destination** for work assignment. A Target can be:
- An **Agent** (by panelId)
- A **native window** (by windowId)
- A **headless CLI** (by harness)

- **Owned by:** Orchestrator module
- **Representation:** `RunTarget` in shared/bridge.ts
- **Required fields:** id, name, harness, model (optional)

### Role
The **specialization** of a Task or Worker. Roles define what kind of work is performed:

- **planner:** Structure a concrete plan, surface risks and acceptance criteria; avoid overlapping file ownership. (read-only)
- **builder:** Implement the assigned product or code changes and verify the owned scope. (write)
- **debugger:** Reproduce the reported failure, trace its cause, fix it, and report evidence from a focused regression check. (write)
- **reviewer:** Inspect the assigned changes for correctness, regressions, and missing verification; do not edit unless specifically assigned a fix. (read-only)
- **scout:** Read-only reconnaissance: inspect code, docs, and behavior, then report findings. Do not modify files. (read-only)
- **controller:** Special role for coordination (not assigned to workers)

- **Owned by:** Orchestrator → Task Graph module
- **Representation:** `RunRole`, `WorkerRole` types in shared/bridge.ts
- **Constraint:** Read-only roles cannot modify files

### Scope
The **set of resources** a Task or Worker owns. Scope:
- Prevents concurrent modification conflicts
- Can be file-level or workspace-level
- Is validated at planning time

- **Owned by:** Orchestrator → Task Graph module
- **Representation:** `resources` array in `RunTask`
- **Format:** project-relative paths, e.g., `src/api/user.ts`, `tests/`

### Resource
A **file or directory** that a Task owns. Resources:
- Must be within the Workspace
- Cannot overlap between concurrent write-enabled Tasks
- Are validated to prevent directory traversal

- **Owned by:** Orchestrator → Task Graph module
- **Format:** `file:path/to/file.ts` or `workspace:path/to/dir/`
- **Validation:** Path must be project-relative, not absolute

---

## Provider Domain

### Provider
A **model service** that Agents can connect to. A Provider:
- Has a **name** (user-defined or discovered)
- Has a **kind** (subscription, api-key, local)
- Has a **base URL** (for API providers)
- Has an **environment variable** name where the key is stored
- Can drive one or more **Agent CLIs**

- **Synonyms:** model provider, LLM provider
- **Owned by:** Providers module
- **Representation:** `ProviderRecord` in shared/bridge.ts
- **Discovery:** Scanned from environment variables, config files

### Agent CLI
A **command-line tool** that can use a Provider. Each CLI:
- Has a **command** name (codex, claude, gemini, etc.)
- Has a **label** (display name)
- Has a **path** (where it's installed)

- **Owned by:** Provider Scan module
- **Representation:** `AgentCli` in shared/bridge.ts
- **Discovery:** Found on PATH during scan

### Model
A **specific LLM** available from a Provider. A Model:
- Has an **id**
- Belongs to a **provider**
- Has a **name**

- **Owned by:** Models module
- **Representation:** `ModelRecord` in shared/bridge.ts

---

## Native Control Domain

### Native Window
A **macOS application window** that can be controlled or mirrored. A Native Window:
- Has a **windowId** (system identifier)
- Has a **pid** (process identifier)
- Has a **title**
- Belongs to an **app**

- **Owned by:** Native Control module
- **Representation:** `NativeWindow` in shared/bridge.ts
- **Operations:** list, prepare (for input), send input, resize, get menu, get caret

### Native App
A **macOS application bundle** that can be launched. A Native App:
- Has an **id** (unique identifier)
- Has a **name**
- Has a **path** (to the .app bundle)
- Can be **featured** (Freebuff, ZCode) or **added** by user

- **Owned by:** Native Apps module
- **Representation:** `NativeAppRecord` in shared/bridge.ts
- **Operations:** list, add, open, launch

### Native Input
An **action** to perform on a Native Window. Input types:
- **pointer:** Mouse click, move, drag (with x, y, button, phase)
- **scroll:** Scroll wheel (with deltaX, deltaY)
- **key:** Keyboard key press (with key, modifiers)
- **text:** Text input (with text)
- **menu:** Menu action (with path, text)

- **Owned by:** Native Control module
- **Representation:** `NativeInput` in shared/bridge.ts
- **Validation:** validateNativeInput() in native-control.ts

---

## UI Domain

### Panel
A **dockable container** in the UI. A Panel:
- Has a **panelId** (unique identifier)
- Contains an **AgentTerminal** (for Agents)
- Can contain other content (GifDeck, Visualizer, etc.)
- Has a **tab** in the dock layout

- **Owned by:** DockLayout component
- **Representation:** Managed by dockview-react
- **Constraints:** Max 40 dock panels

### Rail
The **left sidebar** that shows:
- Current Project
- List of Agents in the Swarm
- Running count (number of active Agents)

- **Owned by:** Sidebar component
- **Design principle:** Each piece of information appears exactly once

### Dock Layout
The **panel arrangement** in the UI. Layout:
- Can be **split right**, **split below**, **new tab**, **focus**
- Can be saved and restored
- Can be built as a grid (rows × columns)

- **Owned by:** DockLayout component
- **Representation:** Saved layout configurations

---

## Persistence Domain

### User Data
The **application data directory** where Sarin's Swarm stores:
- Projects
- Provider configurations
- Media cache
- Run history
- Native apps list
- Skills registry

- **Path:** `app.getPath('userData')` (Electron)
- **Owned by:** Various modules (each manages its own subdirectory)
- **Subdirectories:** `runs/`, `media-cache/`, `native-apps.json`, etc.

### Settings
**User preferences** for the application. Settings include:
- Body (theme)
- Custom theme values
- Appearance options
- Terminal preferences
- Startup behavior
- Keyboard shortcuts

- **Owned by:** Preferences module, Storage module
- **Storage:** localStorage with `swarm.v1.*` prefix
- **Representation:** Various preference interfaces

---

## Validation Domain

### Validation
The **process of ensuring** that inputs meet requirements. Validation:
- Happens at module boundaries
- Throws structured errors
- Prevents malformed data from entering the system

- **Owned by:** Validation module (shared)
- **Principle:** Validate early, fail fast with clear messages
- **Types:** Input validation, resource validation, path validation

### Input Shape
The **structure and constraints** of a valid input. Each shape:
- Defines required and optional fields
- Defines type constraints
- Defines length/limit constraints
- Defines format constraints (regex, etc.)

- **Owned by:** Validation module
- **Representation:** Type + runtime validation function

---

## Architecture Terms (from codebase-design skill)

These terms are used in architecture discussions and documentation:

### Module
A **collection of code that hangs together**. A good module has:
- A clear, single responsibility
- A simple interface
- Deep implementation (interface << implementation complexity)

### Interface
The **API** through which a module is accessed. **The interface is the test surface** - what you need to test to verify the module works.

### Depth
How much **complexity is hidden** behind a simple interface. A deep module has high depth; a shallow module has low depth.

### Seam
A **place where you can alter behavior** without touching all the code. **One adapter = hypothetical seam, two = real seam**.

### Adapter
**Code that exists to adapt** one interface to another. Adapters are the glue between modules.

### Locality
**Code that changes together should live together**. Good locality means you don't need to visit multiple files to understand or change a feature.

### Leverage
A module with **high leverage** provides functionality used by many other parts of the system. Deepening high-leverage modules pays off more.

### Deletion Test
If you **deleted a module**, would it concentrate complexity or just move it? Concentrating complexity = good candidate for deepening.

---

## Changelog

| Date | Change | Author |
|------|--------|--------|
| 2026-10-10 | Initial glossary created during orchestrator deepening | Architecture Review |
