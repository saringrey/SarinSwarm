---
name: macos-coordinate-space-engineering
description: Diagnose and verify native-pane coordinate transforms across captured frames, logical points, Retina pixels, window geometry, and displays.
---

# macOS Coordinate Space Engineering

1. Trace a real event from renderer client coordinates to the native view hit. Record every origin, unit, and transformation direction before editing.
2. Inspect the capture mechanism, video intrinsic dimensions, object-fit rectangle, calibrated frame borders, native window frame, and content/title-bar bounds independently.
3. Keep capture pixels separate from macOS logical points. Normalize against the displayed content once; apply live native geometry once. Never assume a fixed Retina multiplier.
4. Reuse the shared mapping implementation for dispatch and diagnostics. Preserve aspect fit and reject letterbox/padding hits; do not introduce fixed offsets or independently adjusted cursor geometry.
5. Refresh capture calibration after video resize and verify native window identity and geometry at dispatch. Handle movement, display scale changes, and negative global coordinates without flipping Y twice.
6. If a captured border is ambiguous, fail visibly or preserve the measured frame rather than guessing a crop from dark application content.
7. Test center, near-corners, boundaries, unequal scales, frame insets, invalid dimensions, and negative origins. Derive forward presentation points and check the inverse within a stated tolerance.
8. Verify actual NSView event coordinates after native window movement and pane/native resizing. Separate conversion unit tests from real macOS hits.
9. Document supported display configurations, calibration limits, and any necessary private API. Do not claim multiple-display support from a single-display run.

Completion evidence: coordinate-space table, reproduced discrepancy, shared transform change, unit results, and native receiver measurements.
