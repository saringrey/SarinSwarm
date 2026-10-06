# Swarm workspace and native app launch design

Date: 2026-10-05
Status: Design approved in conversation; written spec awaiting review

## Purpose

Sarin's Swarm is a local macOS workbench for running several coding agents in parallel. Its main workflow is to send one task to a selected set of compatible agents, watch their sessions side by side, and compare what they produce. Users can also give each agent a separate brief. The interface should feel precise, fast, and quiet: a clean, brutal workspace where terminal content has priority over decoration.

## Observed starting point

The running app has four composed agents, per-agent briefs, a broadcast composer, terminal controls, project setup, layout presets, and appearance settings. The visible four-agent arrangement is uneven: the upper panes take most of the window, lower panes are compressed and clustered to the left, and part of the lower-right workspace is empty. Settings show three model providers and several installed CLI harnesses, but these are mixed together in setup. Freebuff and ZCode are installed macOS apps and are not available from the workspace. Setup also says that nothing leaves the machine, which is too broad when a selected agent connects to a cloud model.

## Scope

1. Repair the default four-agent layout and its responsive behavior.
2. Refine the workspace visual hierarchy and interaction quality using Astryx components and tokens.
3. Add a native macOS app launcher with first-class Freebuff and ZCode entries and a path for other installed `.app` bundles.
4. Make provider, CLI harness, and native app capabilities clear in setup and workspace controls.
5. Strengthen shared-task dispatch, per-agent control, status, error feedback, keyboard access, and session persistence where they directly support parallel work.

This work does not require embedding another app's window inside Swarm or claiming control of a native app's prompt or output without an actual integration. It does not introduce new model credentials or silently install agent tools.

## Interaction model

### Workspace frame

The default arrangement is a true two-column, two-row grid. All four slots have equal initial width and height after accounting for the app header and bottom composer. Each slot has a stable minimum usable size. At narrower widths, the workspace offers a focused-pane view or scrollable grid instead of compressing terminal content below that minimum. Resizing the window or a divider preserves a coherent grid. A saved layout restores the arrangement and pane assignments but does not auto-start agent processes.

The frame uses a compact project/header region, a restrained agent list or navigation region, the grid as the dominant region, and a persistent shared-task composer. Region sizes are budgeted before content. Structural pane borders are crisp and low contrast; panes are not card-wrapped. Controls use one consistent height. Status is conveyed with a status dot and text, never color alone. The visual system uses Astryx tokens, its reset and theme styles, and component props before custom styling. Motion is short, purposeful, and disabled when reduced motion is set.

### Agent pane

Each pane shows its assigned harness, numbered identity, process state, brief, terminal, and concise launch/stop/focus actions. Starting, running, exited, failed, and unavailable states are distinguishable. An unavailable harness gives the reason and a route to configuration. Pane focus, terminal keyboard input, and divider drag do not interfere with one another. Destructive actions such as clearing terminal history are labeled clearly and remain local to the selected session.

### Shared task and comparison

The composer targets selected compatible CLI sessions and shows its target count before sending. A user can send one task to all selected agents or address one pane. Existing per-agent briefs remain available for independent work. The app records which task was sent to each session and makes resulting terminal sessions easy to inspect side by side. Native external apps are not broadcast targets unless a later, explicit integration supports sending to them. Empty, stopped, and unavailable targets are reported without blocking compatible ones; the user can see which sessions received the task.

### Native macOS apps

An `Open app` action provides a searchable list of supported installed apps. Freebuff and ZCode have recognizable entries when installed. Users can add another installed `.app` bundle through a system picker; the choice is saved by stable app identity and validated when used. Launching an entry asks macOS to open or focus that app in its own window. Swarm reports a missing, moved, or failed app with a recovery action. Opening a native app does not claim that Swarm controls its session, and closing a Swarm pane does not terminate the external app. User supplied paths or names are never interpolated into a shell command.

### Integration catalog

Setup and settings present three distinct kinds of connection:

- **Model provider:** credential or subscription access to a model service.
- **CLI harness:** a local executable that Swarm can launch in a terminal pane and potentially send input to.
- **macOS app:** an installed application Swarm can open in a separate window.

Each entry shows availability and supported actions such as launch, terminal input, or shared-task dispatch. Existing Claude Code, OpenCode, Codex CLI, Gemini CLI, Aider, local shell, and custom command behavior remains intact. Detected harnesses such as Qwen Code and Crush should be selectable when their launch contract can be verified. A generic custom-command route and the native app picker cover additional tools without a misleading promise that every provider has the same control surface. Scanning is user initiated or bounded at setup; it must not stall rendering.

## Architecture boundaries

The renderer owns presentation, pane focus, layout state, and accessible interactions. The privileged desktop side owns process creation, installed-app resolution and launch, and the existing project/session persistence boundary. The renderer calls a narrow typed interface for installed-app discovery and launch; it cannot execute arbitrary shell text from display labels. CLI sessions and native app launch requests are different operation types. Capability metadata drives whether actions such as broadcast, stop, or open are shown and enabled.

Work that depends on the current source structure will be planned after code navigation through the repository's required jCodeMunch MCP. The implementation plan will name actual modules and tests only after that inspection. If Astryx package setup is missing in the source checkout, restore it before changing UI components; the initial `astryx build` command currently reports that `@astryxdesign/core` cannot be found.

## Error and recovery behavior

Missing CLI: keep the pane configured, show unavailable status and a configuration action. Failed CLI launch: show the process error without losing the brief. Missing `.app`: keep its saved entry and let the user locate it again or remove it. Failed native launch: report the OS error and allow retry. Partial shared-task dispatch: show per-target delivery state. Persisted layouts with removed tools open safely and request reconfiguration. No failure in discovery or app launching should freeze the renderer or block existing terminals.

## Acceptance criteria

- Four new or restored agent panes form an even 2×2 grid at a standard desktop window size, with no unused quadrant or overlapping controls. Resizing and divider movement keep panes usable; smaller windows can switch to focused view.
- The visual hierarchy remains legible with four active terminals, long project paths, long harness names, and mixed process states. All interactive controls have accessible names, visible focus, and keyboard operation.
- Freebuff and ZCode appear when installed and open in separate macOS windows from Swarm. A user-selected `.app` can also be saved and launched. Missing and failed launches have clear recovery paths.
- Provider access, CLI control, and native app launch are labeled as different capabilities. The shared-task composer targets only sessions that support input and reports partial delivery accurately.
- Existing CLI launch, terminal I/O, per-agent briefs, project selection, saved layouts, and manual process start continue to work.
- Setup copy accurately describes local storage and the possibility of remote model traffic. App launch and provider scanning do not block the UI.
- UI code uses Astryx components and tokens according to project guidance. The result is checked in the running app at desktop and compact window sizes, with reduced motion enabled and disabled.

## Verification plan

After implementation: run the project build and relevant existing tests; manually exercise four-pane resize, focus, CLI launch and stop, shared-task targeting, layout restoration, Freebuff and ZCode launch, a picked `.app`, and missing-app recovery. Capture and inspect the running UI at standard and compact sizes. Stop optional testing after these risks are resolved.
