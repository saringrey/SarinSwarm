# Forest nocturne UI · 2026-10-21

The main workspace follows the strongest supplied ASCII flower reference: a pale green flowering branch on black, rendered as a dithered character field with gentle sway, breathing light and a small pointer response. The original generated bitmap is sampled and rasterized into cached glyphs once per resize; animation moves cached strips at 24 fps with a 1.4-million-pixel backing-store cap. The dock root is transparent while active pane reading surfaces remain dark. Hidden documents stop drawing; both application and live system reduced-motion preferences stop the flower and click particles.

A newly generated river valley replaces the old lake scene on setup, brand and scenic headers. The image generator was the built-in image_gen tool; asset paths and prompt specifications are in assets.json. All images ship locally. No external reference media is embedded or downloaded into the app.

The supplied ParticleButton design was adapted to the existing Astryx component system. The shared ParticleButton retains original click/clickAction callbacks, forwarded refs, labels, loading/disabled state and keyboard semantics. A single idle-until-click canvas renders six small green particles per activation, including Astryx menu and dialog buttons. The uploaded sample dropped its passed onClick handler; that behavior was deliberately corrected. Buttons are dark rounded rectangles with a forest-green hover/focus glow and press response. No shadcn/Tailwind migration, new dependency or duplicate motion library was needed.

Tasking is now a slim header and single-line editor with Run alongside it. Task types and target pins remain available under Options, keeping default tasking under 135 CSS pixels at both tested 1120 and 900 pixel window widths. Setup orchestrator, configured model identity, Message mode, task errors, run controls, draft retention, minimize/restore and Command-K remain functional. Resources uses a gauge icon, Settings a gear.

The palette defaults are near-black #050907, surface #0c1410 and forest accent #4f9567. Existing untouched spring defaults migrate once; custom colors are preserved. Palette changes live in defineTheme, with token-based component styling. The only updated original unit assertion replaces the two old invalid-color fallback expectations with the newly requested default colors; no assertion was removed. New palette regression tests cover migration and preservation.

Validation:
- npm run build: native helper, TypeScript and main/preload/renderer builds passed; the existing optional Coders Crux font resolution warning remains.
- npm test: 247 tests / 36 files passed.
- Desktop regressions cover the actual changing canvas output, visible backdrop layer, reduced-motion hot changes, particle lifetime/action preservation, icon identities and destinations, compact tasking/draft/options, plus the existing orchestrator walkthrough, complete fixture delegation and workspace tools.

No new live provider generation or native input/capture testing was performed for this visual change. The prior audit's CLI model/default and HTTP 429 caveats remain independent of this UI. Packaging remains ad hoc signed and unnotarized.

Final source Electron: all 5 targeted cases passed, including normal/hover primary-action contrast at least 4.5:1, actual changing flower pixels, immediate reduced-motion response, and control/engine regressions. The UI-only test changes are additive except for the two obsolete palette fallback literals updated to match the requested new defaults.

Release verification: 5 packaged Electron cases passed. All 10 compiled files matched the signed app archive. Strict app/helper codesign, DMG integrity and mounted archive/icon/helper hashes passed. Source fingerprints remained unchanged through packaging. The sole installed app is /Applications/Sarin's Swarm.app; prior bundle backed up to verified ZIP and moved to Trash, staging bundle removed. Existing app processes were left running; restart required.
