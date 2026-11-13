import { describe, expect, it } from 'vitest'
import { failureText, mirroredKey, type KeyPress, type KeyState } from '../src/shared/native-keys'

const press = (key: string, code: string, held: Partial<KeyPress> = {}): KeyPress => ({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...held })

describe('keys typed into a mirrored app', () => {
  it('sends printable keys as the text the layout produced', () => {
    expect(mirroredKey(press('a', 'KeyA'))).toEqual({ kind: 'text', text: 'a', code: 'KeyA' })
    expect(mirroredKey(press('?', 'Slash', { shiftKey: true }))).toEqual({ kind: 'text', text: '?', code: 'Slash' })
    expect(mirroredKey(press(' ', 'Space'))).toEqual({ kind: 'text', text: ' ', code: 'Space' })
    // Option types symbols on macOS; it is not a shortcut modifier for printable keys.
    expect(mirroredKey(press('å', 'KeyA', { altKey: true }))).toEqual({ kind: 'text', text: 'å', code: 'KeyA' })
  })
  it('sends shortcuts and named keys with their physical position', () => {
    expect(mirroredKey(press('}', 'BracketRight', { metaKey: true, shiftKey: true }))).toEqual({ kind: 'key', key: '}', code: 'BracketRight', modifiers: ['meta', 'shift'] })
    expect(mirroredKey(press('F5', 'F5'))).toEqual({ kind: 'key', key: 'F5', code: 'F5', modifiers: [] })
    expect(mirroredKey(press('ArrowLeft', 'ArrowLeft', { altKey: true }))).toEqual({ kind: 'key', key: 'ArrowLeft', code: 'ArrowLeft', modifiers: ['alt'] })
    expect(mirroredKey(press('a', 'KeyA', { ctrlKey: true }))).toEqual({ kind: 'key', key: 'a', code: 'KeyA', modifiers: ['ctrl'] })
  })
  it('stays quiet for modifiers, composition and keys with no meaning on their own', () => {
    for (const key of ['Meta', 'Shift', 'Alt', 'Control', 'CapsLock', 'Fn', 'Process', 'Unidentified']) expect(mirroredKey(press(key, ''))).toBeNull()
    expect(mirroredKey(press('a', 'KeyA', { isComposing: true }))).toBeNull()
  })
  it('composes Option accents the way macOS does', () => {
    const state: KeyState = {}
    expect(mirroredKey(press('Dead', 'KeyE', { altKey: true }), state)).toBeNull()
    expect(mirroredKey(press('e', 'KeyE'), state)).toEqual({ kind: 'text', text: 'é', code: '' })
    expect(mirroredKey(press('e', 'KeyE'), state)).toEqual({ kind: 'text', text: 'e', code: 'KeyE' })
    mirroredKey(press('Dead', 'KeyU', { altKey: true }), state)
    expect(mirroredKey(press('O', 'KeyO', { shiftKey: true }), state)).toMatchObject({ text: 'Ö' })
    mirroredKey(press('Dead', 'KeyN', { altKey: true }), state)
    expect(mirroredKey(press('x', 'KeyX'), state)).toMatchObject({ text: '˜x' })
    mirroredKey(press('Dead', 'Backquote', { altKey: true }), state)
    expect(mirroredKey(press(' ', 'Space'), state)).toMatchObject({ text: '`' })
    // A shortcut cancels a pending accent instead of carrying it into later typing.
    mirroredKey(press('Dead', 'KeyE', { altKey: true }), state)
    expect(mirroredKey(press('s', 'KeyS', { metaKey: true }), state)).toMatchObject({ kind: 'key', key: 's' })
    expect(mirroredKey(press('e', 'KeyE'), state)).toMatchObject({ text: 'e' })
  })
})

describe('failure text shown in a mirrored pane', () => {
  it('drops the transport wrapping and keeps the sentence', () => {
    expect(failureText(new Error("Error invoking remote method 'native:input': Error: This window has closed. Choose another window."))).toBe('This window has closed. Choose another window.')
    expect(failureText('Error: The window did not start streaming.')).toBe('The window did not start streaming.')
    expect(failureText('plain')).toBe('plain')
  })
})
