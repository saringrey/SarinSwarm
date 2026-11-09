# Windows port (core cockpit) design

Date: 2026-11-09
Status: Approved in conversation ("Core first, mirroring next", then "implement it and build it for real")

## Purpose

Sarin's Swarm runs on macOS only. This work makes the core cockpit run and install on Windows 10 LTSC and later: terminals, agents, orchestration, providers, projects, the tray, media and the full interface. Native window mirroring and app control on Windows is a separate sub-project with its own spec.

## Target

- Minimum OS: Windows 10 Enterprise LTSC 2019 (version 1809, build 17763), x64. LTSC 2021 (build 19044) and Windows 11 / LTSC 2024 also apply.
- LTSC has no Microsoft Store, App Installer/winget, Windows Terminal or PowerShell 7. The app must not depend on any of them. The default shell stays Windows PowerShell 5.1 (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`), which every LTSC ships, with `cmd.exe` as fallback.
- Fonts: Cascadia is not present on LTSC. Monospace stacks fall back to Consolas.

## Scope

1. **Terminals.** node-pty is moved to `1.2.0-beta.18`, Microsoft's release that ships N-API prebuilt binaries for win32-x64/arm64, darwin and linux. That removes the need to compile node-pty with Visual Studio on Windows. 1.2 drops winpty and uses the system ConPTY, which exists from build 17763. The build-17763 ConPTY is older than later builds' (rendering and resize quirks); this is a known risk to verify on a real LTSC 2019 machine.
2. **Process lifecycle.** On Windows there are no POSIX process groups. Stopping an orchestrated agent runs `taskkill /PID <pid> /T /F` so the whole tree dies. Pause/resume keeps its existing "requires Unix process-group support" error.
3. **Resource sampling.** `/bin/ps` is replaced on Windows by one PowerShell query of `Win32_PerfFormattedData_PerfProc_Process`, printed in the same `pid ppid cpu rssKB` shape the existing parser reads, so the descendant walk is shared. CPU on Windows is the current interval value, not a lifetime average, and the scope string says so.
4. **Window chrome.** The window stays frameless. On Windows it uses `titleBarStyle: 'hidden'` with a `titleBarOverlay` so Windows draws its own minimize, maximize and close buttons in the theme's colours over the existing drag region.
5. **Interface.** On Windows:
   - The shortcut sheet shows `Ctrl` and `Shift` instead of `⌘` and `⇧`. Handlers already accept Ctrl.
   - Copy that says "this Mac" becomes "this computer".
   - The macOS-apps settings section, the permission banners, the launchpad's Apps/Windows tabs and the Spotify widget are hidden instead of failing.
6. **Packaging.** `electron-builder --win nsis --x64`: per-user install (no admin), `build/icon.ico` generated from `build/icon-1024.png`, the macOS helper not copied, the node-pty prebuilds unpacked from asar. `npm run package:win` produces `release/Sarin's Swarm Setup <version>.exe`.

## Out of scope

- Window mirroring, input injection, app menus and the launchpad's native apps on Windows (next sub-project: a Win32 helper replacing `native/SwarmControl.swift`).
- A Windows media-session replacement for the Spotify widget.
- Code signing. The installer is unsigned, so SmartScreen will warn on first run.
- Auto-update, MSIX/AppX and the Store (unavailable on LTSC anyway).

## Error handling

Every Windows-unavailable feature is hidden in the interface and still guarded in main with the existing error messages. A missing PowerShell or a slow WMI query returns the existing "measurements unavailable" sample, never zeros.

## Testing

- Unit tests (run anywhere): the taskkill argument builder, the Windows resource-sample query output feeding the shared parser, the shortcut glyph mapping, and the `win32` build settings in `package.json`.
- `npm run typecheck` and `npm test` stay green.
- Cross-build: the NSIS installer is built on Linux and its contents inspected (exe, `app.asar`, unpacked `conpty.node`, `conpty.dll`).
- Must be done on the target machine: install and launch on LTSC 2019/2021, start a PowerShell agent, run the Playwright suite. This cannot be done from the build container and is reported as such.
