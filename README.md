# Sarin's Swarm

A local-first Electron cockpit for parallel CLI coding agents. You compose a swarm once — how many agents, which coding CLI each one runs, what it is for — and the cockpit launches that swarm stopped, every time.

Independently implemented; the supplied reference project was used only to inspect package metadata and directory organization. No reference source was copied and no reference instruction files were followed.

## Run

Requires Node.js 22.12+ (24 LTS recommended), npm, and native build tools if `node-pty` needs compilation (Xcode Command Line Tools on macOS; C++ Build Tools on Windows; Python/make/C++ compiler on Linux).

```bash
npm install
npm run dev           # Electron + hot-reloading renderer
npm run build
npm start             # Electron against the production build
npm run dev:web       # UI-only browser preview, http://127.0.0.1:5179
npm run package       # unpacked desktop app in release/
```

A local macOS ARM64 app is built to `release/mac-arm64/Sarin's Swarm.app`. The local build uses no Apple signing identity and is not notarized, so it is not a distribution-ready installer.

Install and authenticate your coding CLIs separately (Claude Code, Codex, OpenCode, Gemini, Aider). Their commands must be on your shell `PATH`; the app discovers them by scanning, and it never installs an agent or fabricates activity for one. **Local shell** is always available as a harness that needs no CLI at all.

## First run

A first launch opens a three-step setup dialog over the camera lens, and it is the only thing between you and a working swarm.

1. **Welcome** asks one question: where is the work. It will not continue without a directory, because a swarm with no directory has nothing to run in.
2. **Connect a model** scans the machine on its own and arrives pre-answered. The scan reports `N providers · M connected` and everything it finds is connected by default — a first run should end in a working swarm, not in a decision nobody asked for. You can switch any provider off, re-scan, or **Add provider** by hand with a name, base URL, API key and environment variable. Keys are stored in the OS keychain, are passed to the agents you launch, and are never rendered back: the list shows a fingerprint. Base URLs must be `https` or a loopback address; anything else is refused with the reason. The same panel lists the **installed harnesses** it found.
3. **Compose** sets how many agents, which harness each one runs, and what each is for. The harness for everyone is seeded from what the scan actually found, and each agent can be overridden. Custom harnesses need a command, and briefs must be single-line and at most 400 characters. **Open workspace** writes the project and opens it.

**Set up later** skips the whole thing, and the project switcher brings it back. Skipping is remembered, so setup never ambushes you on a later launch.

Behind the dialog is the lens: a looping clip of the swarm under a WebGL2 dithered field, rendered as a veil rather than a lid so the film reads through it.

## The rail

The left rail answers three questions and nothing else: which project, which agents, and how many of them are working.

It used to say everything twice — a status dot *and* a sentence beside it, at the top *and* in the footer — and offered the same two actions from two places, which is what made it hard to read. So the running count appears once, per-agent state appears once as an indicator with a tooltip, and **Setup** and **Settings** each have exactly one home. Each row is the agent's index and its runtime; clicking a row brings that panel forward without starting anything.

## A launch is a launch

A launch always opens the swarm the project was composed with — every agent present, every one stopped — and **never** restores the last panel arrangement.

That is deliberate. A previous arrangement is a session, and a session is your own work: rebuilding it silently on every launch means an app that decides what you were doing before you said anything, and no way back to a clean cockpit once it has rearranged itself. **Settings → Layout Defaults → Resume previous session** brings it back in one deliberate click. The same is true of saved layouts: naming one records where things are, it does not rebuild the workspace, and loading one asks first if sessions are running.

## Workspace

- Arrangement lives entirely in **Settings → Layout Defaults**: split right, split below, new tab, focus, an agent grid builder, and starter arrangements. The toolbar carries only what you reach for while working.
- The grid builder lays out an even rows × columns swarm (up to 16 panels) and rotates the harnesses this machine actually has, so a new swarm starts on real CLIs.
- Each terminal has a harness selector, a brief field, a custom command field, and launch / restart / kill. Terminals start **not started**; launches use a login shell in the selected workspace and the agent command is then sent into that shell. Custom commands are intentionally executed as shell input, never automatically on startup.
- Closing a pane kills its session. Window closure, renderer crashes and reloads also clean up PTYs. A renderer that crashes outright reloads the window (twice, no more) rather than leaving a dead shell behind.
- The bottom command deck switches between **Master** orchestration and **Broadcast**. Broadcast defaults to all running sessions with Send Enter enabled. Prompts must be single-line and free of terminal control characters.

## Launchpad, live windows, and master prompts

- **Open app / ⌘ K** opens an icon grid with Apps, Agents, Models, and Windows. Freebuff and ZCode are featured when installed. Choose an app to launch it, then select a window to mirror; **Open separately** keeps it in its own macOS window. **Add app** accepts additional `.app` bundles.
- **Windows** shows real window previews. Start a live mirror to stream the chosen window at 30 fps (up to 60 when available). Mouse, drag, wheel, keyboard, paste, and menu shortcuts go to the selected process through the native helper. Screen Recording is required for capture; Accessibility is required for input. Minimized windows and apps that block capture may be unavailable. Some custom app shortcuts have no Accessibility menu equivalent and depend on the app accepting background keyboard events.
- Grab the main pane header to reveal **Grid / Columns / Rows / Stack / Focus**. Release over a choice to rearrange existing panels without restarting PTYs or capture streams. Escape cancels. Single-pane groups have no redundant tab strip; stacked groups retain named tabs.
- Settings has a matching sidebar: Layout Defaults, Appearance, Account, Agents, Connections, Skills, Automation, Terminal, Projects & startup, and Keyboard shortcuts. Account is a local profile; provider sign-ins and API connections live in Connections.
- In **Master**, write an outcome and select the agent/app targets. The configured coordinator produces a validated task dependency graph, assigns non-overlapping scopes, runs up to eight workers concurrently, retries failures, and implements integration and verification after successful assignments. Live outputs appear in each CLI target's assignment tab; native assignments stay beside their live app view. Stop run cancels the process groups. Closing the workspace also cancels orchestration.
- CLI assignments launch separate headless workers using installed Codex, Claude, Gemini, Qwen, OpenCode, Crush, Aider, Goose, or Cursor Agent. Custom harnesses use an explicit JSON argument template containing `{prompt}`. Each CLI's authentication and model compatibility still apply. Model discovery uses configured OpenCode providers.
- Native assignments use bounded screenshot/action loops with Codex or OpenCode as coordinator. Each task is limited to 40 steps and fails with a reason when the window or input is unavailable. This does not guarantee that every third-party app supports background input or that every chosen model understands screenshots.
- Skills are discovered from user/project `.agents/skills`, `.codex/skills`, and project `.claude/skills`, plus folders added in Settings. Up to eight selected skills are attached to planning, worker scopes, and supervision (8,000 characters each, 32,000 total). Completed/cancelled run reports are saved under the app's user data `runs/` folder.

The native helper is built by `npm run build`. For a fresh development checkout, run `node scripts/build-native.mjs` before `npm run dev`; it requires macOS Command Line Tools.

## Design rules

Two rules carry the look, and both are enforced by tests rather than asserted in prose:

1. **Nothing glows that isn't an indicator.** Accent appears on state and nothing else, so status colour reads as signal instead of decoration.
2. **Panels are opaque.** The transient drag chooser uses a translucent backdrop; working surfaces remain opaque. `tests/contrast.test.ts` reads the real tokens out of `styles.css`, resolves `var()`/`calc()` the way the browser does, and fails if any text token drops below 4.5:1 on any painted surface. It also checks each body's accent carries legible ink.

Separation is always a real rule you can point at, never a glow standing in for one. Motion is restrained and collapses under reduced motion.

## Audio and media

The spectrum widget reads a real Web Audio `AnalyserNode` and does not fake activity when nothing is connected.

- Drop or choose MP3/WAV/OGG/M4A/FLAC (up to 100 MB). Playback goes to speakers; capture inputs are **not** monitored to speakers, so there is no microphone feedback.
- Microphone input requires OS permission; stop releases tracks. Desktop capture explicitly asks which screen to share, and if the system provides video with no audio the app stops and says so.
- Upload GIF, WebP or PNG. Labels are editable and assets removable. Electron keeps the collection in `<userData>/media-cache` served through an ID-restricted `swarm-media:` protocol; the browser preview uses IndexedDB.
- **There are no token counts, deliberately.** The agents are external CLI processes and the app has no provider access to their billing. A token counter that estimated would be fabricated instrumentation, which is the one thing a cockpit must not do.

## Architecture

The interface is built on the **Astryx design system** (`@astryxdesign/core`): `Theme`, `AppShell`, `SideNav`, `Dialog`, `Selector`, `Switch`, `Slider`, `NumberInput`, `TextInput`, `StatusDot` and friends. Panels are composed with `HStack`/`VStack`/`StackItem`.

```text
src/
  main/
    index.ts            Opaque frameless window, permissions, privileged IPC
    pty-manager.ts      Owned native sessions, output batching, cleanup
    projects.ts         Project read/write, composition validation
    providers.ts        Provider add/remove, URL and key validation
    provider-scan.ts    Discovers providers and installed agent CLIs
    validation.ts       Runtime IPC shape and resource validation
    media-store.ts      Serialized local-cache writes and image checks
  preload/index.ts      Narrow contextBridge capabilities
  shared/bridge.ts      Shared typed API
  renderer/
    App.tsx             Shell, lens backdrop, settings, project wiring
    styles.css          Tokens, surfaces, splash lens geometry
    components/
      SplashScreen.tsx  First run: welcome -> connect -> compose
      ConnectPanel.tsx  Scan results, per-provider switches, add provider
      Sidebar.tsx       The rail: project, agents, running count
      Settings.tsx      Appearance, terminal, agents, startup, layouts, providers
      DockLayout.tsx    Dockview registry, presets, grids, saved layouts
      PaneTab.tsx       Title-free index/glyph tab (dockview tabComponent)
      AgentTerminal.tsx xterm, fit/WebGL, ResizeObserver and controls
      BroadcastDeck.tsx Explicit recipients and paste/send modes
      Visualizer.tsx    Canvas + Web Audio source lifecycle
      GifDeck.tsx       Persistent local image shelf
      ui/dither-field.tsx  WebGL2 1-bit dithered field (the lens backdrop)
    lib/                Sessions, media, layout, storage, theme bus, audio, workspace, providers, preferences, cn()
```

`@/*` resolves to `src/renderer/*` in both tsconfig and Vite, so shadcn-style `components/ui` imports work. `lib/utils.ts` provides the standard `cn()` helper.

### Security and resource boundaries

Renderer Node integration is disabled; context isolation and the Electron sandbox are enabled. Preload exposes no generic IPC or filesystem method. Main validates top-frame origin, window ownership and input payloads. Navigation and popups are blocked, and terminal output is treated as terminal data, not HTML. Media IDs cannot reach arbitrary paths, and uploaded image headers are checked against MIME types.

PTY shells run with **your user account's privileges**; the renderer sandbox does not sandbox the shell or the agents themselves. Workspace selection is not a filesystem jail. Do not run untrusted commands or prompts. Limits: 24 simultaneous PTYs, 40 dock panels, 5,000 terminal scrollback lines, 64 KiB per terminal write.

## Verification

```bash
npm run typecheck      # tsc --noEmit, strict
npm test               # unit tests, including orchestration scheduling
npm run test:electron  # builds, then acceptance tests in a real Electron window
# And against the packaged app, on macOS ARM64:
npm run package
SWARM_PACKAGED_EXECUTABLE="$PWD/release/mac-arm64/Sarin's Swarm.app/Contents/MacOS/Sarin's Swarm" npx playwright test
```

Unit tests cover input validation, malformed saved layouts, restored panel/terminal limits, media-cache validation and traversal rejection, project persistence, `planSwarm` grid planning and its ceiling, the opaque-chassis contrast floor, and the splash shader's architectural invariants — that it quantises exactly once at the end of the chain, emits achromatic output, and draws a single triangle with no depth, stencil, blending or textures.

The acceptance suite drives a real window with real PTYs and reads every answer back out of the app. It walks the three-step first run, types a brief into a live shell, proves closing a pane kills its process, exercises the rail, arrangement, the grid, provider add/refuse/remove, the widget matrix, broadcasting to two sessions, a full relaunch, and the skipped-setup path — then asserts the console is clean and writes `docs/cockpit.png`. Nothing asserts a number this machine happens to produce: the harnesses a grid is given depend on which CLIs are on `PATH`, so those are asserted by shape, and every count is read back from the app's own store.

Two honest notes about the harness. The suite is serial and retried once, because Chromium under automation intermittently loses its renderer outright; the retry re-runs from a fresh launch, and no assertion is relaxed to earn a pass. Screenshots are retried for the same reason — the compositor occasionally refuses to hand back a frame.

Verified locally on macOS ARM64. Native mirrors require Screen Recording and Accessibility, and their acceptance test skips when these grants are absent. Windows and Linux native app mirroring are unsupported. Signed and notarized installers, automatic updates, and hardware microphone/desktop-audio checks remain release work.

### Known gaps

- Appearance includes all five camera bodies, density, border contrast, radius, terminal brightness and reduced motion.
- `CameraPlate.tsx`, `RailSpectrum.tsx`, `ui/glass-reveal.tsx` and `ui/gravity-stars.tsx` were left over from the pre-Astryx interface and imported by nothing; they and the CSS that only they used are now deleted. A larger sweep is still open: roughly 700 further lines of `styles.css` pre-date the Astryx port and match no live class, and are worth deleting once a visual-regression baseline can catch a mistake.
- The first-run lens still autoplays `wallpaperswarm.mp4` behind a WebGL halftone shader, which `design-system.md` rules out by default. It is untouched on purpose, and `tests/dither-field.test.ts` pins the shader's invariants.

### Interface decisions worth keeping

Each of these was one fact in two places, or decoration that carried no information:

- **The running count is said once.** It was a status lamp *and* a sentence beside it, in the titlebar and again in the rail footer. The titlebar keeps the lamp (its accessible label still carries the number); the rail keeps the one readable sentence.
- **One home per action.** The project switcher and Settings live in the titlebar; the agent list and Add agent live in the rail. Each had two entrances before.
- **No eyebrow labels.** `MAKE IT YOURS`, `SETUP / 01` and the setup rail's brand block repeated what the heading and titlebar already said, so they are gone. The setup steps lost their `01 / 02 / 03` prefixes because the vertical step nav already implies order.
- **The theme preview card is gone.** It was a card describing the appearance you are already looking at.
