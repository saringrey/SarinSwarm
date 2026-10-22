# Valley splash

The backdrop is an original image generated with the built-in image generation tool, saved at `src/renderer/assets/splash-valley.png` (1672 × 941). It is a Blender-style image, not a Blender scene or a pre-rendered video.

`SplashLandscape.tsx` animates the image with a lightweight WebGL matte-painting treatment: slow camera drift, localized water ripples and glints, foreground wind, and cloud drift. It keeps the still image underneath the canvas for loading, reduced motion, pause, and graphics failure. Rendering stops while the document is hidden, respects the app's setup-animation preferences, and releases GPU resources on dismissal. No network connection or new dependency is required at runtime.

## Generation prompt

Use case: stylized-concept. Create a finished ultra-high fidelity cinematic environment background for a premium macOS app splash, landscape 16:9, ideally 3840x2160. No text, logos, interface, borders or watermark. The reference mood is a blissful vivid green alpine valley around a sapphire blue lake, a huge clean deep azure sky with a few softly lit white clouds, warm late-afternoon sunlight from upper left. Make an original distinct valley: broad asymmetrical crescent-shaped lake across the lower middle, a long forested peninsula reaching from the left shoreline, distant layered blue ridges with a distinctive twin summit slightly right of center, emerald meadows descending from both sides, scattered small deciduous trees with beautifully modeled canopies, a rich foreground meadow of fine grasses, white daisies, small yellow buttercups and a few violet flowers, mossy boulders near the lower corners. Camera from a gently sloping meadow looking across the lake, wide 28mm lens. Composition: horizon around 54% of image height; sky occupies upper half, lake occupies roughly x 28%-78%, y 63%-80%, flowers and grasses occupy bottom 18%. Keep center-upper sky clean for live white title overlay. Super high quality Blender Cycles / Octane path-traced rendering, extraordinarily detailed photoreal PBR foliage, translucent petals, golden rim light, soft global illumination, physically beautiful water reflections, atmospheric aerial perspective, restrained depth of field only at the very nearest flowers, tack-sharp middle distance. Rich natural luminous color, expensive cinematic landscape, inviting and serene, beautiful believable terrain, polished naturalistic 3D render. Not an illustration, not painterly, not flat, not low poly, not oversharpened, no giant fantastical peaks, no buildings, no humans.

## Spring workspace and app icon

The same valley artwork now appears in the sidebar, task composer, empty workspace, Settings and app launcher. Shared forest-glass, blue-sky and mint tokens carry the palette into panes and controls. CSS light sweeps add warm photo glints without moving interactive targets; both macOS and app reduced-motion settings stop them. User-selected accent colors still control primary buttons and focus highlights.

The new icon is an original generated sculpture of three emerald and turquoise glass leaves swirling into an S-shaped center, with a warm gold glint. A second image-generation pass removed the outer white background, preserving the rounded tile. The transparent 1024px master is `build/icon-1024.png`, packaged as `build/icon.icns`; `src/renderer/assets/swarm-icon.png` is the small in-app rendition. Standard macOS `sips` and `iconutil` produced the size variants. The DMG uses the valley artwork and this icon.

## Splash motion revision — 2026-10-16

The foreground now includes two layers of tapered grass blades bending in shared wind gusts, stronger localized meadow sway, and occasional warm sun shafts that fade in and out. Pause, macOS/app reduced motion, hidden-document suspension, and graphics fallback remain supported. Decorative taglines and the duplicate header name were removed; the main wordmark and functional setup labels remain. The sidebar tagline was also removed.

The production build and five focused Electron checks passed. The updated graphics test reads rendered pixels at different times to verify foreground and sunlight changes, checks removal of the taglines, and exercises pause, reduced motion and GPU context recovery. It also passed against the packaged app. Eight compiled files match the signed archive. The refreshed DMG checksum and mounted app were verified; all three installed copies passed strict recursive signature checks and match the DMG's app archive, native helper and icon.

The preceding spring build and DMG are backed up in `release/backups/splash-motion-20261016-195443/`. The installer remains at `release/spring-20261016/Sarin's Swarm-0.1.0-arm64.dmg`, with an updated `SHA256SUMS.txt`. This remains an arm64 ad-hoc signed release; the full native-input/media suite was not rerun for this visual revision.

## Shared green surfaces and botanical details — 2026-10-16

Splash, dialog and popover surfaces now derive from one forest-green mix of the saved panel color. Splash borders and shading use the workspace's spring palette as well. The splash continues to follow changes to Panels & menus after reload.

A small transparent wildflower sprig (`src/renderer/assets/spring-flowers.png`) is shared across the splash panel and scenic workspace, sidebar, Settings and launcher headers. It is rendered at 22% opacity behind controls, with pointer input disabled. The original artwork was generated with the built-in image tool using this prompt: delicate sparse alpine sprig, three white daisies with buttery yellow centers, two small muted lilac flowers, fine sage stems, photoreal Blender-style rendering with warm translucent petals, isolated transparent background, no text or landscape. macOS sips resized the resulting PNG to 512 pixels; no dependency was added.

## Valley glass and expansion — 2026-10-17

The splash setup surface now uses a translucent sky/lake/meadow/sunlight gradient over a 28%-opacity mix of the saved panel color. Backdrop blur lets the animated scene supply the panel's local colors, while a pale sky edge and soft shadow keep the controls distinct. The scene remains inside an opaque native window; desktop wallpaper cannot show through.

The setup panel eases from 94% scale with a small rise over 600ms at the default speed. Its animation releases the transform when finished, preserving backdrop blur and stable control geometry. The macOS window's existing setup-to-workspace resize now uses Electron's native bounds animation. App and system reduced motion disable these movements; the main process also independently checks macOS's motion preference and validates the new IPC argument.

Validation: production build, 180 unit checks, and six packaged Electron checks passed, including native animation arguments and final window bounds, panel entrance completion, app/system reduced motion, custom surface-color persistence, GPU recovery, compact layouts and control activation. Nine compiled files match the signed package. Full native-input/media tests were not rerun. The installer is now `release/spring-20261017/Sarin's Swarm-0.1.0-arm64.dmg`; the preceding app is archived in `release/backups/glass-20261017-012922/`, with the preceding DMG retained in the October 16 release folder.
