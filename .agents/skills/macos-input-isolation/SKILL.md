---
name: macos-input-isolation
description: Enforce one destination per native-pane input event with stable window identity, exclusive focus ownership, and safe drag/lifecycle handling.
---

# macOS Input Isolation

1. Trace pointer, wheel, keyboard, paste, and menu input through renderer listeners, IPC validation, ownership checks, and native dispatch. Identify all listeners and their cleanup.
2. Bind each pane to its capture-source ID, Quartz window ID, and validated process ID. Never resolve identity from pane order or silently choose another window.
3. Use the workspace's selected panel as routing authority; distinguish selection from per-group Dockview activity, DOM keyboard focus, native activation, and automation ownership.
4. Keep hover inactive in other panes. Keyboard requires selected pane and actual keyboard focus. Explicit broadcast applies only to the targets and action the user chose.
5. Bind a drag on mouse-down, capture the pointer, flush the final move before mouse-up, and release exactly once on cancellation, selection loss, disconnect, or removal. Never transfer a held drag to another target.
6. Dispatch to the exact owning process/window. Reject stale, closed, ambiguous, unauthorized, or replaced targets; no global/broadcast fallback after an error.
7. Serialize automation leases per app process where sibling windows share keyboard state. Hold the lease until input cleanup is confirmed; report failed release honestly.
8. Test two distinct receiver processes plus sibling windows with overlapping bounds. Record receiver markers, not only IPC calls or a lack of crashes.
9. Cover clicks, text/shortcuts, scroll, drags, rapid focus changes, inactive panes, closed windows, PID mismatch, and permission failure. Assert zero corresponding events in every unrelated receiver.

Completion evidence: routing invariants, listener/lease lifecycle review, actual receiver event logs, and remaining OS limitations.
