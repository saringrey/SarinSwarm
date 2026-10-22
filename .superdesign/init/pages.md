# Page dependencies

## Workspace
```text
- src/renderer/App.tsx
  - src/renderer/components/DockLayout.tsx
    - src/renderer/components/AgentTerminal.tsx
      - src/renderer/components/../lib/sessions.ts
      - src/renderer/components/../lib/theme.ts
        - src/renderer/components/../lib/storage.ts
      - src/renderer/components/../lib/workspace.tsx
    - src/renderer/components/Visualizer.tsx
      - src/renderer/components/../lib/workspace.tsx (already listed)
      - src/renderer/components/../lib/audio.ts
    - src/renderer/components/GifDeck.tsx
      - src/renderer/components/../../shared/bridge.ts
      - src/renderer/components/../lib/media.ts
        - src/renderer/components/../lib/../../shared/bridge.ts (already listed)
      - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/BroadcastDeck.tsx
      - src/renderer/components/../lib/sessions.ts (already listed)
      - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/PaneTab.tsx
    - src/renderer/components/ui/gravity-stars.tsx
      - src/renderer/lib/utils.ts
    - src/renderer/components/../lib/storage.ts (already listed)
    - src/renderer/components/../lib/layout.ts
      - src/renderer/components/../lib/sessions.ts (already listed)
    - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/../lib/sessions.ts (already listed)
    - src/renderer/components/PaneTab.tsx (already listed)
  - src/renderer/components/BroadcastDeck.tsx (already listed)
  - src/renderer/components/SplashScreen.tsx
    - src/renderer/components/ui/dither-field.tsx
      - src/renderer/lib/utils.ts (already listed)
    - src/renderer/components/ui/glass-reveal.tsx
      - src/renderer/lib/utils.ts (already listed)
    - src/renderer/components/ConnectPanel.tsx
      - src/renderer/components/../lib/providers.ts
        - src/renderer/components/../lib/../../shared/bridge.ts (already listed)
        - src/renderer/components/../lib/sessions.ts (already listed)
      - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/../lib/layout.ts (already listed)
    - src/renderer/components/../lib/plate.ts
  - src/renderer/components/Sidebar.tsx
    - src/renderer/components/../lib/sessions.ts (already listed)
    - src/renderer/components/RailSpectrum.tsx
      - src/renderer/components/../lib/audio.ts (already listed)
  - src/renderer/components/Settings.tsx
    - src/renderer/components/../lib/storage.ts (already listed)
    - src/renderer/components/ConnectPanel.tsx (already listed)
    - src/renderer/components/DockLayout.tsx (already listed)
  - src/renderer/components/CameraPlate.tsx
  - src/renderer/lib/sessions.ts (already listed)
  - src/renderer/lib/layout.ts (already listed)
  - src/renderer/lib/providers.ts (already listed)
  - src/renderer/lib/storage.ts (already listed)
  - src/renderer/lib/theme.ts (already listed)
  - src/renderer/lib/workspace.tsx (already listed)
```

## First-launch setup
```text
- src/renderer/components/SplashScreen.tsx
  - src/renderer/components/ui/dither-field.tsx
    - src/renderer/lib/utils.ts
  - src/renderer/components/ui/glass-reveal.tsx
    - src/renderer/lib/utils.ts (already listed)
  - src/renderer/components/ConnectPanel.tsx
    - src/renderer/components/../lib/providers.ts
      - src/renderer/components/../lib/../../shared/bridge.ts
      - src/renderer/components/../lib/sessions.ts
    - src/renderer/components/../lib/workspace.tsx
  - src/renderer/components/../lib/layout.ts
    - src/renderer/components/../lib/sessions.ts (already listed)
  - src/renderer/components/../lib/plate.ts
```

## Settings
```text
- src/renderer/components/Settings.tsx
  - src/renderer/components/../lib/storage.ts
  - src/renderer/components/ConnectPanel.tsx
    - src/renderer/components/../lib/providers.ts
      - src/renderer/components/../lib/../../shared/bridge.ts
      - src/renderer/components/../lib/sessions.ts
    - src/renderer/components/../lib/workspace.tsx
  - src/renderer/components/DockLayout.tsx
    - src/renderer/components/AgentTerminal.tsx
      - src/renderer/components/../lib/sessions.ts (already listed)
      - src/renderer/components/../lib/theme.ts
        - src/renderer/components/../lib/storage.ts (already listed)
      - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/Visualizer.tsx
      - src/renderer/components/../lib/workspace.tsx (already listed)
      - src/renderer/components/../lib/audio.ts
    - src/renderer/components/GifDeck.tsx
      - src/renderer/components/../../shared/bridge.ts (already listed)
      - src/renderer/components/../lib/media.ts
        - src/renderer/components/../lib/../../shared/bridge.ts (already listed)
      - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/BroadcastDeck.tsx
      - src/renderer/components/../lib/sessions.ts (already listed)
      - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/PaneTab.tsx
    - src/renderer/components/ui/gravity-stars.tsx
      - src/renderer/lib/utils.ts
    - src/renderer/components/../lib/storage.ts (already listed)
    - src/renderer/components/../lib/layout.ts
      - src/renderer/components/../lib/sessions.ts (already listed)
    - src/renderer/components/../lib/workspace.tsx (already listed)
    - src/renderer/components/../lib/sessions.ts (already listed)
    - src/renderer/components/PaneTab.tsx (already listed)
```
