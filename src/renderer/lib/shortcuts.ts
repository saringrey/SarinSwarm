/** True for chords owned by the workspace's window-level handler — the table
 * inside App.tsx's keydown effect. A focused NativeAppPane forwards keys to the
 * mirrored app, so it must ask this first and let these bubble instead, or the
 * cockpit's own shortcuts go dead while a mirror has focus. Mirror any change
 * of App.tsx's cases here as well. */
export function workspaceChord(event: {key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean}): boolean {
  if (!(event.metaKey || event.ctrlKey)) return false
  // Shift rewrites the key: ⌘⇧F arrives as 'F', and Caps Lock can swap those
  // spellings, so both are listed and gated on the shift state App.tsx checks.
  if (event.key === 'f' || event.key === 'F') return event.shiftKey
  if (event.key.toLowerCase() === 'p' && event.shiftKey) return true
  if (event.key === 'k') return true
  if ([',','b','/','?'].includes(event.key)) return true
  return !event.shiftKey && (event.key === ']' || event.key === '\\')
}
