/** A key press in a mirrored pane, reduced to the fields the mapping needs (a DOM KeyboardEvent fits). */
export interface KeyPress { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; isComposing?: boolean }

/** What the mirrored app should receive: typed text, a named key with its modifiers, or nothing. */
export type MirroredKey =
  | { kind: 'text'; text: string; code: string }
  | { kind: 'key'; key: string; code: string; modifiers: string[] }
  | null

/** Carries a pending accent (⌥E, ⌥U, …) from one key press to the next. */
export interface KeyState { accent?: string }

// Keys that only change what the next key means. Sending them on their own would press nothing useful.
const silent = new Set(['Meta','Control','Alt','Shift','CapsLock','Fn','FnLock','NumLock','ScrollLock','Hyper','Super','Symbol','SymbolLock','AltGraph','Process','Unidentified'])

// macOS dead keys on the U.S. layouts: the combining mark each one adds to the next letter, and
// the spacing form typed when the next key cannot take the accent.
const accents: Record<string,{ mark: string; alone: string }> = {
  KeyE: { mark: '́', alone: '´' }, KeyU: { mark: '̈', alone: '¨' }, KeyI: { mark: '̂', alone: 'ˆ' },
  KeyN: { mark: '̃', alone: '˜' }, Backquote: { mark: '̀', alone: '`' }
}

function single(text: string): boolean { return [...text].length === 1 }

/**
 * Maps a key press to what a native app would have received. Printable keys become text, so the
 * user's keyboard layout, Shift and Option all apply exactly as they typed. Everything else is a
 * named key, sent with its physical position (`code`) so shortcuts such as ⌘⇧] work on any layout.
 */
export function mirroredKey(event: KeyPress, state: KeyState = {}): MirroredKey {
  if (event.isComposing || silent.has(event.key)) return null
  if (event.key === 'Dead') {
    state.accent = event.altKey && !event.metaKey && !event.ctrlKey ? event.code : undefined
    return null
  }
  const accent = state.accent ? accents[state.accent] : undefined
  state.accent = undefined
  if (single(event.key) && !event.metaKey && !event.ctrlKey) {
    // Only a plain letter or a space is waiting for the accent; anything else arrives already final.
    if (!accent || !/^[a-zA-Z ]$/.test(event.key)) return { kind: 'text', text: event.key, code: event.code }
    const composed = (event.key + accent.mark).normalize('NFC')
    return { kind: 'text', text: single(composed) ? composed : accent.alone + (event.key === ' ' ? '' : event.key), code: single(composed) ? '' : event.code }
  }
  const modifiers = [event.metaKey ? 'meta' : '', event.ctrlKey ? 'ctrl' : '', event.altKey ? 'alt' : '', event.shiftKey ? 'shift' : ''].filter(Boolean)
  return { kind: 'key', key: event.key, code: event.code, modifiers }
}

/** Turns a failure from the main process into the sentence a person should read. */
export function failureText(failure: unknown): string {
  return String(failure instanceof Error ? failure.message : failure)
    .replace(/^Error: /, '')
    .replace(/^Error invoking remote method '[^']+': /, '')
    .replace(/^Error: /, '')
}
