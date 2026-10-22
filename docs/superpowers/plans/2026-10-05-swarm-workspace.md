# Swarm Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver an even, polished four-agent workspace with honest provider capabilities and a secure native macOS app launcher for Freebuff, ZCode, and user-selected apps.

**Architecture:** Keep CLI sessions in Dockview and native app launch in Electron's main process behind typed preload IPC. Drive the interface from the existing Astryx theme and session store; do not represent external apps as controllable PTY sessions.

**Tech Stack:** Electron, React, TypeScript, Dockview, xterm, Astryx, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-05-swarm-workspace-design.md`

## Global Constraints

- Use jCodeMunch MCP for code navigation and register edited files after changes.
- Use Astryx components and tokens for UI; inspect component contracts before adding a component.
- Native app paths must be validated in the main process and never interpolated into shell text.
- Existing PTY, project, settings, and saved-layout behavior must continue to work.
- External native apps open in their own macOS windows and are never described as broadcast targets.

## Review Focus

- Four agents after project reopen must form a true 2×2 grid, including the fourth quadrant.
- A selected app moved or removed after saving must return an actionable error without freezing Swarm.
- Non-app paths and unsupported platforms must not launch.
- A shared prompt with a stopped or disappearing session must report delivery per target.
- At minimum window size, pane controls and terminal content must remain reachable.

---

### Task 1: Repair grid construction and responsive pane access

**Files:**
- Modify: `src/renderer/components/DockLayout.tsx`
- Modify: `src/renderer/App.tsx`
- Test: `tests/cockpit.electron.spec.ts`

**Interfaces:** `buildAgents(api, agents, columns)` remains the layout constructor. `DockControls.focus()` remains the focused-pane toggle.

- [ ] Add an Electron acceptance assertion for four-pane row and column geometry after composition or a 2×2 grid build.
- [ ] Run the assertion and confirm it exposes the current uneven arrangement.
- [ ] Build each panel below the panel in the previous row, with the first row laid out from left to right. Keep agent order, brief, and harness data intact.
- [ ] Expose focused-pane access in the workspace header and ensure the existing minimum window size does not hide pane controls.
- [ ] Re-run the geometry assertion and existing layout tests.

### Task 2: Add a safe macOS application service

**Files:**
- Create: `src/main/native-apps.ts`
- Modify: `src/main/index.ts`
- Modify: `src/shared/bridge.ts`
- Modify: `src/preload/index.ts`
- Test: `tests/native-apps.test.ts`

**Interfaces:** `NativeAppRecord` has `id`, `name`, `path`, and `installed`. `SwarmBridge.apps` provides `list()`, `choose()`, and `open(id)`; the main process validates every request.

- [ ] Test curated Freebuff and ZCode resolution, user-picked app validation, moved app recovery, and rejection of non-app paths.
- [ ] Implement app discovery from standard macOS application directories with a bounded scan, plus persisted user-picked `.app` records in user data.
- [ ] Implement launch through an argument-array OS invocation or native API, never a shell command string. Return precise errors for missing and failed launches.
- [ ] Wire IPC through the existing `trusted(event)` guard and typed preload bridge.
- [ ] Run the native-app tests and typecheck.

### Task 3: Expose native apps and clarify integration capabilities

**Files:**
- Create: `src/renderer/components/AppLauncher.tsx`
- Modify: `src/renderer/App.tsx`
- Modify: `src/renderer/components/ConnectPanel.tsx`
- Modify: `src/renderer/components/SplashScreen.tsx`
- Modify: `src/renderer/components/Settings.tsx`
- Modify: `src/renderer/lib/sessions.ts`
- Modify: `src/renderer/lib/providers.ts`
- Test: `tests/providers.test.ts`

**Interfaces:** The launcher consumes `window.swarm.apps` and reports errors through `WorkspaceContext.notify`. PTY harness presets include verified Qwen Code and Crush commands, while the UI labels model providers, terminal harnesses, and macOS apps separately.

- [ ] Verify Astryx contracts for each new UI component, then add a searchable launcher with Freebuff, ZCode, other installed apps, and an Add app action.
- [ ] Add launcher access to the workspace header and relevant setup/settings surfaces. Keep the launcher usable in browser preview with an explicit desktop-only state.
- [ ] Expose Qwen Code and Crush as selectable harnesses using their detected commands and keep missing-CLI state explicit.
- [ ] Replace inaccurate local-only copy with wording that distinguishes local workspace storage from remote model traffic.
- [ ] Run provider tests, typecheck, and build.

### Task 4: Improve shared-task delivery and visual hierarchy

**Files:**
- Modify: `src/renderer/components/BroadcastDeck.tsx`
- Modify: `src/renderer/components/AgentTerminal.tsx`
- Modify: `src/renderer/App.tsx`
- Test: `tests/cockpit.electron.spec.ts`

**Interfaces:** PTY delivery continues through `window.swarm.pty.write`. The composer shows selected recipients and per-target delivery results; native apps do not enter the session target list.

- [ ] Add a focused acceptance test for partial broadcast delivery and target count.
- [ ] Make the shared-task composer clear by default, with explicit send behavior and selected-target count; preserve single-session messaging.
- [ ] Tighten pane typography, status, labels, path truncation, and action hierarchy using Astryx props and tokens, including reduced motion and keyboard focus.
- [ ] Confirm all four active terminals remain readable and the renderer remains responsive while app discovery and terminal output run.

### Task 5: Verify the complete macOS workflow

**Files:**
- Modify only files required by observed failures.

- [ ] Run typecheck, unit tests, and the relevant Electron acceptance suite.
- [ ] Launch the development or packaged app and inspect standard and compact window sizes.
- [ ] Verify Freebuff, ZCode, a picked `.app`, and missing-app recovery in separate OS windows.
- [ ] Re-read changed UI files against Astryx rules, register edits with jCodeMunch, and report any remaining limitation.
