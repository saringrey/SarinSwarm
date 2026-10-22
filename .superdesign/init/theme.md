# Current theme token summary
System sans UI; SF Mono/Menlo terminal. bg #08090a; surface #121518; surface-2 #181c20; surface-3 #20252a; terminal well #0a0c0d; text #eef1f2, secondary #b9c2c7, muted #8a959b. Silver accent #d7dee2, partner #93a4ad. Success #5ec495, warning #d9a748, danger #dd6f63. Radius 4/6/8/9px; gutter 14px; rules white at 6.5% alpha. Transitions 80/140/240ms. Responsive at 1080/880/560px. Most spacing/type sizes are hardcoded. Styles use Tailwind import alongside custom CSS. New implementation must follow Astryx component/token guidance.

# Raw theme sources

### `src/renderer/styles.css`

```css
@import 'tailwindcss';

/* ============================================================================
   Sarin's Swarm — camera interface

   A cockpit built like a camera body: machined panels, hard rules, engraved
   silkscreen and one hot indicator. Where the old shell was soft translucent
   glass with light standing in for borders, this one is opaque and literal —
   every separation is a real 1px rule, because a camera's panels are real
   objects bolted to a real chassis.

   Two rules carry the whole look:

     1. Nothing glows that isn't an indicator. Accent appears on state and
        nothing else. The old system's "accent everywhere" is what made it
        read as decoration rather than as equipment.
     2. Panels are opaque. There is no backdrop-filter anywhere, so contrast is
        arithmetic instead of a guess: tests/contrast.test.ts reads these exact
        values and fails if any ink token drops below 4.5:1.

   The caustics lens on the launch screen is the one piece of glass left, and
   it earns its place: it is the view through the camera.
   ========================================================================== */

:root {
  color-scheme: dark;

  --font-ui: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, system-ui, sans-serif;
  --font-mono: ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace;

  /* --- chassis ------------------------------------------------------------ */

  /* Opaque film-back black. The shell sits on the desktop, not over it. */
  --bg: #08090a;
  /* The machined panel ramp. Four steps, no translucency, no blur. */
  --surface: #121518;
  --surface-2: #181c20;
  --surface-3: #20252a;
  --float: #1b1f23;
  --well: #0a0c0d;
  --bar-base: #15181b;
  /* The recess behind floating chrome. Distinct from --well, which is the
     terminal's floor: this one is for panels that sit ON something. */
  --scrim: #08090a;

  /* Real rules. This is the brutal half of brutalist-elegant: a boundary you
     can point at, machined the same way on every panel. One scalar drives every
     rule on the chassis, so the whole body tightens or loosens together.

     Quieter by default than the first pass: 0.065 rather than 0.09. A rule you
     can point at does not also need to be assertive — at 0.09 every surface
     boundary was competing for attention at once, which is the visual
     equivalent of everyone talking. The boundary is still unambiguous. */
  --edge: 0.065;
  --rule: rgb(255 255 255 / var(--edge));
  --rule-strong: rgb(255 255 255 / calc(var(--edge) * 1.9));
  --seam: var(--rule);

  /* Recessed edges: a dark line above, a light line below. */
  --engrave: rgb(0 0 0 / 0.6);
  --silk: rgb(255 255 255 / 0.05);

  /* Ink. Three steps, and the third is only ever for silkscreen labels. On a
     dark body, ink contrast is alpha over the panel, so one scalar does it —
     but it deliberately does not touch --fg-3. Silkscreen is the smallest type
     on the chassis, so it is the one ink a user must not be able to dim away,
     and it is set as light as AA allows on the lightest panel. */
  --ink: 1;
  --fg: rgb(238 241 242 / var(--ink));
  --fg-2: rgb(185 194 199 / calc(0.55 + var(--ink) * 0.45));
  --fg-3: #8a959b;

  /* Accent. One colour, used for state and indicators only. */
  --accent: #d7dee2;
  --accent-2: #93a4ad;
  --accent-fg: #0a0d0f;
  --accent-hi: color-mix(in srgb, var(--accent) 55%, white);
  /* Accent as *text*. The raw accent is a surface colour and is far too dark
     on a panel, so small accent text uses this lighter mix of the same hue. */
  --accent-text: color-mix(in srgb, var(--accent) 45%, white);
  --accent-soft: color-mix(in srgb, var(--accent) 14%, transparent);
  --accent-line: color-mix(in srgb, var(--accent) 42%, transparent);

  /* Status. Named, because a camera body labels its lamps. Pulled back from
     full neon to roughly 80% saturation: these are indicator lenses behind
     diffusers, not LED stickers. They only have to be distinguishable, and
     at full chroma they were the loudest thing on an entirely grey body. */
  --ok: #5ec495;
  --warn: #d9a748;
  --danger: #dd6f63;
  --rec: #d4594d;
  --star: #e6f4ff;

  /* Radii. Small on purpose: machined parts have crisp arrises. */
  --radius-sm: 4px;
  --radius: 6px;
  --radius-lg: 8px;
  --radius-shell: 9px;
  /* The frame. The shell is inset by this so the wallpaper layer has somewhere
     to actually be seen — every panel in the cockpit is opaque (deliberately,
     see rule 2), so without a frame the wallpaper would sit behind 100% of
     opaque pixels and be invisible. The window itself is still opaque black:
     nothing here is the desktop showing through. */
  --gutter: 14px;

  /* The lens dye. Deliberately NOT the accent and deliberately not per-body:
     the launch lens is a photograph, not an indicator, so it must not change
     hue when you change finish. This is C-41 process cyan — the colour light
     actually takes when it goes through water and film — and it is the reason
     the lens still reads as glass on the greyscale Black Chrome body, where an
     accent-painted plate washes out to white. */
  --dye: #2fd4e0;
  --dye-2: #7ef0d0;

  /* The one brightness knob: how far the indicator bleeds. Low by default — a
     lamp that lights its own halo is a second visual event on top of the one
     that carries the meaning. */
  --indicator: 0.3;

  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
  --spring: cubic-bezier(0.2, 0, 0, 1);
  --dur-1: 80ms;
  --dur-2: 140ms;
  --dur-3: 240ms;

  /* Recesses and raised parts, cut rather than blurred. */
  --shadow-pop: 0 1px 0 rgb(255 255 255 / 0.04), 0 12px 30px -14px rgb(0 0 0 / 0.72);
  --shadow-raised: 0 1px 0 var(--silk), inset 0 -1px 0 rgb(0 0 0 / 0.4);
  --shadow-sunken: inset 0 1px 3px rgb(0 0 0 / 0.5), inset 0 0 0 1px var(--rule);

  font-family: var(--font-ui);
  font-synthesis: none;
  -webkit-font-smoothing: antialiased;
  color: var(--fg);
}

/* Five bodies off one chassis. Same panels, same rules, different anodising. */
/* Bodies. Quieted the same way as the status lamps: the hues are intact but
   the chroma is pulled back, so picking a body reads as a finish rather than as
   a change of temperature. */
[data-theme='chrome'] { --accent: #d7dee2; --accent-2: #93a4ad; --accent-fg: #0a0d0f; }
[data-theme='rec'] { --accent: #d9695f; --accent-2: #d9975f; --accent-fg: #1c0605; --accent-line: color-mix(in srgb, var(--accent) 50%, transparent); }
[data-theme='tungsten'] { --accent: #d9a748; --accent-2: #cf8455; --accent-fg: #191104; --accent-line: color-mix(in srgb, var(--accent) 50%, transparent); }
[data-theme='cyanotype'] { --accent: #74aad6; --accent-2: #7fc9d8; --accent-fg: #05101a; }
[data-theme='mono'] { --accent: #e8ecee; --accent-2: #8d979c; --accent-fg: #0b0e10; }

/* --- base ---------------------------------------------------------------- */

* { box-sizing: border-box; }

/* Fully black and fully opaque. Nothing here is ever see-through, so there is
   no such thing as a surprise background behind the type. */
html, body { height: 100%; margin: 0; overflow: hidden; background: #000; }

body { padding: var(--gutter); }

#root { height: 100%; }

button, input, select, textarea { font: inherit; color: inherit; }
button { border: 0; padding: 0; background: none; cursor: pointer; }
button:disabled { cursor: not-allowed; }

:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 3px; }
::selection { background: var(--accent-soft); }

* { scrollbar-width: thin; scrollbar-color: rgb(255 255 255 / 0.16) transparent; }
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-thumb { background: rgb(255 255 255 / 0.14); border: 3px solid transparent; background-clip: content-box; border-radius: 8px; }
::-webkit-scrollbar-thumb:hover { background: rgb(255 255 255 / 0.26); }
::-webkit-scrollbar-corner { background: transparent; }

input[type='checkbox'], input[type='range'] { accent-color: var(--accent); }
input[type='checkbox'] { width: 13px; height: 13px; }
input[type='color'] { padding: 0; border: 0; border-radius: 4px; background: none; overflow: hidden; cursor: pointer; }
input[type='color']::-webkit-color-swatch-wrapper { padding: 0; }
input[type='color']::-webkit-color-swatch { border: 0; border-radius: 4px; }

.spacer { flex: 1; }

/* --- shell --------------------------------------------------------------- */

.app-shell {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  /* Kept even though the shell now sits on black rather than over the desktop:
     corner radius is a user-facing body control and the panels inside still
     have to agree with it. */
  border-radius: var(--radius-shell);
  background: #000;
  /* Lifts the cockpit off the wallpaper. The shadow is what makes the frame
     read as depth rather than as a border. */
  box-shadow: 0 0 0 1px rgb(255 255 255 / 0.05), 0 16px 40px -18px rgb(0 0 0 / 0.72);
  /* The pointer position, normalised to -1..1 on each axis and written by the
     wallpaper. It lives here so one JS write repaints the wallpaper without
     touching React state or re-rendering the tree. */
  --mx: 0;
  --my: 0;
}

/* The titlebar stacks ABOVE app-body, and this is load-bearing rather than
   cosmetic: it is a stacking context, so the settings popover's own z-index
   is resolved inside it. At parity with app-body the later sibling won and the
   xterm link layer swallowed clicks on the panel below. The titlebar is chrome,
   so raising it is the honest fix — not patching the popover. */
.titlebar { position: relative; z-index: 5; }
.app-body { position: relative; z-index: 1; }

/* --- wallpaper ----------------------------------------------------------- */

/* The one piece of the main app that is not a panel. It is a single fixed
   layer behind everything, painted with two gradients and one repeating grain,
   so it costs no GPU time and no frames: the only JavaScript involved writes
   two custom properties on pointer move.

   The amplitudes are deliberately tiny. On a black body the temptation is to
   make this "visible", and a visible wallpaper behind a dense terminal turns
   into noise that fights the type. It has to be felt rather than looked at, so
   it stays well under the contrast of the faintest silkscreen and never
   approaches the rule alpha. */
.wallpaper {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background:
    /* The pool of light, which follows the pointer. */
    radial-gradient(58% 46% at calc(50% + var(--mx) * 22%) calc(38% + var(--my) * 18%), rgb(255 255 255 / 0.018), transparent 72%),
    /* A cooler counter-light on the opposite side, so the response has depth
       instead of reading as one lamp sliding around. */
    radial-gradient(46% 40% at calc(24% - var(--mx) * 16%) calc(84% - var(--my) * 14%), rgb(120 170 255 / 0.01), transparent 70%),
    /* A barely-there vertical grade, so the wallpaper has a top. */
    linear-gradient(180deg, rgb(255 255 255 / 0.01), transparent 42%);
}

/* Film grain, as a data-URI tile so it costs no request. Sub-pixel and very
   low contrast; this is what stops the large flat gradients from banding on an
   8-bit panel. */
.wallpaper::after {
  content: '';
  position: absolute;
  inset: 0;
  opacity: 0.35;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.055'/%3E%3C/svg%3E");
}

/* Under reduced motion the pointer light still tracks — it is not an animation,
   it is a direct response to input — but the transition is removed so the
   surface snaps instead of easing. */
@media (prefers-reduced-motion: no-preference) {
  .wallpaper { transition: none; }
}

/* --- splash -------------------------------------------------------------- */

/* The splash is a session composer over a looped clip, not a loading bar. The
   clip is decorative and sits BEHIND the halftone field, which is what keeps
   it from looking like a video player. */
.splash {
  position: fixed;
  inset: var(--gutter);
  z-index: 95;
  display: grid;
  border-radius: var(--radius-shell);
  overflow: hidden;
  /* Pure black, because the shader is strictly binary: any base tone here would
     show up as a third colour through the transparent corners of the canvas. */
  background: #000;
  transition: opacity var(--dur-3) var(--ease-out);
}
.splash.leaving { opacity: 0; pointer-events: none; }

.splash-film { position: absolute; inset: 0; z-index: 0; overflow: hidden; }
/* cover, centred, so a 960x384 clip fills any window without letterboxing. */
.splash-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: grayscale(1) contrast(1.15); }

/* The composer is OPAQUE, like every other panel on this body. Rule 2 says no
   backdrop-filter anywhere, and translucent type over a moving image is
   unreadable anyway. Dimming the film is the honest way to give type a
   ground. */
.splash-film { opacity: 0.62; }
.splash-creator {
  position: relative;
  z-index: 1;
  align-self: center;
  justify-self: center;
  display: grid;
  gap: 16px;
  width: min(600px, calc(100% - 48px));
  max-height: calc(100% - 48px);
  padding: 26px 28px 20px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--rule-strong), 0 24px 60px -18px rgb(0 0 0 / 0.85);
  overflow-y: auto;
}

.splash-creator-head { display: grid; gap: 5px; text-align: center; }
.splash-eyebrow { margin: 0; color: var(--fg-3); font-size: 9.5px; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; }
.splash-heading { margin: 0; font-size: 19px; font-weight: 500; letter-spacing: -0.01em; }
.splash-sub { margin: 0; color: var(--fg-3); font-size: 12px; line-height: 1.55; }

.splash-counts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.splash-count {
  display: grid;
  gap: 1px;
  padding: 10px 6px;
  border-radius: var(--radius);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--rule);
  color: var(--fg-2);
  text-align: center;
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}
.splash-count:hover { background: var(--surface-3); }
.splash-count b { font-family: var(--font-mono); font-size: 17px; font-weight: 500; color: var(--fg); }
.splash-count span { font-size: 9.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--fg-3); }
.splash-count.selected { background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--accent-line); }
.splash-count.selected b { color: var(--accent-text); }

.splash-agents { display: grid; gap: 5px; margin: 0; padding: 0; list-style: none; }
.splash-agent { display: grid; grid-template-columns: 24px 1fr; align-items: center; gap: 8px; }
.splash-agent-id { font-family: var(--font-mono); font-size: 10px; color: var(--fg-3); text-align: right; font-variant-numeric: tabular-nums; }
.splash-agent-task {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: inset 0 0 0 1px var(--rule);
  color: var(--fg);
  font-size: 12px;
}
.splash-agent-task::placeholder { color: var(--fg-3); }
.splash-agent-task:focus-visible { outline: 2px solid var(--accent); outline-offset: -1px; }

.splash-actions { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
.splash-summary { color: var(--fg-3); font-size: 11px; }

/* --- scanline overlay ---------------------------------------------------- */

.scanlines::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 90;
  pointer-events: none;
  border-radius: var(--radius-shell);
  background: repeating-linear-gradient(to bottom, rgb(0 0 0 / 0.16) 0 1px, transparent 1px 3px);
}

/* --- titlebar ------------------------------------------------------------ */

.titlebar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 46px;
  flex: none;
  padding: 0 0 0 12px;
  background: var(--bar-base);
  box-shadow: inset 0 -1px 0 var(--rule), inset 0 1px 0 var(--silk);
  -webkit-app-region: drag;
}
.titlebar button, .workspace-switcher, .camera-plate { -webkit-app-region: no-drag; }

.brand { display: flex; align-items: center; gap: 8px; padding-right: 4px; }
.brand-mark {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  color: var(--accent-fg);
  background: var(--accent);
  box-shadow: inset 0 -1px 0 rgb(0 0 0 / 0.25), 0 1px 0 rgb(255 255 255 / 0.08);
}
.brand-name { font-size: 12.5px; font-weight: 600; letter-spacing: -0.01em; }

.workspace-switcher {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  max-width: 300px;
  padding: 0 9px;
  border-radius: var(--radius-sm);
  color: var(--fg-2);
  font-size: 12px;
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  transition: color var(--dur-1) var(--ease-out), background-color var(--dur-1) var(--ease-out);
}
.workspace-switcher:hover { color: var(--fg); }
.workspace-switcher:active { transform: scale(0.98); }
.workspace-switcher span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* The top-plate LCD. This is the camera chrome: engraved labels, leading-zero
   counters and a record lamp, sitting in a milled recess in the chassis. */
.camera-plate {
  display: flex;
  align-items: stretch;
  gap: 1px;
  height: 26px;
  margin-left: 4px;
  padding: 1px;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  font-family: var(--font-mono);
  overflow: hidden;
}
.plate-field { display: flex; align-items: center; gap: 5px; padding: 0 8px; background: var(--surface); }
.plate-field b { font-size: 11px; font-weight: 600; color: var(--fg); font-variant-numeric: tabular-nums; letter-spacing: 0.04em; }
/* Silkscreen: the engraved label style a camera body uses for every control.
   The hierarchy is real but the weight is not — engraved labels are quiet by
   nature, and 600 made them read as headings. */
.plate-field span { font-size: 8.5px; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; color: var(--fg-3); }
.plate-field.rec { background: var(--surface-3); }
.plate-field.rec b { color: var(--accent-text); }
.plate-lamp { width: 6px; height: 6px; border-radius: 50%; background: var(--rec); box-shadow: 0 0 calc(4px + var(--indicator) * 6px) var(--rec); animation: rec-blink 2.8s var(--ease-in-out) infinite; }
/* Unlit is not unbuilt: a real lamp is an LED recessed in a milled bezel, so it
   keeps its ring and loses only the bleed. Nothing glows while idle. */
.plate-lamp.idle { background: var(--fg-3); box-shadow: 0 0 0 1px var(--rule), inset 0 0 0 1px rgb(0 0 0 / 0.55); animation: none; }
@keyframes rec-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }

.env-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 9px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  box-shadow: var(--shadow-raised);
  font-size: 11px;
  color: var(--fg-2);
}

.window-controls { display: flex; align-items: center; height: 100%; margin-left: 4px; box-shadow: inset 1px 0 0 var(--rule); }
.window-controls button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 100%;
  color: var(--fg-3);
  transition: color var(--dur-1) var(--ease-out), background-color var(--dur-1) var(--ease-out);
}
.window-controls button:hover { color: var(--fg); background: var(--surface-3); }
.window-controls button:active { background: var(--well); }
.window-controls .window-close:hover { color: #fff; background: var(--rec); }

/* --- sidebar ------------------------------------------------------------- */

.app-body { display: flex; flex: 1; min-height: 0; }

/* --- sidebar chrome -------------------------------------------------------- */

.rail-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 10px 8px;
}
.rail-head .rail-label { flex: 1; margin-bottom: 0; }
.rail-tally { font-family: var(--font-mono); font-size: 10px; font-variant-numeric: tabular-nums; letter-spacing: 0; color: var(--fg-3); }
.rail-tools { display: flex; align-items: center; gap: 1px; }
.rail-tools button { display: flex; padding: 4px; border-radius: 3px; color: var(--fg-3); transition: color var(--dur-1) var(--ease-out), background-color var(--dur-1) var(--ease-out); }
.rail-tools button:hover { color: var(--fg); background: var(--surface-3); }

.rail {
  display: flex;
  flex-direction: column;
  width: 244px;
  flex: none;
  background: var(--surface);
  box-shadow: inset -1px 0 0 var(--rule);
  overflow: hidden;
}



.rail-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
  margin-bottom: 6px;
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--fg-3);
}
.rail-scroll { flex: 1; overflow-y: auto; padding: 2px 8px 10px; }
.rail-section { margin-bottom: 16px; }
.rail-output { margin-bottom: 0; padding-top: 12px; box-shadow: inset 0 1px 0 var(--rule); }

/* The rail's spectrum: a monitor cut into the body, not a borrowed widget.
   The canvas is absolutely positioned inside a fixed-height recess ON PURPOSE.
   A canvas sized by its own width/height attributes would let its backing
   store drive layout, and since the component measures that same parent to
   decide the backing store, the two feed each other — the readout grows the
   recess, the recess grows the backing store, and within a second you have a
   456 x 33,554,208 canvas repainting 30 times a second and a renderer so
   starved that a single click never lands. CSS owns the box; the element owns
   only the pixels. */
.rail-spectrum { margin-bottom: 16px; }
.rail-spectrum-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  font-size: 9.5px;
  font-weight: 500;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--fg-3);
}
.signal-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--fg-3); box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.45); }
.signal-dot.live { background: var(--ok); box-shadow: 0 0 6px color-mix(in srgb, var(--ok) 60%, transparent); }
.rail-spectrum-field {
  position: relative;
  height: 46px;
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: var(--shadow-sunken);
}
.rail-spectrum-field canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
.rail-spectrum-idle {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  margin: 0;
  font-size: 10.5px;
  color: var(--fg-3);
}
.rail-spectrum-label { margin: 6px 0 0; font-size: 10.5px; line-height: 1.45; color: var(--fg-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Agents as tiles, four to a row: the same shape the dock already uses, so the
   sidebar stops disagreeing with the workspace about how many agents there are. */
.swarm-tiles { display: grid; gap: 4px; margin: 0 0 10px; padding: 0; list-style: none; }
.tile {
  position: relative;
  display: grid;
  gap: 5px;
  justify-items: center;
  width: 100%;
  padding: 7px 0 6px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--rule);
  transition: background-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out);
}
.tile:hover { background: var(--surface-3); }
.tile.selected { background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--accent-line); }
.tile-index { font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; color: var(--fg-2); letter-spacing: -0.01em; }
.tile.selected .tile-index { color: var(--fg); }
.tile .dot { width: 5px; height: 5px; }
.tile-pad { border-radius: var(--radius-sm); background: var(--surface); box-shadow: inset 0 0 0 1px var(--rule); min-height: 42px; }

.swarm-detail { padding: 2px 2px 10px; box-shadow: inset 0 -1px 0 var(--rule); }
.swarm-detail-head { display: flex; align-items: center; gap: 7px; }
.swarm-detail-head b { font-size: 12.5px; font-weight: 500; }
.swarm-detail-state { margin-left: auto; font-size: 10.5px; color: var(--fg-3); }
.swarm-detail-runtime { margin: 2px 0 0; font-size: 11px; color: var(--fg-3); }
.swarm-detail-task {
  margin: 6px 0 0;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-size: 11px;
  line-height: 1.45;
  color: var(--fg-2);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
}

.output-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.output-grid > span { display: grid; gap: 1px; padding: 6px 8px; border-radius: var(--radius-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--rule); }
.output-grid i { font-style: normal; font-size: 9px; font-weight: 500; letter-spacing: 0.09em; text-transform: uppercase; color: var(--fg-3); }
.output-grid b { font-family: var(--font-mono); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; color: var(--fg); }

.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--fg-3); }
.dot.running { background: var(--ok); box-shadow: 0 0 6px color-mix(in srgb, var(--ok) 60%, transparent); }
.dot.idle { background: var(--warn); }
.dot.starting { background: var(--accent); animation: pulse 1.1s var(--ease-in-out) infinite; }
.dot.error { background: var(--danger); }
.dot.exited { background: var(--fg-3); opacity: 0.5; }
@keyframes pulse { 50% { opacity: 0.25; } }

.rail-foot { flex: none; padding: 8px; box-shadow: inset 0 1px 0 var(--rule); background: var(--bar-base); display: flex; align-items: center; gap: 8px; }
.rail-count { font-family: var(--font-mono); font-size: 11px; color: var(--fg-3); font-variant-numeric: tabular-nums; }
.rail-foot-note { font-size: 11px; color: var(--fg-3); letter-spacing: -0.01em; }
.rail-empty { padding: 10px 4px; font-size: 12px; color: var(--fg-3); }

/* --- workspace ----------------------------------------------------------- */

.workspace { display: flex; flex-direction: column; flex: 1; min-width: 0; }

.toolbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  flex: none;
  height: 44px;
  padding: 0 10px;
  background: var(--bar-base);
  box-shadow: inset 0 -1px 0 var(--rule), inset 0 1px 0 var(--silk);
}

.btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  font-size: 12.5px;
  color: var(--fg-2);
  white-space: nowrap;
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out), transform var(--dur-2) var(--ease-out);
}
.btn:hover:not(:disabled) { color: var(--fg); background: var(--surface-3); }
.btn:active:not(:disabled) { transform: scale(0.97); background: var(--well); }
.btn:disabled { opacity: 0.35; }
.btn.quiet { padding: 0; width: 30px; justify-content: center; }
.btn.selected { color: var(--fg); background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--accent-line); }
.btn.accent {
  color: var(--accent-fg);
  font-weight: 600;
  background: var(--accent);
  box-shadow: inset 0 -1px 0 rgb(0 0 0 / 0.28), inset 0 1px 0 rgb(255 255 255 / 0.35), 0 0 calc(6px + var(--indicator) * 14px) color-mix(in srgb, var(--accent) calc(var(--indicator) * 45%), transparent);
  transition: box-shadow var(--dur-2) var(--ease-out), transform var(--dur-2) var(--ease-out);
}
.btn.accent:hover:not(:disabled) { color: var(--accent-fg); background: var(--accent-hi); }
.btn.accent:active:not(:disabled) { transform: scale(0.97); }
.btn.danger:hover:not(:disabled) { color: var(--danger); background: color-mix(in srgb, var(--danger) 16%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger) 50%, transparent); }

.toolbar-sep { width: 1px; height: 20px; background: var(--rule); margin: 0 3px; }

.dock-frame {
  flex: 1;
  min-height: 200px;
  padding: 10px;
  background: var(--bg);
}

.theme-swatch {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  flex: none;
  background: var(--accent);
  box-shadow: inset 0 -1px 0 rgb(0 0 0 / 0.3);
}

/* --- command bar --------------------------------------------------------- */

.command-bar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  height: 56px;
  padding: 0 12px;
  background: var(--bar-base);
  box-shadow: inset 0 1px 0 var(--rule);
}
.command-bar::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 1px;
  background: var(--rule);
}

.command-status { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--fg-3); white-space: nowrap; }
.command-status b { font-family: var(--font-mono); font-weight: 600; color: var(--fg); font-variant-numeric: tabular-nums; }

.command-field {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 8px 0 12px;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  transition: box-shadow var(--dur-2) var(--ease-out);
}
.command-field:focus-within { box-shadow: var(--shadow-sunken), inset 0 0 0 1px var(--accent-line); }
.command-field input { flex: 1; min-width: 0; border: 0; background: none; font-size: 12.5px; }
.command-field input:focus { outline: none; }
.command-field input::placeholder { color: var(--fg-3); }

.toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px 0 8px;
  border-radius: var(--radius-sm);
  font-size: 11.5px;
  color: var(--fg-3);
  white-space: nowrap;
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}
.toggle:hover { background: var(--surface-3); color: var(--fg-2); }
.toggle:active { transform: scale(0.97); }
.toggle.on { color: var(--fg); background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--accent-line); }
.toggle .count { font-family: var(--font-mono); font-variant-numeric: tabular-nums; opacity: 0.75; }

/* --- popover ------------------------------------------------------------- */

.popover-anchor { position: relative; }

/* Panels are bolted on: a real rule all the way round, and a milled recess. */
.menu, .popover {
  position: absolute;
  z-index: 60;
  min-width: 208px;
  padding: 7px;
  border-radius: var(--radius-lg);
  background: var(--float);
  box-shadow: inset 0 0 0 1px var(--rule-strong), var(--shadow-pop);
  transform-origin: var(--transform-origin, top left);
  transition: opacity var(--dur-2) var(--ease-out), transform var(--dur-3) var(--ease-out);
}
@starting-style { .menu, .popover { opacity: 0; transform: translateY(-4px); } }

.menu { top: calc(100% + 6px); left: 0; }

.menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  font-size: 12.5px;
  color: var(--fg-2);
  text-align: left;
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}
.menu-item:hover { background: var(--surface-3); color: var(--fg); }
.menu-item .end { margin-left: auto; color: var(--fg-3); font-size: 11px; }

/* --- body editor --------------------------------------------------------- */

.knob { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 4px 10px; padding: 6px 0; }
.knob > label { font-size: 11.5px; color: var(--fg-2); }
.knob > output { font-family: var(--font-mono); font-size: 10.5px; color: var(--fg-3); font-variant-numeric: tabular-nums; }
.knob input[type='range'] { grid-column: 1 / -1; width: 100%; height: 14px; cursor: pointer; }
.knob-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.knob-color { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: var(--radius-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--rule); }
.knob-color span { flex: 1; font-size: 11px; color: var(--fg-2); }
.knob-color input[type='color'] { width: 28px; height: 20px; flex: none; }

.stepper { display: flex; align-items: center; gap: 6px; }
.stepper b { min-width: 26px; text-align: center; font-family: var(--font-mono); font-size: 13px; font-variant-numeric: tabular-nums; color: var(--fg); }

.layout-list { display: grid; gap: 3px; margin-top: 6px; }
.layout-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 7px 5px 5px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--rule);
  transition: background-color var(--dur-1) var(--ease-out);
}
.layout-chip:hover { background: var(--surface-3); }
.layout-chip .name { flex: 1; min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; color: var(--fg-2); }
.layout-chip .name:hover { color: var(--fg); }
.layout-chip .btn { width: 26px; height: 26px; padding: 0; }

/* A toggle on a camera body is a physical slider in a milled slot. */
.switch {
  position: relative;
  width: 36px;
  height: 20px;
  flex: none;
  border-radius: 3px;
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  transition: background var(--dur-2) var(--ease-out);
}
.switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 2px;
  background: linear-gradient(180deg, #dfe5e8, #98a3a9);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.6);
  transition: transform var(--dur-2) var(--ease-out);
}
.switch.on { background: var(--accent); }
.switch.on::after { transform: translateX(16px); }
.switch:active::after { width: 19px; }

.field { display: flex; gap: 6px; }
.field input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  font-size: 12.5px;
  transition: box-shadow var(--dur-2) var(--ease-out);
}
.field input:focus { outline: none; box-shadow: var(--shadow-sunken), inset 0 0 0 1px var(--accent-line); }

.divider { height: 1px; background: var(--rule); margin: 8px 0; }

/* --- toast --------------------------------------------------------------- */

.toast {
  position: fixed;
  left: 50%;
  bottom: 70px;
  z-index: 80;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(520px, calc(100vw - 40px));
  padding: 9px 9px 9px 14px;
  border-radius: var(--radius-sm);
  background: var(--float);
  box-shadow: inset 0 0 0 1px var(--rule-strong), var(--shadow-pop);
  font-size: 12.5px;
  transform: translateX(-50%);
  transition: opacity var(--dur-2) var(--ease-out), transform var(--dur-3) var(--ease-out);
}
@starting-style { .toast { opacity: 0; transform: translateX(-50%) translateY(10px); } }
.toast svg { color: var(--accent-text); flex: none; }
.toast .btn { flex: none; }
.toast[data-tone='error'] { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger) 55%, transparent), var(--shadow-pop); }
.toast[data-tone='error'] svg { color: var(--danger); }

/* --- dockview theme ------------------------------------------------------ */

.swarm-dock {
  height: 100%;
  border-radius: var(--radius);
  overflow: hidden;
  /* dockview paints --dv-background-color on its own inner element, so the
     wrapper needs an opaque fill of its own or the chassis shows through the
     seams between groups. */
  background: var(--surface);
  --dv-background-color: var(--surface);
  --dv-paneview-header-border-color: transparent;
  --dv-tabs-and-actions-container-background-color: transparent;
  --dv-activegroup-visiblepanel-tab-background-color: var(--surface-3);
  --dv-activegroup-hiddenpanel-tab-background-color: var(--surface-2);
  --dv-inactivegroup-visiblepanel-tab-background-color: var(--surface-2);
  --dv-inactivegroup-hiddenpanel-tab-background-color: var(--surface);
  --dv-activegroup-visiblepanel-tab-color: var(--fg);
  --dv-inactivegroup-visiblepanel-tab-color: var(--fg-3);
  --dv-activegroup-hiddenpanel-tab-color: var(--fg-3);
  --dv-inactivegroup-hiddenpanel-tab-color: var(--fg-3);
  --dv-activegroup-visiblepanel-tab-border-color: transparent;
  --dv-inactivegroup-visiblepanel-tab-border-color: transparent;
  --dv-separator-border: transparent;
  --dv-tab-divider-color: transparent;
  --dv-tabs-and-actions-container-height: 28px;
  --dv-tab-font-size: 12px;
  --dv-tab-minimum-width: 38px;
  --dv-tab-width: 38px;
  --dv-group-view-background-color: var(--bg);
  --dv-drag-over-background-color: var(--accent-soft);
  --dv-drag-over-border-color: var(--accent);
  --dv-active-sash-color: var(--accent);
  --dv-inactive-sash-color: var(--rule-strong);
  --dv-floating-box-shadow: var(--shadow-pop);
  box-shadow: inset 0 0 0 1px var(--rule);
}
.swarm-dock .dv-tab { padding: 0 2px; }
.swarm-dock .dv-tab .dv-react-part { height: 100%; }
.pane-tab-mark {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  color: var(--fg-3);
  transition: color var(--dur-1) var(--ease-out);
}
.pane-tab-index { font-family: var(--font-mono); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
.swarm-dock .dv-active-tab .pane-tab-mark { color: var(--accent-text); }
.swarm-dock .dv-active-tab { background: var(--surface-3) !important; border-radius: var(--radius-sm) var(--radius-sm) 0 0; box-shadow: inset 0 0 0 1px var(--accent-line); }
.swarm-dock .dv-tab:hover .pane-tab-mark { color: var(--fg); }
.swarm-dock .dv-sash { transition: background-color var(--dur-2) var(--ease-out); }
.swarm-dock .dv-groupview { border-radius: 0; }

.empty-workspace {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 6px;
  height: 100%;
  text-align: center;
}
.empty-workspace strong { font-size: 13px; font-weight: 500; color: var(--fg-2); }
.empty-workspace small { font-size: 12px; color: var(--fg-3); }

/* --- pane chrome --------------------------------------------------------- */

.panel { display: flex; flex-direction: column; height: 100%; min-height: 0; }

/* The engraved nameplate every camera panel carries. */
.panel-bar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  height: 34px;
  padding: 0 6px 0 8px;
  background: var(--bar-base);
  box-shadow: inset 0 -1px 0 var(--rule), inset 0 1px 0 var(--silk);
}
.panel-bar::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  box-shadow: inset 0 -1px 0 rgb(0 0 0 / 0.4);
}

.pane-id {
  display: grid;
  place-items: center;
  min-width: 22px;
  height: 20px;
  padding: 0 6px;
  border-radius: 3px;
  background: var(--surface-3);
  color: var(--fg);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  box-shadow: inset 0 0 0 1px var(--rule);
}
.pane-id.glyph { color: var(--accent-text); }

.select {
  appearance: none;
  height: 24px;
  max-width: 150px;
  padding: 0 20px 0 9px;
  border-radius: var(--radius-sm);
  color: var(--fg-2);
  background-color: var(--well);
  background-image: linear-gradient(45deg, transparent 50%, var(--fg-3) 50%), linear-gradient(135deg, var(--fg-3) 50%, transparent 50%);
  background-position: right 10px center, right 6px center;
  background-size: 4px 4px;
  background-repeat: no-repeat;
  box-shadow: var(--shadow-sunken);
  font-size: 12px;
  cursor: pointer;
  transition: color var(--dur-1) var(--ease-out);
}
.select:hover { color: var(--fg); }
.select:focus { outline: none; box-shadow: var(--shadow-sunken), inset 0 0 0 1px var(--accent-line); }
.select option { background: #16191c; color: var(--fg); }

.badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 8px;
  border-radius: 3px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--rule);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--fg-2);
  font-variant-numeric: tabular-nums;
}

.panel-actions { display: flex; gap: 2px; margin-left: auto; }
.panel-actions .btn { width: 26px; height: 26px; padding: 0; border-radius: var(--radius-sm); }

.panel-body { flex: 1; min-height: 0; }
.panel-foot {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
  height: 22px;
  padding: 0 10px;
  background: var(--bar-base);
  box-shadow: inset 0 1px 0 var(--rule);
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--fg-3);
  white-space: nowrap;
}
.panel-foot .path { display: flex; align-items: center; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.panel-foot .path svg { flex: none; }

.terminal-body { height: 100%; padding: 8px 4px 4px 10px; overflow: hidden; background: var(--well); box-shadow: inset 0 0 0 1px var(--rule); }
.terminal-body .xterm { height: 100%; }
.terminal-body .xterm-viewport { background: transparent !important; }

.custom-command {
  flex: none;
  margin: 8px 8px 0;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  font-family: var(--font-mono);
  font-size: 11.5px;
}
.custom-command:focus { outline: none; box-shadow: var(--shadow-sunken), inset 0 0 0 1px var(--accent-line); }

/* --- widgets ------------------------------------------------------------- */

.widget { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 0 12px 12px; gap: 12px; overflow: auto; }

.widget-head { display: flex; align-items: center; gap: 8px; flex: none; height: 34px; margin: 0 -12px 0; padding: 0 6px 0 8px; background: var(--bar-base); box-shadow: inset 0 -1px 0 var(--rule); position: relative; }
.widget-head .spacer + .btn { margin-left: auto; }
.widget-head .label { font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--fg-2); }

.meter {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  padding: 9px 11px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--rule);
}
.meter-copy { flex: 1; min-width: 0; }
.meter-copy strong { display: block; font-size: 12.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meter-copy small { display: block; font-size: 11px; color: var(--fg-3); margin-top: 1px; }
.signal { font-family: var(--font-mono); font-size: 10px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--fg-3); }
.signal.live { color: var(--accent-text); }

.spectrum {
  position: relative;
  flex: 1;
  min-height: 96px;
  max-height: 210px;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: inset 0 0 0 1px var(--rule);
  overflow: hidden;
}
.spectrum canvas { display: block; width: 100%; height: 100%; }
.spectrum-axis {
  position: absolute;
  inset: auto 0 5px;
  display: flex;
  justify-content: space-between;
  padding: 0 10px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--fg-3);
  pointer-events: none;
}

.segmented { display: flex; gap: 4px; flex: none; }
.segmented .btn { flex: 1; justify-content: center; }
.segmented .stop { flex: 0; width: 32px; }

.widget audio { width: 100%; height: 28px; flex: none; opacity: 0.85; }

.hint { display: flex; align-items: center; gap: 6px; flex: none; font-size: 11px; color: var(--fg-3); }

.alert { margin: 0; padding: 8px 10px; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--danger) 14%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger) 50%, transparent); font-size: 11.5px; line-height: 1.5; color: var(--fg); }

/* --- media deck ---------------------------------------------------------- */

.media-stage {
  position: relative;
  flex: 1;
  min-height: 110px;
  display: grid;
  place-items: center;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: inset 0 0 0 1px var(--rule);
  overflow: hidden;
}
.media-stage img { width: 100%; height: 100%; object-fit: contain; }

.media-empty { display: grid; place-items: center; gap: 8px; padding: 20px; text-align: center; color: var(--fg-3); }
.media-empty strong { font-size: 12.5px; font-weight: 500; color: var(--fg-2); }
.media-empty span { font-size: 11.5px; }

.drop-target {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  gap: 6px;
  justify-items: center;
  background: color-mix(in srgb, var(--accent) 16%, var(--bg));
  color: var(--accent-text);
}
.gif-panel { transition: outline-color var(--dur-2) var(--ease-out); outline: 2px solid transparent; outline-offset: -2px; }
.gif-panel.dragging { outline-color: var(--accent); }

.media-row { display: flex; align-items: center; gap: 8px; flex: none; }
.media-row .label { flex: 1; min-width: 0; font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.media-row form { display: flex; gap: 5px; width: 100%; }
.media-row input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  font-size: 12.5px;
}
.media-row input:focus { outline: none; box-shadow: var(--shadow-sunken), inset 0 0 0 1px var(--accent-line); }
.media-count { font-family: var(--font-mono); font-size: 11px; color: var(--fg-3); font-variant-numeric: tabular-nums; }

/* --- glass reveal -------------------------------------------------------- */

/* The pointer drives the lens, so the surface takes the events itself rather
   than passing them through to whatever sits behind it. */
.glass-reveal { position: relative; display: block; overflow: hidden; touch-action: none; }
.glass-reveal-canvas { display: block; width: 100%; height: 100%; }
.glass-reveal-content { position: relative; z-index: 1; height: 100%; }

/* --- settings ------------------------------------------------------------ */

/* One surface, four sections, a wide live preview. The cockpit used to scatter
   these decisions across a rail button, a toolbar swatch and a long popover. */
.settings-scrim {
  position: absolute;
  inset: 0;
  z-index: 70;
  display: grid;
  place-items: center;
  padding: 32px;
  background: var(--scrim);
}
.settings {
  display: grid;
  grid-template-columns: 168px minmax(0, 1fr);
  width: min(900px, 100%);
  height: min(620px, 100%);
  overflow: hidden;
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--rule-strong), var(--shadow-pop);
}

.settings-nav {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 14px 8px;
  background: var(--bar-base);
  box-shadow: inset -1px 0 0 var(--rule);
}
.settings-brand { margin: 0 0 10px; padding: 0 8px; font-size: 12px; font-weight: 500; letter-spacing: -0.01em; color: var(--fg); }
.settings-tab {
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  font-size: 12.5px;
  color: var(--fg-2);
  text-align: left;
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out);
}
.settings-tab:hover { background: var(--surface-3); color: var(--fg); }
.settings-tab.on { background: var(--surface-3); color: var(--fg); box-shadow: inset 2px 0 0 var(--accent); }
.settings-nav-note { margin: 0; padding: 0 8px; font-size: 10px; color: var(--fg-3); }

.settings-panel { display: flex; flex-direction: column; min-width: 0; }
.settings-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 14px 10px 18px; box-shadow: inset 0 -1px 0 var(--rule); }
.settings-head h2 { margin: 0; font-size: 14px; font-weight: 500; letter-spacing: -0.01em; }
.settings-scroll { flex: 1; overflow-y: auto; padding: 16px 18px 18px; }
.settings-foot { display: flex; align-items: center; gap: 6px; margin: 0; padding: 9px 18px; font-size: 11px; color: var(--fg-3); box-shadow: inset 0 1px 0 var(--rule); }

.settings-split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }
.settings-preview { min-width: 0; }
.arrangement { display: flex; flex-wrap: wrap; gap: 6px; }
.settings-page { display: grid; gap: 10px; max-width: 460px; }
.settings-label { margin: 12px 0 6px; font-size: 9.5px; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; color: var(--fg-3); }
.settings-label:first-child { margin-top: 0; }
.settings-hint { margin: 0; font-size: 11.5px; line-height: 1.55; color: var(--fg-3); }
.settings-hint b { color: var(--fg-2); font-weight: 500; }
.settings-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 14px; }
.settings-row .settings-label { margin: 0; }
.settings-controls > .knob-pair { margin-top: 14px; }

/* A choice between six bodies is a row of pills; a choice between two states is
   a switch. Making both look like a stack of equal buttons is why a settings
   panel reads as a list of things rather than as a set of decisions. */
.segmented-wrap { display: grid; }
.segmented { display: flex; flex-wrap: wrap; gap: 4px; }
.segment {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--rule);
  font-size: 11.5px;
  color: var(--fg-2);
  transition: background-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out);
}
.segment:hover { background: var(--surface-3); color: var(--fg); }
.segment.on { background: var(--surface-3); color: var(--fg); box-shadow: inset 0 0 0 1px var(--accent-line); }
.segment-swatch { width: 11px; height: 11px; border-radius: 2px; background: var(--accent); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.22); }
.segment-swatch[data-theme='chrome'] { background: #d7dee2; }
.segment-swatch[data-theme='rec'] { background: #d9695f; }
.segment-swatch[data-theme='tungsten'] { background: #d9a748; }
.segment-swatch[data-theme='cyanotype'] { background: #74aad6; }
.segment-swatch[data-theme='mono'] { background: #b6bec3; }

/* The preview is the point: you pick a body, you see a body. */
.preview-shell {
  display: grid;
  grid-template-rows: 26px 1fr;
  gap: 5px;
  padding: 7px;
  border-radius: var(--radius);
  background: var(--bg);
  box-shadow: inset 0 0 0 1px var(--rule-strong);
}
.preview-bar { display: flex; align-items: center; gap: 7px; padding: 0 7px; border-radius: 3px; background: var(--bar-base); box-shadow: inset 0 0 0 1px var(--rule); }
.preview-lamp { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.preview-title { font-size: 9px; color: var(--fg-2); }
.preview-dots { display: flex; gap: 3px; margin-left: auto; }
.preview-dots i { width: 4px; height: 4px; border-radius: 50%; background: var(--fg-3); }
.preview-body { display: grid; grid-template-columns: 22px 1fr; grid-template-rows: 1fr 1fr; gap: 5px; }
.preview-rail { grid-row: 1 / -1; border-radius: 3px; background: var(--surface); box-shadow: inset 1px 0 0 var(--rule); }
.preview-pane { border-radius: 3px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--rule); }
.preview-pane.a { grid-column: 2; grid-row: 1; }
.preview-pane.b { grid-column: 2; grid-row: 2; background: var(--well); }
.preview-pane.c { position: absolute; }

/* --- provider connection ------------------------------------------------- */

.connect { display: grid; gap: 8px; margin-top: 12px; }
.connect.compact { margin-top: 0; }
.connect-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.connect-head-label { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--fg-3); }
.spin { animation: spin 1.1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.connect-empty { margin: 0; padding: 10px; border-radius: var(--radius-sm); background: var(--surface-2); font-size: 11.5px; line-height: 1.55; color: var(--fg-3); }
.connect-empty.tight { display: inline; padding: 0; background: none; }
.connect-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.connect-list li { position: relative; }
.connect-row { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 8px 10px; border-radius: var(--radius-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--rule); text-align: left; transition: background-color var(--dur-1) var(--ease-out), box-shadow var(--dur-1) var(--ease-out); }
.connect-row:hover { background: var(--surface-3); }
.connect-row.on { box-shadow: inset 0 0 0 1px var(--accent-line); }
.connect-lamp { width: 7px; height: 7px; margin-top: 4px; border-radius: 50%; flex: none; background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--rule); }
.connect-lamp.on { background: var(--ok); box-shadow: 0 0 6px color-mix(in srgb, var(--ok) 55%, transparent); }
.connect-copy { display: grid; gap: 2px; min-width: 0; }
.connect-name { display: flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 500; color: var(--fg); }
.connect-kind { padding: 1px 6px; border-radius: 2px; background: var(--surface-3); font-size: 9px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--fg-3); }
.connect-tick { color: var(--ok); }
.connect-detail { font-size: 11px; color: var(--fg-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.connect-fingerprint { font-family: var(--font-mono); font-size: 10px; color: var(--fg-3); }
.connect-fingerprint code { color: var(--fg-2); }
.connect-drop { position: absolute; top: 7px; right: 6px; }
.connect-agents { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 2px 0 0; font-size: 11px; }
.connect-agents-label { font-size: 9.5px; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase; color: var(--fg-3); margin-right: 3px; }
.connect-chip { padding: 2px 7px; border-radius: 2px; background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--rule); font-size: 10.5px; color: var(--fg-2); }
.connect-add { justify-self: start; margin-top: 2px; }

.connect-form { display: grid; gap: 7px; padding: 12px; border-radius: var(--radius-sm); background: var(--surface-2); box-shadow: inset 0 0 0 1px var(--rule); }
.connect-form-title { display: flex; align-items: center; gap: 6px; margin: 0 0 2px; font-size: 11.5px; font-weight: 500; color: var(--fg); }
.connect-field { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: center; gap: 10px; }
.connect-field > span { font-size: 11px; color: var(--fg-2); }
.connect-field em { font-style: normal; color: var(--fg-3); }
.connect-field input, .connect-field select {
  height: 28px;
  min-width: 0;
  padding: 0 9px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--well);
  box-shadow: var(--shadow-sunken);
  color: var(--fg);
  font-size: 12px;
}
.connect-field input:focus-visible, .connect-field select:focus-visible { outline: 2px solid var(--accent); outline-offset: -1px; }
.connect-problem { margin: 0; font-size: 11px; color: var(--danger); }
.connect-note { display: flex; align-items: flex-start; gap: 6px; margin: 0; font-size: 10.5px; line-height: 1.5; color: var(--fg-3); }
.connect-note svg { margin-top: 2px; flex: none; }
.connect-form-actions { display: flex; justify-content: flex-end; gap: 6px; }

/* --- agent brief --------------------------------------------------------- */

.agent-brief {
  width: 100%;
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 0;
  background: var(--bar-base);
  box-shadow: inset 0 -1px 0 var(--rule);
  color: var(--fg-2);
  font-size: 11.5px;
}
.agent-brief::placeholder { color: var(--fg-3); }
.agent-brief:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

/* --- splash steps -------------------------------------------------------- */

.splash-steps { display: flex; align-items: center; justify-content: center; gap: 14px; margin: 4px 0 0; padding: 0; list-style: none; }
.splash-steps li { display: inline-flex; align-items: center; gap: 6px; font-size: 10px; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--fg-3); }
.splash-step-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--surface-3); box-shadow: inset 0 0 0 1px var(--rule); }
.splash-steps li.done .splash-step-dot { background: var(--fg-3); }
.splash-steps li.current { color: var(--fg); }
.splash-steps li.current .splash-step-dot { background: var(--accent); }
.splash-pane { display: grid; gap: 7px; text-align: center; }
.splash-lens { position: relative; width: 132px; height: 96px; margin: 0 auto 4px; overflow: hidden; border-radius: var(--radius); box-shadow: inset 0 0 0 1px var(--rule-strong); }
.splash-pane .splash-sub { max-width: 44ch; margin: 0 auto; }

/* --- responsive ---------------------------------------------------------- */

@media (max-width: 1080px) { .rail { width: 208px; } .command-status .hide-sm { display: none; } .camera-plate .plate-grid { display: none; } }
@media (max-width: 880px) { .rail { display: none; } .brand-name { display: none; } .theme-grid { grid-template-columns: 1fr; } }
@media (max-width: 560px) {
  :root { --gutter: 6px; }
  .setup { padding: 10px; }
  .setup-panel, .setup-foot { padding-left: 14px; padding-right: 14px; }
  .setup-custom { grid-template-columns: 1fr 1fr; }
  .setup-custom > .swarm { display: none; }
}

/* --- motion opt-out ------------------------------------------------------ */

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
  .plate-lamp, .brand-mark { animation: none; }
  .btn:active:not(:disabled), .btn.accent:active:not(:disabled) { transform: scale(0.98); }
}

@media (hover: none) {
  .btn:hover:not(:disabled), .session-row:hover, .telemetry-row:hover { background: none; }
  .window-controls button:hover { background: none; }
}

```

### `src/renderer/lib/theme.ts`

```ts
import type { CustomTheme } from './storage'

/**
 * Themes live entirely in CSS custom properties, so anything that paints to a
 * canvas or to a terminal — which cannot read a cascade — needs a nudge when the
 * cascade changes. This is that nudge.
 */
const listeners = new Set<() => void>()

export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function emitThemeChange(): void {
  for (const listener of listeners) listener()
}

/** Custom-theme knobs, in the order they are written to <html>. */
const KNOWN = [
  '--accent', '--accent-2', '--accent-fg',
  '--edge', '--ink', '--indicator', '--radius-shell'
] as const

/**
 * Writes the custom body onto <html> as inline properties, which outrank the
 * `[data-theme]` blocks without needing !important. Passing null clears them so
 * the active preset takes back over. Every knob lands as a plain scalar token
 * that styles.css composes, so the contrast suite can resolve it by reading the
 * same values the browser does.
 */
export function applyCustomTheme(theme: CustomTheme | null): void {
  const root = document.documentElement
  for (const property of KNOWN) root.style.removeProperty(property)
  if (!theme) return
  root.style.setProperty('--accent', theme.accent)
  root.style.setProperty('--accent-2', theme.accent2)
  // Luminance decides whether the label on an accent needs to be light or dark.
  root.style.setProperty('--accent-fg', readableInk(theme.accent))
  root.style.setProperty('--edge', clamp(theme.edge, 0.02, 0.3).toFixed(3))
  root.style.setProperty('--ink', clamp(theme.ink, 0.6, 1.15).toFixed(3))
  root.style.setProperty('--indicator', clamp(theme.indicator, 0, 1).toFixed(3))
  root.style.setProperty('--radius-shell', `${Math.round(clamp(theme.radius, 0, 16))}px`)
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, Number.isFinite(value) ? value : low))
}

function channels(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  return [0, 2, 4].map(offset => parseInt(clean.slice(offset, offset + 2), 16) / 255) as [number, number, number]
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Picks black or near-white label ink for an arbitrary user accent. */
export function readableInk(hex: string): string {
  return luminance(hex) > 0.42 ? '#0a0d0f' : '#f2f5f6'
}

/** Reads a resolved custom property off <html>, for renderers outside the cascade. */
export function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

```

### `src/renderer/lib/storage.ts`

```ts
export function readSetting<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(`swarm.v1.${key}`); return raw ? JSON.parse(raw) as T : fallback } catch { return fallback }
}
export function saveSetting(key: string, value: unknown): void {
  localStorage.setItem(`swarm.v1.${key}`, JSON.stringify(value))
}

/** Accent values live in styles.css under [data-theme]; swatches read them from there. */
export const themes = [
  { id: 'chrome', name: 'Black Chrome' },
  { id: 'rec', name: 'Record Red' },
  { id: 'tungsten', name: 'Tungsten' },
  { id: 'cyanotype', name: 'Cyanotype' },
  { id: 'mono', name: 'Studio Mono' }
] as const
export type ThemeId = typeof themes[number]['id'] | 'custom'

/**
 * Every knob the custom body exposes. These are camera-body controls, not glass
 * controls: there is no blur or saturation any more, because the panels are
 * opaque. Sliders are 0–1 unless noted.
 */
export interface CustomTheme {
  accent: string
  accent2: string
  /** Edge contrast, 0.02–0.3. How visible every rule on the chassis is. */
  edge: number
  /** Ink contrast, 0.6–1.15. How hard the silkscreen reads against the panels. */
  ink: number
  /** Indicator bleed, 0–1. How far the record lamp and lit controls throw light. */
  indicator: number
  /** Shell corner radius, in pixels. */
  radius: number
  /** Terminal well lightness, 0 = black, 1 = pale. */
  well: number
}

export const customThemeDefaults: CustomTheme = {
  accent: '#d7dee2',
  accent2: '#93a4ad',
  edge: 0.09,
  ink: 1,
  indicator: 0.5,
  radius: 9,
  well: 0.06
}

const HEX = /^#[0-9a-f]{6}$/i
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback

/** Coerces anything read from localStorage into a usable theme, field by field. */
export function readCustomTheme(): CustomTheme {
  const saved = readSetting<Partial<CustomTheme>>('customTheme', {})
  return {
    accent: typeof saved.accent === 'string' && HEX.test(saved.accent) ? saved.accent : customThemeDefaults.accent,
    accent2: typeof saved.accent2 === 'string' && HEX.test(saved.accent2) ? saved.accent2 : customThemeDefaults.accent2,
    edge: number(saved.edge, customThemeDefaults.edge, 0.02, 0.3),    ink: number(saved.ink, customThemeDefaults.ink, 0.6, 1.15),
    indicator: number(saved.indicator, customThemeDefaults.indicator, 0, 1),
    radius: number(saved.radius, customThemeDefaults.radius, 0, 16),
    well: number(saved.well, customThemeDefaults.well, 0, 0.35)
  }
}

```
