import type { PaneAppearance } from '../lib/pane-appearance'
import sunsetValley from '../assets/sunset-valley.svg?no-inline'

export default function PaneWallpaper({ wallpaper, strength = 100 }: { wallpaper: PaneAppearance['wallpaper']; strength?: number }) {
  return <span aria-hidden="true" data-pane-wallpaper={wallpaper} style={{
    opacity: strength / 100,
    backgroundImage: wallpaper === 'sunset' ? `linear-gradient(#0807109e, #080710c9), url("${sunsetValley}")` : undefined
  }} />
}
