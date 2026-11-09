# Windows Port (Core Cockpit) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Install and run the core Sarin's Swarm cockpit on Windows 10 LTSC 2019 and later, x64.

**Architecture:** Small `process.platform === 'win32'` branches in the modules that need them, following the existing style (`defaultShell`, `which`). No platform-adapter layer.

**Tech Stack:** Electron 44, node-pty 1.2 (N-API prebuilds), electron-builder NSIS, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-09-windows-port-design.md`

## Global Constraints

- macOS behaviour must not change. Every new branch is gated on `win32`.
- Each changed line traces to the Windows port (Karpathy: surgical changes).
- No Store, winget, Windows Terminal or PowerShell 7 dependencies.

---

### Task 1: Terminals on Windows without a compiler
**Files:** `package.json`, `package-lock.json`
- [x] Pin `node-pty` to `1.2.0-beta.18`. Verify that it ships `prebuilds/win32-x64/conpty.node` and `conpty/conpty.dll`.
- [x] Gate `postinstall`'s electron-rebuild so it doesn't try to compile on Windows (the prebuilds are N-API).
- [x] Check that `scripts/build-native.mjs` still finds `spawn-helper` on macOS with 1.2's layout.

### Task 2: Kill orchestrated process trees on Windows
**Files:** `src/main/orchestrator.ts`, test `tests/orchestrator.test.ts` (or a new `tests/win-process.test.ts`)
- [x] Test: `treeKillArgs(1234)` returns `['/PID','1234','/T','/F']`.
- [x] On `win32`, `kill(child)` runs `taskkill` with those args; it falls back to `child.kill()` if taskkill fails.

### Task 3: Sample resources on Windows
**Files:** `src/main/resource-sample.ts`, `tests/resource-sample.test.ts`
- [x] Test: Windows-shaped output (`pid ppid cpu kb`) goes through `parseResourceSample` with a Windows scope string.
- [x] On `win32`, run PowerShell 5.1 with a `Win32_PerfFormattedData_PerfProc_Process` query and an 8s timeout.

### Task 4: Window, tray, notifications and CLI launch
**Files:** `src/main/index.ts`, `status-surface.ts`, `provider-scan.ts`, `orchestrator.ts`, `models.ts`, `provider-diagnostics.ts`
- [x] Window controls: no change needed, because the app draws its own.
- [x] Run npm `.cmd` shims through node, never cmd.exe (`launchCommand`).
- [x] Whiten the tray glyph on Windows and set the AppUserModelID.

### Task 5: Platform-correct interface
**Files:** `ShortcutSheet.tsx`, `Settings.tsx`, `SettingsServices.tsx`, `SplashDetected.tsx`, `SidebarTools.tsx`, `AppLauncher.tsx`, `App.tsx`, a small `lib/platform.ts`, tests.
- [x] Test: `keyLabel('⌘','win32') === 'Ctrl'` and `keyLabel('⌘','darwin') === '⌘'`.
- [x] Hide the macOS-apps settings, Spotify and native launchpad tabs on `win32`, and make the copy neutral.

### Task 6: Windows packaging
**Files:** `package.json` (build.win / nsis), `build/icon.ico`
- [x] Generate `build/icon.ico` (16–256 px) from `build/icon-1024.png`.
- [x] Add `win`/`nsis` config: x64, per-user, `icon.ico`, unpack node-pty, no mac helper. Add a `package:win` script.
- [x] Cross-build on Linux and inspect the installer contents.

### Task 7: Verify
- [x] `npm run typecheck`, `npm test` (the pre-existing Linux-only failure in `native-control.test.ts` is noted, not hidden).
- [x] Hand over the installer with an on-device checklist for LTSC.
