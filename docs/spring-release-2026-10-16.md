# Spring release — 2026-10-16

The valley splash now carries through the workspace, sidebar, composer, empty state, settings, launcher, pane chrome and shared controls. Warm photo glints, water highlights, glass surfaces and hover lighting respect reduced motion. Custom accent preferences remain effective. The new emerald-glass leaf emblem is used in the UI and macOS app icon.

## Deliverable

- Apple Silicon DMG: `release/spring-20261016/Sarin's Swarm-0.1.0-arm64.dmg` (~145 MiB).
- SHA-256: `release/spring-20261016/SHA256SUMS.txt`.
- Signed staging app: `release/spring-20261016/mac-arm64/Sarin's Swarm.app`.
- Replaced copies: `/Applications/Sarin's Swarm.app`, `/Users/grey/Applications/Sarin's Swarm.app`, and `release/mac-arm64/Sarin's Swarm.app`.
- Original bundles preserved in tested ZIP backups at `release/backups/20261016-173808/`; `manifest.json` maps each original path to its archive. App user data was not replaced.

## Verification

- Production build and TypeScript passed.
- 180 unit tests passed across 22 files.
- Seven focused desktop checks passed against the packaged app: pane customization, splash GPU loss/recovery, spring surfaces and motion preferences, compact typography, hover/click behavior, disabled controls, and responsive/persistent setup.
- Four additional lifecycle/appearance desktop checks passed against the source build.
- Two installed-app smoke checks passed; after the final custom-accent adjustment, the updated spring-surface check passed again against `/Applications/Sarin's Swarm.app`.
- Eight compiled output files match the final signed archive byte-for-byte.
- The final DMG checksum verified; its mounted app signature passed, and app archive, native helper and icon matched the installed build.
- All three replaced bundles passed strict recursive signature checks. All original backup ZIPs passed archive integrity checks.

## Limits

This is an arm64, ad-hoc signed build with hardened runtime, not a Developer ID notarized public release. Only Apple Development identities were available. The full legacy Electron/native-input/media suite was not rerun; no claim is made about new native input or playback coverage. The existing unresolved Coders Crux font warning remains in the build. Landscape animation is a WebGL matte painting, not a rendered Blender scene.

Visual evidence: `docs/valley-splash.png`, `docs/spring-workspace.png`, `docs/spring-active-workspace.png`, `docs/spring-settings.png`, `docs/spring-launcher.png`.

## Botanical surface revision

The splash panel, dialogs and menus now share the workspace's green surface mix and respect the saved Panels & menus color. A transparent wildflower sprig appears faintly behind controls on the splash and scenic headers throughout the app.

For this revision, the production build and six focused desktop checks passed. The updated spring-surface test also passed against the packaged app, checking equal splash/dialog colors, custom panel-color persistence after reload, successful loading of the flower art, non-intercepting decoration, and motion preferences. Nine compiled files match the signed archive. The DMG checksum and mounted signature were verified; all three installed app copies passed strict signature checks and match the installer. Prior app and DMG backups are in `release/backups/botanical-20261016-224726/`. Full native-input/media tests were not rerun; signing remains ad hoc without notarization.
