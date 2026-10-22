# Swarm command environment verification

## Scope

Preserve the existing Electron/React workspace, saved projects, notes, provider
configuration, shell sessions and macOS app surfaces. Finish input alignment and
isolation before extending workflow execution and the command UI.

## Native diagnosis and correction

- Capture frames can include transparent or black borders. Pointer mapping uses
  the displayed video rectangle, aspect fit, calibrated frame insets, normalized
  window coordinates and current Quartz window geometry. No fixed pixel offset.
- Dockview group activity can leave multiple panels individually active. Manual
  input now checks the workspace's selected panel ID, with pointer release when
  selection changes.
- Hover and resize previously changed a sibling window's native focus. Only
  deliberate input and menu actions focus the target window. Manual actions
  return focus to the explicit Swarm process and reject unrelated foregrounds.
- A prepared window stores its process ID. The helper validates that identity
  again before input; window replacement cannot silently redirect an event.
- Direct process delivery bypasses WindowServer's window-local coordinate and
  window-ID fields. The helper now supplies both before posting to the exact PID.
  AX focus resolves the exact window number, including overlapping sibling windows.
- Renderer drag throttling could discard the final move. Mouse-up now flushes the
  final drag location before releasing the button.
- Exclusive automation ownership is per app process, including sibling windows.
  Manual input and resizing are blocked during ownership. A held pointer must be
  released before another task can acquire the app.

These are captured native windows with real targeted input, not child NSWindows
embedded in Electron. Window-local pointer dispatch currently depends on the
macOS `CGEventSetWindowLocation` and `_AXUIElementGetWindow` SPIs. The first supplies
window-local event coordinates; the second disambiguates AX windows with identical
bounds. Unsupported versions fail visibly rather than falling back to desktop input.
Screen Recording allows live capture; Accessibility allows targeted input,
menus and window sizing. Observation does not require input permission.

### Input route and coordinate spaces

`NativeAppPane` → shared pointer mapper → preload `native.input` → main-process
validation/ownership → persistent `SwarmControl` helper → exact AX window and PID
→ targeted Quartz event. The fixture separately records the receiving NSView event.

| Space | Units and origin | Conversion |
| --- | --- | --- |
| Pointer client position | CSS pixels, viewport top-left, Y down | Subtract displayed video rectangle |
| Aspect-fit video | CSS pixels, centered frame, Y down | Remove letterboxing and divide by fit scale |
| Capture frame | Video pixels, frame top-left, Y down | Remove calibrated capture borders |
| Normalized native window | Unit fractions, window top-left, Y down | Shared mapper; reject outside content for new input |
| Quartz window/desktop | Logical points, current window origin, Y down | Multiply by fresh native width/height, add current origin |
| Native event window location | Logical points, window-local Quartz coordinates | Supply location and exact window identity to targeted event |
| Fixture view | AppKit points, Y up | Ground truth converts to window top-left for comparison |

Frame dimensions and CSS dimensions remain separate; Retina pixels are never added
directly to logical desktop points. Calibration waits for consecutive matching frames
after resize. Drag events remain bound to the initiating pane; selection changes,
blur, cancellation, and unmount release the held button. Automation leases block
manual input to all sibling windows in the leased process.

### Opt-in diagnostics

- Renderer: set `localStorage['swarm.native.debug'] = '1'`, then reload the app.
- Main/helper: launch with `SWARM_NATIVE_DEBUG=1`.
- `native.mapping` records pane/selected-pane IDs, client position, displayed video
  rectangle, frame size, calibrated borders, fit scale and normalized result.
- `native.input.posted` records request ID, exact window/PID, event kind/type,
  dispatch mechanism, current bounds, and final global/local pointer coordinates.
  A post record means dispatched, not proof of receiving application behavior.
- Each source is throttled to four records per second and capped at 512 records
  per helper session/pane mount. Typed text, key characters and credentials are omitted.
  Default operation produces no diagnostic records. Remove both flags to disable.

## Execution and interface

- The setup launch button remains exclusive to the splash workflow.
- The persistent workspace command bar sits above the docked panes. Commands
  create task graphs rather than broadcasting input to visible apps.
- Tasks expose dependencies, assigned agent, attempts, actual timing, resources,
  structured results and event history. Prior task panes remain bound to their
  original run when another workflow starts.
- Pause, resume, approval, retry and reassignment use main-process execution
  methods. Cancellation drains child processes before releasing ownership.
- Native operations are not blindly retried. Results without verification are
  identified as unverified, even when an executable exits successfully.
- Resource coordination governs Swarm's managed jobs. It is not an operating
  system sandbox for arbitrary external tools or another app editing a file.

## Skills installed

The reviewed installer `/Users/grey/Downloads/install-swarm-skills.sh` installed the
six supplied core skills locally and globally. Four focused specialization skills
were added using the existing skill format. All ten local/global files were compared
byte-for-byte successfully:

- root-cause-debugging
- macos-native-control
- parallel-agent-orchestration
- premium-ui-engineering
- test-and-verify
- observability-and-recovery
- macos-coordinate-space-engineering
- macos-input-isolation
- macos-app-display-architecture
- macos-pane-interaction-tests

Locations: `.agents/skills/<name>/SKILL.md` and
`/Users/grey/.agents/skills/<name>/SKILL.md`. The managed AGENTS.md block routes
native work through the specialized skills.

## Primary changed files

| Area | Files |
| --- | --- |
| Native targeting, focus and coordinates | `native/SwarmControl.swift`, `src/main/native-control.ts`, `src/renderer/components/NativeAppPane.tsx` |
| Coordinate and real receiver regressions | `tests/pointer-mapping.test.ts`, `tests/native-pointer-check.py`, `tests/native-pointer.electron.spec.ts`, `tests/native-launch.electron.spec.ts`, `tests/mixed-programs.electron.spec.ts` |
| Interrupted build recovery | `src/main/orchestrator.ts`, `src/main/orchestrator/types.ts`, `src/main/orchestrator/task-graph/index.ts`, `scripts/build-native.mjs` |
| UI verification and footer | `src/renderer/components/Sidebar.tsx`, `tests/cockpit.electron.spec.ts`, `tests/typography-hover.electron.spec.ts` |
| Skill routing | `AGENTS.md`, the ten local/global skill directories listed above |

## Build recovery

- The selected node-pty spawn helper had mode 0644 in the development dependency.
  This caused `posix_spawnp failed`. `scripts/build-native.mjs` now resolves the
  actual loader-selected helper and restores executable mode before building.
- An interrupted orchestrator extraction left an incorrect bridge import, missing
  task-graph exports and a runtime class truncated after its process-stop method.
  The missing methods were recovered from the previously tested snapshot, retaining
  the extracted task graph and restoring the reassignment cleanup guard. The existing
  39 orchestrator regression tests pass against this repaired module arrangement.
- Runtime read-only assignments reject unsupported harnesses. Restart recovery
  cancels interrupted work, clears stale ownership and preserves saved evidence.

## Verification record

| Command | Latest result | Evidence |
| --- | --- | --- |
| `npm run build` | PASS | `/tmp/sarin-stable-build.txt` |
| `npm run test` | PASS: 179 tests, 22 files | `/tmp/sarin-stable-unit.txt` |
| `python3 tests/native-pointer-check.py` | PASS: real receiver and diagnostics | `/tmp/sarin-native-debug-verified.txt` |
| `caffeinate -di npm run test:electron -- --retries=0` | PASS: all 35 tests, no retries or skips, 1.9 minutes; includes a fresh build | `/tmp/sarin-final-electron.txt` |
| `caffeinate -di npm run test:electron -- tests/mixed-programs.electron.spec.ts --retries=0` | PASS: ZCode, Freebuff, two shells, capture and pane replacement | `/tmp/sarin-mixed-diagnostic.txt` |
| `npx electron-builder --dir --config.mac.identity='Apple Development: greyuwu@outlook.com (HXS2WF46R2)' --config.mac.type=development` | PASS | `/tmp/sarin-signed-package.txt` |
| `codesign --verify --deep --strict --verbose=2 <bundle/helper>` | PASS; leaf certificates match the selected signing identity | `/tmp/sarin-package-verification.txt` |
| Packaged Electron + `/tmp/sarin-packaged-pty-check.cjs` | PASS: real shell starts with the packaged node-pty helper | `/tmp/sarin-package-verification.txt` |
| Packaged Electron + `/tmp/sarin-packaged-source-check.cjs` | PASS: every compiled main, preload and renderer file matches the signed bundle | `/tmp/sarin-package-source-verification.txt` |
| `caffeinate -di node /tmp/sarin-signed-permission-check.cjs` | PASS: Screen Recording granted, Accessibility true, real window previews available | `/tmp/sarin-signed-permission-check.txt` |
| `caffeinate -di node /tmp/sarin-independent-input.cjs` | Live signed-app smoke check: both real panes connect, distinct unsent markers observed, no input alerts after Freebuff recovery | `/tmp/sarin-independent-input.txt`, `/tmp/sarin-native-*.png` |

The real native fixture covers seven click/scroll points at two window sizes,
left/middle/right drags and double-click counts, interleaved click histories,
overlapping same-process windows, a second app process, hover/resize focus stability,
explicit focus return, stale manual foreground, mismatched PID, closed windows and
bounded routing diagnostics without typed text. It measures actual receiving NSView
coordinates and event window IDs, not only mocked dispatch calls.

The mapping unit tests additionally cover exact content corners, negative origins,
Retina frames, capture insets, letterboxing, invalid geometry and resize round trips.
A locked-Mac fixture run failed because loginwindow owned foreground; the unlocked
rerun passed. This was an environmental block, not an offset adjustment.

Earlier native Electron failures occurred while macOS reported
`CGSSessionScreenIsLocked=Yes`. An unlocked full run then passed 34 checks but one
mixed capture startup failed. Failure diagnostics were added without relaxing its
assertions. Its focused rerun passed, followed by a fresh complete run with all 35
checks passing and retries disabled. The theme reload check now waits for the resumed
workspace before sending the settings shortcut.

The mixed native captures measured 1238 × 1280 and 1440 × 960 at 60 fps, with 108
frames and zero dropped frames in each measurement interval. The real TextEdit check
captured 2478 × 1226 with Retina scale 2 and exercised mouse, typing and save shortcuts.
The app-launch/input-routing fixture in `native-launch.electron.spec.ts` uses mocked
IPC; the receiver fixture, titled-window Electron test, mixed captures, TextEdit test,
and signed Freebuff/Cline smoke check use real macOS windows. These evidence levels
must not be conflated.

The signed arm64 bundle is at `release/mac-arm64/Sarin's Swarm.app`. Bundle and
native-helper signatures passed strict validation; their leaf-certificate SHA-1
matches `340C52F167074298BF1D2593FDF4E96E099FD457`. The packaged runtime started a
real zsh PTY successfully. The signed app reports both required permissions and
enumerates real window previews. All 75 recorded source fingerprints remained
unchanged through the final full suite; the compiled files also match the signed bundle.

### Actual Freebuff/Cline observations

A separate signed instance with a temporary profile launched both programs through
the real Mac Apps launcher. Captures were 1440 × 1146 (Freebuff) and 1238 × 1146
(Cline). Clicks in their respective draft fields and keyboard input delivered distinct
`FREEBUFF-ONLY-SWARM` and `CLINE-ONLY-SWARM` markers. The observed drafts contained
only their own markers; Cline stayed empty during the Freebuff stage. No message was
submitted. Both drafts were cleared, and the test restored the native window sizes
it recorded before launching the panes.

Freebuff's renderer was already stopped before the first input attempt. Its own
recoverable alert and macOS `EXC_BAD_ACCESS` renderer report confirm that failure;
Swarm rejected keyboard focus instead of redirecting input to Cline. Reloading the
saved Freebuff window recovered it. A repeat input check produced no routing alerts.

Freebuff's captured draft refreshed late while its native window was behind Swarm;
the marker became visible when it was selected again. The smoke script's screenshots
were reviewed visually, not through automatic text assertions. This confirms actual
target delivery and the tested isolation, but does not establish instantaneous
background repainting or a latency guarantee. Full scroll/drag/lifecycle isolation
is proven by the real receiver fixture rather than exhaustive third-party app checks.

The original workspace's four programs, briefs and saved Notes remained present.
Before its permission restart it reported zero running agents, corroborated by the
process tree. That idle main instance was then quit and the signed bundle reopened.
macOS locked again after the completed checks, preventing a final inspection of that
reopened main window. The fresh signed test instance had already verified both grants.

## Freebuff/Cline manual check

1. Add Freebuff and Cline through **Add agent → Mac Apps**, selecting their exact windows.
2. Enable input in both panes. In Freebuff, click its draft field and type an unsent
   `FREEBUFF-ONLY` marker; confirm Cline has not changed.
3. Select Cline, click its draft field and type an unsent `CLINE-ONLY` marker; confirm
   Freebuff retains only its own marker. Do not submit either draft.
4. In each pane, select text by dragging, exercise double/right clicks where supported,
   and scroll. Resize the pane and retry its actual controls at the new scale.
5. Switch panes during a drag, then type in the selected pane. Confirm the former
   pane is not still dragging or receiving keys. Close a target and confirm input
   fails visibly without reaching the remaining app. Clear the test drafts afterward.

Multiple physical monitors, every app's input implementation and universal zero-lag
playback are unverified. Local captures can request 60 fps; that is not a guarantee
of an application's rendering rate or end-to-end latency. Private macOS APIs carry
compatibility risk on future OS versions. Final local development signing is not
equivalent to notarized distribution.
