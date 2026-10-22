# Extractable components
## CameraPlate
- Source: `src/renderer/components/CameraPlate.tsx`
- Category: layout
- Description: Live session counts and uptime readout.
- Extractable props: live, parked (counts).
- Hardcoded: labels, typography, finish display.
## Sidebar
- Source: `src/renderer/components/Sidebar.tsx`
- Category: layout
- Description: Workspace session navigation, shared inside workspace only.
- Extractable props: canResume, activeAgent, liveCount.
- Hardcoded: icons, labels, styles.
## ConnectPanel
- Source: `src/renderer/components/ConnectPanel.tsx`
- Category: layout
- Description: Shared provider discovery rows inside setup and settings.
- Extractable props: compact, connectedCount, showAddForm.
- Hardcoded: labels, icons, row styles; use clearly labelled example providers in drafts.
## Draft target extraction decision
The baseline captures only the compose step, which renders neither Sidebar nor CameraPlate nor ConnectPanel. No shared layout component is needed in the baseline. Existing primitive shaders are basic visual primitives, not reusable DraftComponents. The redesigned prototype should use a new consistent shell within the single interactive draft.
