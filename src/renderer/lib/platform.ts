/** The desktop platform the cockpit runs on; the browser preview reports none. */
export const platform = (): string | undefined => typeof window === 'undefined' ? undefined : window.swarm?.platform

/** Windows has no native app mirroring, launchpad apps or Spotify bridge yet. */
export const isWindows = (): boolean => platform() === 'win32'

/** How the UI names the machine: "this Mac" only where that is true. */
export const thisMachine = (): string => platform() === 'darwin' || !window.swarm ? 'this Mac' : 'this computer'

const WINDOWS_KEYS: Record<string, string> = { '⌘': 'Ctrl', '⇧': 'Shift', '⌥': 'Alt' }
/** Shortcut tables are written with Mac glyphs; other platforms read words. */
export function keyLabel(key: string, os = platform()): string {
  return os && os !== 'darwin' ? WINDOWS_KEYS[key] ?? key : key
}
