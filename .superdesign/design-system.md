# Sarin's Swarm — black on black

## Product
Local Electron desktop workspace for parallel coding agents, with React, dockview terminal panes and xterm. One renderer route, with first-launch setup and settings dialogs. Known harnesses: Claude Code, Codex CLI, OpenCode, Gemini CLI, Aider, local shell, custom command. Provider discovery and terminal launching exist; project records, project creation IPC and per-agent setup assignment must be implemented. Never depict real token counts or spend: the app only measures PTY output. Draft data is illustrative.

## Current baseline (reproduction only)
Use the existing source styles exactly: system sans; SF Mono; dark blue-neutral chassis, silver accent, cyan glass lens only on welcome. Compose is a 600px centered dialog with title, 3-column count choices, numbered brief fields and Skip/Spawn footer. Background is monochrome halftone. Source is the authority for exact current values. Freeze the compose view for review; do not reproduce its accidental 1.3-second disappearance.

## Requested visual direction (redesign)
Modern, cozy black-on-black command center. Neutral blacks and warm charcoal, no blue cast, neon, cyan, or decorative gradients. Window #050505, shell #090909, panels #101010, raised #171717, hover #202020. Borders #272727, strong #454545. Primary text #f5f5f5, secondary #b8b8b8, muted #929292. White primary action with black text. Use a restrained cool-white glow only on focused controls and genuinely live signals; keep it soft, small, and sparse. Only restrained green #71bb91, amber #d6b36a and red #d97d76 for actual state. System sans UI; SF Mono for paths, commands and agent indices. Type scale 11/12/13/14/16/20/28/36. Spacing 4/8/12/16/24/32/48. Radius 6/8/12/16. No card-wrapped data rows. Thin separators, cozy charcoal surfaces, clear live hierarchy, compact useful controls.

## Workspace command center
Keep the product's real project navigation on the left. Make the center the command surface: concise project/status header, truthful agent/run/task metrics, an execution timeline based only on recorded task timestamps and states, the actual docked agent workspace, and a persistent dispatch composer. Use the right rail as a compact live terminal/agent feed based on real events and PTY telemetry; never invent token counts, throughput, chain/Web3 status, or simulated output.

## Frame budgets
Desktop viewport 1440 x 960. Workspace titlebar 52px, left nav 224px, toolbar 48px, optional bottom broadcast 56px; central dock gets remaining area. Setup centered up to 1000px wide with 232px progress/summary rail and flexible 704px form, bounded height and independent scrolling. Settings up to 1080px with 224px section nav, 856px controls; two-column previews collapse at 900px. Narrow windows retain all form actions in a sticky footer. UI should use available viewport without excessive decorative framing.

## Setup flow
Project -> Agents -> Review. Choose recent project or open existing directory; create project asks name and parent directory and previews resulting path. Agents 1-24, defaults and per-agent overrides, harness select with installed/unavailable states, optional brief, CLI/provider rescan and custom command. Include provider configuration access. Review summarizes project path, exact count, harness mix and arrangement. Primary action Create workspace prepares terminals; explicit play starts commands. Setup never auto-dismisses. Closing incomplete first run must not mark it complete. A successful setup persists it; later startup follows saved preference. Reopen via project switcher and settings.

## Settings
Appearance: black defaults, preset/custom accent, density, border contrast, corners, reduce motion, optional visual effects, live preview. Terminal: font family/size, line height, cursor style/blink, scrollback. Agents: default count/harness and new-agent behavior. Projects & startup: current project, directory, show setup on launch versus reopen project, reopen setup. Layouts: grids, split/focus, save/rename/load/delete. Providers: detected CLIs and connected providers, add/rescan. Every control must have a defined persisted effect; unavailable operations show an explanation. Reset scoped to current section.

## Accessibility and motion
Readable neutral text, visible focus, semantic labels, keyboard-operable selects and toggles, focus trapped in dialogs with return to trigger. Reduced motion respected; no splash timeout, autoplay wallpaper or distracting shader by default. Transitions 120-180ms, subtle opacity only.

## Implementation constraints
Follow AGENTS.md: Astryx AppShell/SideNav, layout and form components, tokens for styling; install core and import reset.css and astryx.css at entry. Discover all props via CLI; current app has no Astryx package. No new raw div/span layout or Tailwind implementation. Existing integrations remain real. No unrelated branding asset exists in examined UI: preserve product name and existing Lucide Boxes symbol only where appropriate, do not invent a logo.
