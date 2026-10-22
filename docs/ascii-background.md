# Splash background

The Canvas2D backdrop reproduces the active **characters** configuration in the
supplied Tree Massivo recipe: 13px cells, 81% stable coverage, average cell colors,
edge emphasis and tone curve; ordered brightness/contrast/saturation/grayscale
adjustments and a 68% blue color blend; wave motion, screen blending, bloom,
chromatic fringes, scan lines, vignette, glow points, and the reveal mask.

The source was not provided with the recipe. The bundled source is NASA's Blue
Marble 2002, credited to NASA's Earth Observatory:
https://science.nasa.gov/resource/blue-marble-2002/

The supplied mask is bundled from:
https://assets.21st.dev/ascii-recipes/masks/user_3HndcNed68bInJp2c1LKM23BqGO/4f54f74a-a2a2-4b8e-a2e7-0616fc2a2c1e.png
Black mask pixels reveal no plain photo. No network requests occur at runtime.

The setup surface is 96% opaque. Other dialogs use their existing opaque surface.
Animation caps at 30fps and 2.4 million backing pixels. Resize samples the source
once and caches glyph rasters; frames never read pixels. Hidden windows stop the
loop. OS and application reduced-motion preferences render one still frame.
The inactive recipe options are retained as provenance, not an ASCII editor API.
