# Black-on-black workspace implementation

Status: design review pending. Application sources have not been modified.

## Confirmed defects and gaps
- SplashScreen enters compose and schedules `gone=true` after 900 + 420 ms. The entire setup unmounts while the parent still considers it open.
- App.skipSetup writes setupSeen=true even when setup was not completed.
- Setup has agent counts and briefs but no project or harness choice.
- App.applyAgents cannot assign the requested brief/runtime to overflow agents: DockControls.add creates a local shell without a brief.
- App currently stores one global directory; bridge exposes chooseDirectory but no create-project operation.
- Settings only expose body/arrangement/layouts/models. Terminal font, line height, cursor and scrollback are hardcoded in AgentTerminal.
- CustomTheme.well is editable but applyCustomTheme never applies it.
- Current Electron launch helper expects the splash to fade; update this regression expectation with the fix.

## Implementation scope after design approval
1. Install Astryx core and discover AppShell/SideNav/dialog/form/layout components using the CLI. Import required reset and theme CSS. Use component props and tokens, with the black theme generated through Astryx theme tooling. Preserve dockview/xterm integration styles as required vendor styles.
2. Introduce validated persisted project records and UI/terminal/startup preferences. Keep existing storage keys and saved layouts compatible. Save setup-complete only after successful creation/open and pane composition.
3. Add a narrow main-process project creation IPC operation with parent directory selection, validated folder name, refusal to overwrite existing paths, and clear errors. Expose it through shared bridge and preload. Selecting an existing folder remains native.
4. Replace setup with persistent Project/Agents/Review steps. Retain drafts across steps, offer installed harnesses with explicit unavailable states, per-agent overrides and briefs, accurate 1-24 count, optional custom command, accessible focus trapping and explicit dismissal. Browser preview clearly identifies native-only operations.
5. Extend dock composition to create exactly the requested agent list, preserving harness, brief and command for all indices including above sixteen. Avoid provider-scan races overwriting explicit selections. Guard replacing live sessions.
6. Rebuild workspace shell/navigation and settings to match approved design. Settings effects must reach live terminals and persist across relaunch. Include appearance/density/motion, terminal typography/cursor/scrollback, defaults, projects/startup, layouts and providers. Scoped reset actions.
7. Preserve explicit process launch, PTY lifecycle and provider credentials boundary. No auto-launch as a side effect of changing settings or creating a project.

## Verification
- Unit tests: preference validation/migration, project name/path validation, exact agent composition and overflow configurations, completed versus dismissed setup persistence.
- Electron tests with isolated user data: fresh launch stays open past former timeout; select/create project; configure mixed harnesses; back/forward preserves edits; complete opens exact panes; close/relaunch follows preference; reopen setup; settings persist and update actual xterm options.
- Existing PTY/broadcast/media/layout regression tests, typecheck and production build.
- Visual review at default desktop and minimum window size, keyboard navigation, focus return, scroll containment and reduced motion.
