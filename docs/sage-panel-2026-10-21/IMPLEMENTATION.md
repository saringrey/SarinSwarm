# Balanced sage setup panel · 2026-10-21

The setup panel now grows between 460 and 640 CSS pixels wide with a viewport-responsive width target of 43vw. On desktop it is 80% of the viewport height, distributing the existing groups with clear separation. At short window heights it returns to natural height within the available scroll area. At the tested 1480×960 and 1120×760 windows, panel width is within 10% of the adjacent wordmark width and panel height is 75–90% of the full-height lettering. Existing small-screen single-column behavior is preserved.

The material now takes its highlights from the wordmark's pale sage (#d0e0b2): translucent glass tint, button labels and edges, selected controls, field rims and primary action. Open/Create controls and agent-count controls share their row width. The existing transparency, flowers, animated valley and scrolling wordmark remain intact. Workspace controls retain their existing palette.

Buttons and the agent-options trigger receive a soft upward hover lift, a moving reflected-light sheen and a small press compression, with brighter sage rims and a subtle glow. Existing click particles are reused. Original callbacks, native button semantics, loading/disabled conditions, keyboard focus, labels and errors remain unchanged. The actual press test exposed a legacy transform:none!important rule; the setup-only press override is gated by both app and system motion preferences. Reduced motion disables the lift, compression and glint rather than only shortening their duration.

Verification:
- npm run build passed the native helper, TypeScript and main/preload/renderer build. The existing optional Coders Crux font warning remains.
- npm test: 247 tests / 36 files passed. An earlier run concurrent with heavy Electron rendering hit three existing short backend test timeouts; the complete rerun passed without modifying their assertions or timeout limits.
- Four source Electron cases passed across the focused runs: new balanced geometry, hover/glint/press, keyboard activation, focus, actual preset selection, particle feedback, app/system reduced motion and eight-agent compact scrolling; existing wordmark scrolling/seam, valley GPU recovery and forest workspace regressions.
- Primary action contrast in normal and hover states remains at least 4.5:1. No new dependency was added.
- Updated the historical launchpad width bounds to match the newly requested larger panel; all other assertions remain unchanged.

No live-provider or native input/capture retesting was performed for this isolated interface change. Distribution uses the existing ad hoc signing configuration and remains unnotarized.

Release: all four packaged Electron checks passed. All 10 compiled files matched the signed archive. Strict app/helper signing, DMG integrity and mounted payload hashes passed. Previous installation verified against its ZIP backup and moved to Trash; staging bundle removed after installation. The sole current bundle is /Applications/Sarin's Swarm.app. Existing running app processes were left untouched; restart to load the update.
