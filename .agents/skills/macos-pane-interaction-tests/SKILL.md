---
name: macos-pane-interaction-tests
description: Build receiver-observed macOS regression tests for pane alignment, exclusive input routing, drag completion, focus, and stale-target recovery.
---

# macOS Pane Interaction Tests

1. Reuse the project's unit and Electron conventions. Reserve the desktop as an exclusive test resource; never run GUI suites or native helpers concurrently.
2. Use isolated temporary app data and fixture output. Preserve user projects, documents, credentials, and unrelated app processes.
3. Unit-test the shared coordinate transform with known content points, Retina intrinsics, insets, letterboxing, resize, negative origins, invalid values, and adjacent-pane boundaries.
4. Launch real AppKit receiver fixtures through LaunchServices. Record NSEvent/NSView hit coordinates, event source PID, window number, button, text marker, and focus state.
5. Exercise two receiver processes and overlapping sibling windows. For each click, text, wheel, shortcut, and drag, assert the intended receiver's actual state and zero matching events elsewhere.
6. Test the renderer-to-IPC-to-helper path separately from direct helper tests. Complete drags at multiple pane sizes, including release outside the pane, focus switch, disconnect, and pane removal.
7. Cover stale/closed windows, wrong PID, permission denial, rapid selection changes, movement, resizing, and relaunch with a new identity. Never relax target assertions to accept any open window.
8. When checking real Freebuff/Cline, use distinct unsent text markers in each composer and harmless scroll/click actions. Inspect both apps after every action; do not send messages or mutate projects just to test input.
9. Save bounded evidence and report exact commands/results. Label mocks, direct native fixtures, full Electron integration, and manual app checks separately.
10. Missing permissions or hardware produce explicit partial results and a manual procedure, never a fabricated pass.

Completion evidence: failing reproduction, unchanged meaningful regression assertions, passing automated commands, app-specific observations, and unchecked display/OS configurations.
