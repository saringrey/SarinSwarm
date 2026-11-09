# Windows window mirroring design

Date: 2026-11-09
Status: Requested in conversation ("we need window mirroring in this build"). Implemented the same day.

## Purpose

Bring live window mirroring and control to the Windows build so that a Windows user can open any app window in a Swarm pane, watch it live and drive it with mouse and keyboard, just as on macOS.

## Approach

Capture already works on Windows: Electron's `desktopCapturer` lists windows as `window:<HWND>:0`, and the existing display-media handler streams the selected one. What was missing is the helper process that `src/main/native-control.ts` uses to list windows with their owner and bounds, and to deliver input.

`native/swarm-control-win.c` is a Win32 counterpart of `native/SwarmControl.swift`. It speaks the same line-delimited JSON protocol, so `native-control.ts` only learns the helper's file name and that Windows needs no permission grants. It is plain C against user32 and dwmapi, statically linked, with no runtime to install (about 80 KB). It runs on every LTSC from 2019 on.

| Request | Windows implementation |
|---|---|
| `windows` | `EnumWindows`: visible, not minimized, not cloaked, not tool windows, at least 100×80. `windowId` is the HWND, matching `desktopCapturer`'s id. Bounds are DWM extended-frame bounds in physical pixels; the process is per-monitor DPI aware (v2). |
| pointer | `PostMessage` of `WM_MOUSEMOVE` / `WM_xBUTTONDOWN` / `UP` / `DBLCLK` to the deepest child under the mapped point, in its client coordinates. The app is not brought forward. |
| scroll | `WM_MOUSEWHEEL` / `WM_MOUSEHWHEEL`; browser deltas (≈100 per notch) are scaled to Windows' 120. |
| text | `WM_CHAR` per UTF-16 unit to the thread's focused control (`GetGUIThreadInfo`). |
| plain key | `WM_KEYDOWN` / `WM_KEYUP`; the app's own `TranslateMessage` produces the character. |
| key with Ctrl/Alt/⌘ | Apps read modifier state from the real keyboard, so this one switches to the app, sends real input with `SendInput` (⌘ maps to Ctrl), and switches back to Swarm. |
| `menu` / menu input | Classic Win32 menu bars via `GetMenu`, posted as `WM_COMMAND`. Apps that draw their own menus (Chromium, UWP) return none, and their menus stay usable inside the mirrored window. |
| `caret` | `GetGUIThreadInfo` caret rectangle, in screen pixels. |
| `resize` | `SetWindowPos`, converting CSS pixels by the window's DPI and allowing for invisible resize borders. |
| `permissions` | Always granted. Windows has no capture or input permission. |

## Limits (said in the UI or errors, not hidden)

- An app running as administrator refuses input from a normal-privilege Swarm (UIPI). The error says so.
- Background posted input works for classic Win32, WinForms, WPF and Chromium/Electron apps. Some DirectX games and a few UWP apps ignore posted input.
- Minimized windows can't be captured and aren't listed.
- Launching apps from the launchpad's Apps tab stays macOS-only. On Windows the launchpad shows Agents, Models and Windows.

## Testing

- `tests/windows-port.test.ts`: helper name, Windows permissions and packaging.
- `tests/native-win/run.mjs` drives the real helper against `tests/native-win/receiver.c`, a known Win32 window that logs what it receives. It checks listing, pointer mapping (pixel deltas), wheel, Unicode text, plain keys, a Ctrl accelerator, the menu bar, menu commands, owner checks and resize. Under Wine every check passes except the menu ones, which Wine can't support across processes and which are skipped there. On real Windows: `node tests/native-win/run.mjs receiver.exe`.
- Still to do on the target machine: mirror a real app (Notepad, VS Code, Explorer) end to end in the packaged build.
