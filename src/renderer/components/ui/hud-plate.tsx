/** A viewfinder plate over the launch window: faint grid, scanlines, corner
 *  brackets, and a soft aurora wash. Static CSS only — no animation loop, no
 *  hit testing, and it unmounts with the splash. */
export default function HudPlate() {
  return (
    <div data-hud-plate aria-hidden="true">
      <i data-hud-corner="tl" /><i data-hud-corner="tr" />
      <i data-hud-corner="bl" /><i data-hud-corner="br" />
    </div>
  )
}
