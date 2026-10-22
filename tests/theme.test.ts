import { afterEach, expect, test, vi } from 'vitest'
import { readBody, saveBody, themeId, themes } from '../src/renderer/lib/storage'

afterEach(() => vi.unstubAllGlobals())

test('saved theme IDs remain compatible and invalid values fall back safely', () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value)
  })
  for (const theme of themes) {
    saveBody(theme.id)
    expect(readBody()).toBe(theme.id)
    expect(JSON.parse(values.get('swarm.v1.body')!)).toBe(theme.id)
  }
  values.set('swarm.v1.body', '"unknown"')
  expect(readBody()).toBe('chrome')
  values.set('swarm.v1.body', '{broken')
  expect(readBody()).toBe('chrome')
  expect(themeId('unknown')).toBe('chrome')
})
