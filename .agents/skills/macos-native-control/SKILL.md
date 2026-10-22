---
name: macos-native-control
description: Engineer reliable macOS native-window interaction, application identity, coordinate mapping, focus, accessibility permissions, and isolated input routing. Use when controlling or embedding native Mac apps.
---

# macOS Native Control

1. Identify the actual stack and supported native integration APIs before changing code.
2. Trace coordinates through every space: display, native window, content area, embedded/presentation surface, and workspace.
3. Document each coordinate space's origin, units, scale, and transformation direction. Account for Retina scaling, window insets, movement, resizing, multiple displays, and negative display coordinates where applicable.
4. Use one authoritative coordinate-mapping path shared by hit-testing, pointer rendering, and input dispatch. Never add unexplained hardcoded offsets.
5. Bind every action to a stable application/process/window identity. Never fall back silently to another target when an identifier is stale or missing.
6. Separate visual selection, native activation, keyboard focus, and agent ownership.
7. Default to exclusive targeting. Broadcast input only after an explicit user action and clear indication of the targets.
8. Handle permission denial, closed apps, stale windows, and unsupported embedding as visible errors with safe recovery.
9. Prefer documented macOS APIs. Avoid private APIs and broad global event interception unless necessary and justified.
10. Test isolation between at least two applications, including focus switches and invalid-target behavior, when the runtime is available.

Report which checks were automated, manually exercised, or not possible in the current environment. Never claim native behavior is verified based only on a successful build.
