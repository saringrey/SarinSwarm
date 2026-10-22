import { describe, expect, it } from 'vitest'
import { workspaceChord } from '../src/renderer/lib/shortcuts'

const press = (key: string,modifiers: Partial<{metaKey: boolean; ctrlKey: boolean; shiftKey: boolean}> = {}) => workspaceChord({key,metaKey:false,ctrlKey:false,shiftKey:false,...modifiers})

describe('workspaceChord', () => {
  it('claims every chord of the cockpit table so shortcuts keep working while a mirror pane has focus', () => {
    for (const key of [',','k','b','/','?',']','\\']) expect(press(key,{metaKey:true})).toBe(true)
    expect(press('?',{metaKey:true,shiftKey:true})).toBe(true)
    expect(press('k',{metaKey:true,shiftKey:true})).toBe(true)
    expect(press('F',{metaKey:true,shiftKey:true})).toBe(true)
    // Caps Lock swaps the key code: shift plus 'f' means the same focus-mode chord.
    expect(press('f',{metaKey:true,shiftKey:true})).toBe(true)
    expect(press('k',{ctrlKey:true})).toBe(true)
  })
  it('leaves app chords and plain keys for the mirrored app', () => {
    for (const key of ['a','w','s','c','v','x']) expect(press(key,{metaKey:true})).toBe(false)
    // Find belongs to the app; only shift turns these letters into cockpit chords.
    expect(press('f',{metaKey:true})).toBe(false)
    expect(press('F',{metaKey:true})).toBe(false)
    expect(press('K',{metaKey:true})).toBe(false)
    expect(press('}',{metaKey:true,shiftKey:true})).toBe(false)
    expect(press('|',{metaKey:true,shiftKey:true})).toBe(false)
    for (const key of [',','k','Tab','Enter','a']) expect(press(key)).toBe(false)
  })
})
