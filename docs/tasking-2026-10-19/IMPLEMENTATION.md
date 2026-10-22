# Tasking and orchestrator setup — October 19, 2026

Reworked the task composer into a compact glass work area with a visible orchestrator status/control beside the task/message switch. Existing task intents, target routing, command shortcuts, active-run controls and steering remain available. Task submission requires a detected configured orchestrator; active-run steering remains available independently.

Setup orchestrator opens a three-step walkthrough: connect access, choose an installed compatible harness and configured model, review/save. Provider creation uses the existing encrypted main-process credential flow. Installed CLI buttons open an agent pane for the user to complete sign-in. Refresh detects the updated configuration. Provider removal invalidates readiness. Settings > Automation reuses this setup flow.

Model discovery now filters OpenCode's catalog to configured provider families/auth records and honors disabled saved providers. The model browser uses that same filtered source. Local Codex model-cache entries and explicitly configured Claude/Gemini model settings can be listed without OpenCode. Hidden/malformed entries are excluded. If no model catalog is reported, Configured CLI default uses the harness's own configuration. No fixed vendor model list is invented. Catalog presence and credential-file presence do not establish current subscription entitlements or billing capacity.

The browser receives model/provider metadata, never credential-file contents or keys. OpenCode credential parsing returns authenticated provider IDs only, with size and shape limits. Local model metadata is bounded and projected to model IDs/names only.

Verification before packaging: production build/typecheck; 233 unit checks/34 files; source desktop checks for the walkthrough, persistence, configured choices, add-more route, provider removal, nested Settings Escape, and existing workspace tools/spring theme. Backend catalog tests exercise disabled keys, unauthenticated families, private endpoints, large catalogs, malformed/oversized credentials and local model-cache/config projection. UI provider operations use explicit fixtures; no paid model generation or live sign-in was performed.

A walkthrough test initially used the wrong accessibility role for a searchable selector; its fixture now uses the documented button trigger. Nested Escape was reproduced closing both dialogs and fixed by respecting already-handled keyboard events in App.

All 39 original baseline tests remain unchanged. The newer compact-composer fixture includes provider discovery exports without weakening assertions.

## Final release verification
Final full unit suite: 234 checks in 34 files passed. Final packaged walkthrough, glass and spring-theme checks passed; workspace-tools passed on isolated rerun after one combined trial could not click a moving/detached command-palette option. That failed trial is preserved in workspace-palette-failed-trial/. No assertions were removed or weakened. Provider diagnostics now use the same native CLI model-name and saved-key compatibility rules as the picker.

All nine compiled files match the signed archive; strict app/helper signatures and DMG integrity/mounted hashes passed. Installed and verified /Applications/Sarin's Swarm.app, removed the temporary packaged app, and moved the previous app bundle to Trash. Exactly one unpacked installed/build app remains outside Trash. The current process was left running; restart is required. A verified previous-version ZIP is listed in backup.json.

No live provider sign-in, paid generation, Intel or external-display validation was performed. Provider/model discovery indicates configured metadata, not verified billing or current entitlement. This remains an ad hoc signed arm64 build, without notarization. Existing optional Coders Crux font warning remains.
