# Spring glass refinement — October 18, 2026

Setup now uses 15px control text at default settings (previously 13px) and 38px minimum control heights (previously 32px). The panel is slightly wider to keep the larger controls balanced. Text and sizing still follow user preferences. Advanced agent briefs remain scrollable at smaller window sizes.

Shared button, input, selector, number-field, composer, menu, tooltip and confirmation treatments use the same spring-colored glass tokens: translucent fills, blur/saturation, fine reflective edges, rounded corners, and consistent hover/focus/selected states. Primary actions retain their mint emphasis. Error colors and readable terminal wells are preserved.

## Verification
- Production build and TypeScript check passed.
- 223 unit checks across 32 files passed.
- Six source desktop checks passed: focused glass/readability/layout/keyboard coverage, spring theme/custom colors/reduced motion, and four lifecycle/appearance checks.
- Packaged glass, animated valley, spring-theme and workspace-tools checks passed together. The native receiver/capture/playback check passed on isolated rerun.
- The glass check verifies sampled selected and hovered button text contrast >= 4.5:1, 15px text and 38px controls, real blurred field surfaces, project-name editing, validation, eight expanded agent configurations at 1120x760 / 900x640 / 720x640, keyboard focus, themed tooltips and reduced motion. Sampled contrast does not establish every possible custom theme and background.
- All nine compiled files match the packaged archive. App and helper pass strict signature verification. DMG integrity and mounted archive/icon/helper hashes match the staged app.
- All three installed app copies match the tested package and pass strict signature verification. The running /Applications app was left running: main/preload code is byte-identical, and its previous bundle is retained at /Applications/.Sarin-Swarm-previous-install.app. Restart the app to load the new styling.
- All 39 original pre-upgrade tests remain unchanged.

## Observed limits
One combined packaged native trial produced a 25.57-point horizontal discrepancy at the third target after resizing. The unchanged test passed in isolation. This intermittent native-coordinate failure is recorded in native-failed-trial/; its cause remains unconfirmed. No native mapping/control code was changed for this visual refinement.

The first new glass trial sampled control height during the entrance animation; it now waits for that animation to finish. The OS motion check measures disabled/submillisecond transitions rather than requiring a particular CSS string. These adjustments preserve the behavior under test.

This is an arm64, ad hoc signed local build; no Intel, external-monitor or notarization validation was performed. The existing optional Coders Crux font-resolution warning remains.

## Artifacts
- release/glass-20261018/Sarin's Swarm-0.1.0-arm64.dmg
- release/glass-20261018/SHA256SUMS.txt
- release/glass-20261018/installed-copies.json
- docs/glass-2026-10-18/backup.json lists verified previous app backups.
