# Orchestration audit · 2026-10-21

Scope: task instructions → mission parser → available targets → preload/IPC → main-process launch → coordinator planning → validated dependency graph → owned worker processes → reviewer gates → controller verification → persisted history and visible assignment panes.

## Findings fixed

1. Ordinary email addresses and scoped packages were interpreted as agent pins, and every request lost newlines/indentation. Standalone pins still resolve/fail closed; ordinary request formatting remains intact.
2. Unsupported interactive runtimes and absent CLI installations were submitted with all workers, which could reject the entire run before planning. The tasking pool now includes installed supported headless workers. Custom interactive commands remain outside that pool because no headless argument template is available from those sessions.
3. A malformed/incompatible coordinator plan failed immediately. Read-only plan validation now feeds the rejection back within the existing retry budget, before any assignment is dispatched. Plans include each target's supported roles, and parsing rejects read-only roles on write-only harnesses.
4. Read-only workers could explicitly report blocked/unverified yet unlock dependent implementation; plan/review controllers could report blocked yet complete the mission. Explicit failed verification now stops progress. Legacy unstructured read-only findings remain supported; writer/controller implementation completion still requires structured acceptance evidence.
5. Any REVIEW: PASS anywhere in accumulated output could override a later REVIEW: BLOCK. The final review verdict now gates task completion and dependent work, plus final integration.
6. Dependency failures in reverse-listed graphs left transitive dependents queued. Failure propagation now settles the full blocked chain. The run surfaces its original failure rather than only a dependent's generic failure.
7. Workflow pane assignment callbacks watched only run ID/task count, leaving panes on their first task. They now track task identity, target and status. Dependency handoffs include parsed results alongside bounded raw output.
8. Secret redaction considered saved-provider values only. Inherited credential environment variables are now redacted from streamed output and persisted history too, with a real spawned-process regression.
9. A failed planning run could disappear from the tasking editor's feedback while the error was available only in Activity. Failures are now announced directly in tasking. Explicit CLI error lines take precedence over unrelated trailing MCP/diagnostic noise.

## Verification

- Before fixes: original suite passed 234 tests / 34 files. New audit regressions reproduced 10 failures; the inherited-credential process check separately reproduced one failure.
- After fixes: npm test passed 245 tests / 35 files, including all 11 added audit regressions and the existing scheduler, concurrency, pause/resume, cancellation/drain, recovery, ownership and approval checks.
- npm run build passed native helper compilation, TypeScript, and main/preload/renderer builds. Existing optional Coders Crux font resolution warning remains.
- Desktop regression submits an actual typed request through the normal composer/bridge/IPC with two workers backed by a local fixture CLI. It verifies automatic worker/role assignments, concurrent disjoint work, dependency handoff, review and controller verification, actual file contents, durable completed history, latest assignment panes, filtering unsupported/unavailable targets, and visible model failures despite diagnostic noise.
- Original locked baseline test files were not edited (the previously documented agent-status snapshot mismatch remains).

## Live provider evidence and limits

The actual Codex CLI (0.151.0, ChatGPT sign-in) rejected its configured default model gpt-6-luna before planning. A connection-only probe using the CLI's clean default gpt-5.6-sol succeeded. A separate real orchestrator run explicitly selected gpt-5.6-sol for this disposable test, generated a builder/reviewer graph, and completed the builder. Its reviewer then failed with HTTP 429 after bounded retries; integration did not run and the run remained failed. No saved user model preferences or CLI configuration were changed. Independently rereading the generated two tiny files and executing node add.test.cjs exited 0.

Evidence: live-cli-default-failed.json, live-smoke.json, live-smoke-verification.json, delegation.png. These records establish live planning and builder execution plus correct provider-failure handling; they do not establish a successful complete live provider workflow. The deterministic desktop regression covers the complete pipeline without model quota/network dependence.

Other model/provider CLI integrations and native app automation were not live-validated in this audit. Managed resource coordination remains distinct from an OS sandbox for arbitrary external tools. Packaging remains ad hoc signed and unnotarized.

Final source Electron checks: 4 passed (tasking delegation/failure, orchestrator setup, tasking minimize, workspace recovery/review/diagnostics). Release build and all 245 unit tests also passed after the final changes.

## Release verification

Packaged Electron: all 4 targeted desktop checks passed. Strict app/helper codesign, DMG integrity and mounted archive/icon/helper hashes passed; all 9 compiled files match the signed archive. Verified source fingerprints remained unchanged through packaging. Installed at /Applications/Sarin's Swarm.app, with the previous app archived to a verified ZIP and moved to Trash. Staging app removed; only the latest installed copy remains outside Trash in the app/release locations. Existing app processes were left running; restart to load this update.
