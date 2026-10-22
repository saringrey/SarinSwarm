# Setup swarm

The launch screen is a compact setup surface on the existing black-on-black shell.
Three horizontal steps replace the sidebar. A restrained accent edge, mono step
numbers, the Coder’s Crux wordmark, and shorter copy keep it cohesive. The sphere,
discovery readout and code-fill decorations are absent from setup. Its fields scroll
independently, keeping the footer action visible at large and compact window sizes.

Project opens or creates a directory, lists recent projects, and can resume a saved
workspace. Connections selects a harness and exposes the existing compact provider
controls. Build swarm supports 1–24 panes, arrangements, native Mac apps, individual
CLI commands, and briefs. START SWARM remains exclusive to setup and launches the
chosen programs. Setup stays until completion or explicit dismissal; the launch
preference survives reloads. Existing project data and workspace controls are retained.

Settings → Setup experience now controls startup behavior; sphere controls were
removed with the decoration. Workspace and launcher buttons retain their existing
code hover effect. Setup buttons use the design system’s quieter hover/focus states.
System and application reduced-motion preferences are respected.

## Themes

`styles.css` owns all preset colors. `storage.ts` keeps picker names, IDs, and the
saved selection, with the existing `swarm.v1.body` key for compatibility. Astryx’s
accent, ink, muted accent, accent text, and accent icons reference those CSS variables
directly. Terminal and canvas renderers continue sampling the computed cascade.
Custom-theme variables still apply immediately through the existing inline CSS API;
no additional injected stylesheet or duplicate color catalog is required.

The obsolete color-copy synchronization test was replaced with saved-ID and invalid
storage coverage. The desktop theme check exercises all five palettes and confirms
that Astryx and the CSS preset resolve to the same colors, including after reload.

## Verification — October 11, 2026

- `npm run build`: passed, including TypeScript.
- `npm run test`: 177 tests passed across 22 files.
- `npx playwright test tests/typography-hover.electron.spec.ts tests/cockpit.electron.spec.ts --workers=1 --retries=0`: 23 desktop tests passed.
- Setup screenshots were inspected at 1480 × 960 and 900 × 640 window sizes.
- The compact setup check also passed against the signed package, including all three steps and scrolling to the 24th pane while keeping START SWARM visible.
- The arm64 app was packaged with its existing Apple Development identity. App and native-helper signatures passed strict validation; all eight compiled files match the signed package.

Updated bundle: `release/mac-arm64/Sarin's Swarm.app`. Relaunch the app to load the
new UI. Verification used temporary profiles and did not reset the user's workspace.

This UI pass does not revalidate native pointer routing or third-party background
repaint latency. The preceding native evidence and limitations are recorded in
`docs/mission-recovery-2026-10-10.md`.
