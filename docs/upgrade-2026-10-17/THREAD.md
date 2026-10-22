# All-ten app upgrade

Objective: implement the five approved UI improvements and five feature improvements while preserving existing behavior and shipping a verified local app/DMG.

## Surfaces
- Editable: application source, new feature tests, release documentation/config.
- Locked baseline: existing test files listed in locked-baseline.json; never weaken assertions to approve this upgrade.
- Append-only: this thread and results.jsonl.
- Human controlled: credentials/permissions, destructive external actions, commits/push/merge/deploy. New product controls must require deliberate user action for recovery, staging/rollback and provider changes.

## Acceptance
1. Composer collapses during a launched run and expands to steer, keyboard accessible.
2. Glass contrast follows scenery with readable controls and reduced-motion support.
3. Real agent/task states distinguish working, waiting, blocked/reviewing and finished.
4. Active pane visible without making other terminal content unreadable.
5. Searchable keyboard palette navigates agents/apps/layout/settings.
6. Native input tests verify actual intended receiver and zero cross-target events; capture/background playback issues have truthful visible state and recovery.
7. Interrupted runs preserve briefs/results and offer explicit subset resume/discard, never silent restart.
8. Project-scoped attributed diff review, overlap warnings, guarded selective stage/rollback with evidence.
9. Provider diagnostics offer actionable fixes and explicit safe connection tests; renderer never sees secrets.
10. Measured resource visibility, concurrency caps, honest reported/estimated/unavailable spending and enforceable limits where coverage permits.

## Ownership
- ui_upgrades: composer/state/focus/adaptive glass and motion; owned renderer files.
- harness_runtime: durable recovery, scheduling/usage limits; owned backend files.
- review_diagnostics: safe Git review and provider diagnostics modules.
- root: IPC/contracts, palette and feature UI, native receiver verification, integration, tests and release.

GUI/native test resource is exclusive to root; child agents use headless unit checks only. Keep all existing tests locked. New acceptance tests may be added; report failed trials and pruning decisions below.

## Integration checkpoint
All ten feature paths are implemented. Original-test inventory capture raced creation of the new agent-status test; the original manifest is preserved unchanged, and that new feature test is explicitly outside the pre-upgrade locked inventory. Every other baseline file hash matches. The full unit suite passes 223 checks/32 files. A type-only mock NativeImage fixture mismatch was corrected in the new native regression test.

Independent audit found and reproduced unsafe wildcard staging, stale staging and credential reflection; fixes passed the new audit regressions. Selected saved-provider key unsealing is isolated in main, review mutations serialize against launches, and failed optional review baselines preserve execution with unsafe mutations disabled.

## Final verification
223 unit tests pass after integration. The new Workspace Tools desktop test passes real persisted limits plus explicit recovery, diff-selection and diagnostic UI decisions using labeled IPC fixtures. Real disposable-project and recovery unit tests verify backend semantics. The native receiver desktop test passes the actual IPC/helper/capture path with two AppKit receivers and background audio progression.

Historical interface/workspace tests still expect the removed `Set up later` label and old static glass opacity. They remain unchanged; current contract checks are added separately. Desktop verification exposed a CSS token scope issue in adaptive tint; the sampled panel token now resolves on the launch surface and honors the selected surface color.

## Shipped
The current four packaged Electron checks passed. Final serialized unit run passed 223/223 tests. The DMG and mounted bundle passed strict signing/integrity/hash checks; all nine compiled files match the archive. Replaced and verified /Applications, ~/Applications and release/mac-arm64 app copies, retaining the verified prior bundle backup. See RELEASE.md for the exact coverage and historical test failures.

## October 18 visual follow-up
Enlarged setup controls and unified spring glass materials across actions, form fields, menus, tooltips and confirmation surfaces. Verified and installed the new glass-20261018 package in all three locations. Retained the active previous /Applications bundle and left its process running; restart is required for the new renderer. Detailed checks and the intermittent native resize trial are recorded in docs/glass-2026-10-18/RELEASE.md.
