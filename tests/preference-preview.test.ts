import { describe, expect, it } from 'vitest'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } } })
Object.defineProperty(globalThis, 'window', { configurable: true, value: { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) } })
const { getPreferences, previewPreferences, setPreferences } = await import('../src/renderer/lib/preferences')

describe('appearance hover preview', () => {
  it('shows a palette without saving it, and restores on leave', () => {
    const saved = getPreferences().accentColor
    previewPreferences({ accentColor: '#74aad6' })
    expect(getPreferences().accentColor).toBe('#74aad6')
    expect(store.get('swarm.v1.preferences') ?? '').not.toContain('#74aad6')
    previewPreferences(null)
    expect(getPreferences().accentColor).toBe(saved)
  })
  it('a real choice replaces any preview and is saved', () => {
    previewPreferences({ accentColor: '#74aad6' })
    setPreferences({ accentColor: '#d9695f' })
    expect(getPreferences().accentColor).toBe('#d9695f')
    expect(store.get('swarm.v1.preferences')).toContain('#d9695f')
  })
})
