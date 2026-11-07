# Orchestrator audit — October 25, 2026

The source now discovers Claude's existing local sign-in, delegates plain-language briefs to eligible agents, and displays the current mode below the task editor. Build is the default. Ctrl+Tab cycles modes and Ctrl+Shift+Tab cycles backward while the editor is focused, preserving the brief and focus. The mode buttons were removed.

## Confirmed causes

- Claude was installed and `claude auth status` reported `loggedIn: true`, but provider discovery only recognized an environment token or a plaintext credentials file. A Keychain-backed sign-in therefore disappeared from the orchestrator chooser.
- A saved failed run contained a coordinator-generated target ID with a mistyped UUID segment. The plan validator correctly rejected it, but the repair prompt supplied only “invalid task,” without identifying the target or supplying the rejected plan.
- Claude used buffered print output. Worker status could say “Working” before a final response appeared, and task output required expanding raw logs.
- Other saved runs failed before dispatch because an OpenCode connection reset or a Codex model was rejected by the account. Those external failures cannot be resolved by marking the run successful or silently substituting a different provider.

## Changes

- Use the bounded, local `claude auth status` command when file/environment discovery misses Claude access. Keep only the boolean sign-in result; account metadata and tokens are not exposed to the renderer.
- Decode Claude's supported streaming output into readable text/tool progress and a separate final response. Unanswered permission requests are denied explicitly; permission modes and plan validation remain enforced.
- Display recent output in running assignment panes, with clear failures for missing final responses, malformed output, denied tools, and CLI errors.
- Identify unknown target IDs precisely and include the rejected plan in the existing bounded repair attempt.
- Store task mode separately from prompt text and change it with Ctrl+Tab. The standalone parser retains slash-command support; the composer uses its explicitly selected mode.
- Replace a pre-existing fixed 300 ms filesystem-watcher test delay with a bounded poll for the same invalidation assertion.

## Verification

- `npx vitest run --maxWorkers=2 --reporter=dot`: **280 tests passed across 48 files**. The default unbounded parallel run can time out in the pre-existing filesystem-watcher test; that test also passed in isolation. No assertions were removed or changed in this update.
- `npm run build`: passed TypeScript, native helper build and Electron production builds.
- Source Electron tests: **3 passed**, covering setup/model choices and both Codex/Claude delegation paths. External models are fixtures; real IPC, process spawning, two concurrent builders, dependency gating, file writes, result validation and persisted history run normally.
- Packaged Electron tests: **3 passed**, including a Claude tool-permission denial with process exit code 0 that must still fail the run.
- Live Claude account: a real planner assigned two different builder targets, both wrote their files, a dependent reviewer returned `REVIEW: PASS`, and the controller completed. Independent Node assertions verified `alpha.txt === 'ALPHA'` and `beta.txt === 'BETA'`, including exact bytes. The full run completed in 71 seconds; see [live-smoke.json](live-smoke.json).
- Live Task UI after the mode update: entered one brief into the actual composer, verified Build/Fix keyboard cycling, and clicked Run task with no provider or execution fixtures. The planner assigned two real Claude builders and two dependent peer reviews to opposite agents. All four assignments completed before controller verification. Node assertions checked the actual file bytes and that each review started after its dependency finished. See [live-ui-smoke.json](live-ui-smoke.json), [current mode](live-ui-build-mode.png), and [completed delegation](live-ui-delegation.png).
- Real packaged discovery, with no provider IPC fixtures: Claude was found, selectable in setup, and saved with its CLI default model.
- The user's app was configured through its normal setup UI to use Claude Code with the CLI default model, retaining four parallel workers. The previous OpenCode selection had recorded provider failures. Saving this selection did not launch or send any work.
- After installing and reopening the updated app, native macOS keyboard input confirmed Ctrl+Tab changes Build to Fix and Ctrl+Shift+Tab returns to Build, with focus retained in the text box. Claude Code with the CLI default remained selected after restart.

See [the composer and completed assignments](delegation-claude.png) and [actual Claude discovery](actual-claude-discovery.png).

Claude CLI interfaces were checked against the installed CLI and the official [CLI reference](https://code.claude.com/docs/en/cli-reference) and [programmatic execution guide](https://code.claude.com/docs/en/headless).

Gemini, Qwen and OpenCode were not exercised against live accounts. Provider outages, quotas, unavailable models and CLI tool permissions can still stop a run and are reported as errors. The build reports existing font-resolution and large-chunk warnings.

## Installed build

`/Applications/Sarin's Swarm.app` was replaced only after confirming it had no running processes. The previous app was retained in a temporary backup (see [install-verification.json](install-verification.json)). User settings and projects were retained.

Final checks after signing: all three packaged Electron tests passed again; all 17 compiled output files matched the packaged archive; strict app and native-helper signature verification passed. The installed archive hash matches the tested package. See [package-verification.json](package-verification.json).

This is an Apple Development-signed ARM64 build. electron-builder explicitly skipped notarization because notarization options were unavailable.
