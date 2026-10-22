import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const state = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString()
  }
}))

import { addProvider, providerEnv } from '../src/main/providers'

describe('provider keys passed to new sessions', () => {
  beforeEach(() => { state.userData = mkdtempSync(join(tmpdir(), 'swarm-provider-env-')) })
  afterEach(() => { rmSync(state.userData, { recursive: true, force: true }) })

  test('a disabled saved key and base URL mask inherited environment values', () => {
    const saved = addProvider({ name: 'Private model', apiKey: 'key-1234567890abcdef', baseUrl: 'https://model.example.com/v1', env: 'COHERE_API_KEY' })
    expect(providerEnv([saved.id])).toEqual({ COHERE_API_KEY: 'key-1234567890abcdef', COHERE_BASE_URL: 'https://model.example.com/v1' })
    expect(providerEnv([])).toEqual({ COHERE_API_KEY: '', COHERE_BASE_URL: '' })
    expect(providerEnv()).toEqual(providerEnv([saved.id]))
  })

  test('one disabled record cannot erase an enabled record sharing its variable', () => {
    addProvider({ name: 'Old', apiKey: 'key-old-1234567890', baseUrl: '', env: 'COHERE_API_KEY' })
    const active = addProvider({ name: 'New', apiKey: 'key-new-1234567890', baseUrl: '', env: 'COHERE_API_KEY' })
    expect(providerEnv([active.id]).COHERE_API_KEY).toBe('key-new-1234567890')
  })

  test('malformed selections are rejected', () => {
    expect(() => providerEnv('all')).toThrow('Invalid enabled providers')
    expect(() => providerEnv(Array(101).fill('id'))).toThrow('Invalid enabled providers')
  })
})
