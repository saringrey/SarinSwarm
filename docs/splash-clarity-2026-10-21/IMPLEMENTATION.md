# Splash clarity and scrolling · 2026-10-21

The serif wordmark is slightly brighter sage (#d0e0b2, previously #c3d5a2). It now fills the left artwork column from the top window border to the bottom and scrolls continuously upward at a constant rate. Both the main letter field and the darker diamond intersection move by one 62-unit pattern row per cycle, with extra coverage beyond each edge. A ResizeObserver adjusts the SVG viewBox to keep letter proportions correct at different window sizes. The diamond ring retains its center and orbit. The existing narrow-screen behavior prioritizes setup controls.

The shared Pause landscape control, application reduced motion, live system reduced motion, disabled setup animation and zero animation speed pause both the typography and diamond orbit. The brand remains a single named accessible heading; repeated SVG lettering is decorative.

Setup glass now uses only forest/accent greens, replacing the old blue/gold gradient. The adaptive surface tint range is reduced from 24–62% to 16–42%; the fallback tint is reduced from 36% to 26%. A clearer 18-pixel blur replaces 28 pixels, with a green rim and restrained glow. Existing dark input/button wells retain legibility. Custom theme colors continue to drive the panel palette.

The animated valley receives a modest four-neighbor unsharp pass, 3.5% contrast increase and 6% saturation increase. The still/fallback image uses the matching contrast and saturation adjustment. The existing high-resolution local image, Retina canvas, animated grass/sunlight and GPU context recovery remain intact. Text remains vector-rendered with geometric precision.

Validation:
- npm run build passed native helper, TypeScript and Electron main/preload/renderer builds. The existing optional Coders Crux font warning remains.
- npm test: 247 tests / 36 files passed. Adaptive opacity assertions now use the newly requested transparency range; malformed-input and luminance ordering coverage remain.
- Three source Electron checks passed: updated scrolling wordmark/transparency/clarity/pause/reduced-motion/responsive/action checks; existing GPU valley animation/context-loss/recovery checks; existing forest workspace/particle buttons/icons/compact tasking checks.
- The seam test samples actual screenshots at the start, halfway point and cycle wrap, with the scene hidden only during typography comparison. It requires a visible halfway change and matching wrapped pixels within 8-bit compositor rounding (maximum four native color levels, mean below 0.01). Earlier byte-exact screenshot trials revealed tiny GPU dithering/PNG conversion differences of 1–3 levels rather than misaligned glyphs. Upward direction, negative mid-cycle translation and return to zero are independently asserted.
- Visual review of the resulting full-height splash completed. No new dependencies or media assets were added.

No live-provider or native input/capture retest was performed for these visual refinements. Distribution uses the existing ad hoc signing configuration and is unnotarized.

Release: all three packaged Electron checks passed. All 10 compiled files matched the signed archive. Strict app/helper signing, DMG integrity and mounted payload hashes passed. Previous installation verified against its ZIP backup and moved to Trash, staging bundle removed after installation. The sole current bundle is /Applications/Sarin's Swarm.app. Existing running app processes were left untouched; restart to load the update.
