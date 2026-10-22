# Tasking minimize · 2026-10-19

The task composer now has a shared glass Minus icon button, labelled “Minimize tasking”. At idle it hides the mounted editor behind a compact Tasking / Show tasking row. Active runs retain their existing status, pause/resume, stop and expansion controls. Restore preserves the selected Task/Message mode and draft. Command-K restores Task mode and focuses its instructions. Focus moves to the restore control when minimizing and back to the minimize control when restoring.

No new dependencies, styles, settings, App callers or provider/backend changes. The existing automatic run collapse and run strip share the same hidden body. The manual choice lasts for the current mounted composer.

Validation:
- npm run build: passed (native helper, TypeScript, renderer/main/preload bundles); existing optional Coders Crux font resolution warning remains.
- npm test: 234 tests / 34 files passed.
- Source Electron: new minimize regression and existing orchestrator walkthrough passed (2 tests). Verified reduced height, accessible button state/focus, draft retention, Message mode retention, Command-K restoration, and visible active-run controls using a local run event fixture.
- Screenshots: minimized.png and restored.png.

No live provider generation or native input routing was exercised for this UI-only change.

Release: packaged minimize and orchestrator walkthrough both passed (2 tests). All 9 compiled files matched the signed archive. Strict app/helper codesign, DMG verification and mounted archive/icon/helper hashes passed. Installed to /Applications/Sarin's Swarm.app with a verified ZIP backup; previous copy moved to Trash, staging app removed, and only the current installed app remains outside Trash in the app/release locations. Ad hoc signed, unnotarized. Existing app process was left running; restart is required.
