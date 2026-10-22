---
name: macos-app-display-architecture
description: Engineer truthful native app surfaces with capture, target-specific input, application identity, permissions, and safe window lifecycle recovery.
---

# macOS App Display Architecture

1. Identify whether the surface is a native child window, captured media stream, remote session, webview, or image. Explain the actual mechanism; do not call a capture native reparenting.
2. Inspect launch selection, LaunchServices identity, window enumeration, capture-source preparation, media-track ownership, and target input bridge before changing architecture.
3. Launch the requested installed app and require a deliberate window choice when multiple candidates exist. Preserve user data and do not terminate unrelated app instances for convenience.
4. Bind capture and input to the same stable process/window identity. Detect closed or replaced windows and present reconnect/change-window recovery without automatic retargeting.
5. Treat Screen Recording and Accessibility separately. Observation can work without input permission; permission checks must reflect the actual installed signed bundle.
6. Stop tracks, observers, subscriptions, pending launches, and held input on disconnect/removal. Cancel late launch results using session generation identity.
7. Resize only the selected native window with measured logical bounds. Wait for rendered capture geometry to settle before recalibrating input; retain an option to keep the current app size.
8. Prefer documented APIs. If exact window-local dispatch requires a private API, explain the measured reason, detect unavailability, fail closed, and record compatibility risk.
9. Verify real capture frames and representative interaction after resize/reconnect. Measure sample resolution, frame cadence, and dropped frames without promising universal zero latency.

Completion evidence: architecture diagram, target/capture lifecycle, permission behavior, receiver-level tests, and honest capture/embedding limitations.
