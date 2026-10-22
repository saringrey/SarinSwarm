# Splash typography · 2026-10-21

Removed the visible Launch Workspace heading and its empty wrapper. The setup dialog retains the same accessible name, preserving assistive navigation and existing callers. All project, runtime, agent appearance, launch, error and close actions retain their original behavior.

The supplied local GIF was inspected at frames 0, 23 and 46 (69 frames, 1200×800, 40 ms per frame). Its reference language is tightly repeated upright serif text with eight rotating diamonds and an intersecting darker letter treatment. The splash now adapts that composition in sage/forest colors over the existing animated valley. It is local SVG and CSS, with no new dependency, remote asset, embedded GIF or watermark. SVG coordinates describe the artwork; layout, colors, type and duration use theme tokens.

The existing Pause landscape control pauses both the scene and the diamond orbit. Shared application reduced motion, live system reduced motion, disabled setup animation and zero animation speed stop the wordmark. At narrow widths the existing responsive layout keeps setup controls prioritized. Repeated decorative text is hidden from assistive technology; one named heading identifies the brand.

Validation:
- npm run build: passed native helper, TypeScript and Electron renderer/main/preload builds. Existing optional Coders Crux font warning remains.
- npm test: 247 tests in 36 files passed.
- Three source Electron tests passed: new wordmark/pause/reduced-motion/responsive/action checks, existing valley GPU pause/context-loss/recovery checks, existing forest workspace/buttons/icons/compact tasking checks.
- A new test initially queried the hidden decorative heading at the narrow layout after reload. The test now restores a desktop width before checking the app reduced-motion preference independently of system reduced motion.
- Updated one existing typography test assertion to require the requested setup heading removal. No functional assertions were removed.

No live-provider or native input/capture retesting is needed for these isolated visual changes; none was performed. Packaging uses the existing ad hoc signing configuration and is unnotarized.

Release: all three packaged Electron tests passed. All 10 compiled files match the signed archive. Strict app/helper codesign, DMG integrity and mounted archive/icon/helper hashes passed. The prior installed app has a verified ZIP backup and was moved to Trash. The staging app was removed after installation; the sole current bundle is /Applications/Sarin's Swarm.app. Existing running app processes were left untouched; restart to load this update.
