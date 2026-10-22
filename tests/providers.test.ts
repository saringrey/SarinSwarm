import { describe, expect, test } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CATALOG, LOCAL, fingerprint, holdsAccess, readCredential, scanAgents, which } from '../src/main/provider-scan'
import { runtimesFor } from '../src/renderer/lib/providers'
import type { AgentCli } from '../src/shared/bridge'

/**
 * Discovery is the part of this app that guesses, so it is the part that needs
 * pinning down. Two rules are load-bearing and both are checked here: a
 * credential file only counts when it actually holds access, and a fingerprint
 * can never be the secret.
 */

describe('credential files', () => {
  test('an OAuth file with tokens counts as access', () => {
    expect(holdsAccess({ claudeAiOauth: { accessToken: 'sk-ant-oat01-' + 'x'.repeat(40), refreshToken: 'y'.repeat(40) } })).toBe(true)
  })

  test('an OpenCode auth.json in any of its shapes counts', () => {
    expect(holdsAccess({ anthropic: { type: 'oauth', refresh: 'r'.repeat(48), access: 'a'.repeat(48) } })).toBe(true)
    expect(holdsAccess({ openai: { type: 'api', key: 'sk-' + 'z'.repeat(40) } })).toBe(true)
  })

  test('account metadata that merely looks long is not access', () => {
    expect(holdsAccess({ anthropic: { type: 'oauth', lastUsed: '2026-10-04T21:00:00.000Z', plan: 'max-20x-monthly' } })).toBe(false)
  })

  test('a signed-out CLI is not reported as access', () => {
    expect(holdsAccess({ anthropic: { type: 'oauth', refresh: '', access: '' } })).toBe(false)
    expect(holdsAccess({})).toBe(false)
    expect(holdsAccess(null)).toBe(false)
    expect(holdsAccess({ model: 'claude-opus-4', lastUsed: '2026-01-01' })).toBe(false)
  })

  test('a short or missing value never counts, however secret-looking the key', () => {
    expect(holdsAccess({ apiKey: 'sk-short' })).toBe(false)
    expect(holdsAccess({ token: '                    ' })).toBe(false)
  })

  test('the walk is depth-bounded, so a pathological file cannot stall a scan', () => {
    let deep: Record<string, unknown> = { apiKey: 'k'.repeat(40) }
    for (let level = 0; level < 40; level++) deep = { nested: deep }
    expect(holdsAccess(deep)).toBe(false)
  })

  test('readCredential refuses missing, oversized and unparseable files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-provider-'))
    try {
      const good = join(dir, 'good.json')
      const huge = join(dir, 'huge.json')
      const broken = join(dir, 'broken.json')
      writeFileSync(good, JSON.stringify({ tokens: { access_token: 'q'.repeat(48) } }))
      writeFileSync(huge, JSON.stringify({ key: 'q'.repeat(48), pad: 'x'.repeat(300 * 1024) }))
      writeFileSync(broken, 'not json at all')
      expect(readCredential(good)).toBe(true)
      expect(readCredential(huge)).toBe(false)
      expect(readCredential(broken)).toBe(false)
      expect(readCredential(join(dir, 'absent.json'))).toBe(false)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('fingerprints', () => {
  test('a fingerprint never contains the secret, only its tail and length', () => {
    const key = 'sk-proj-0123456789abcdefghijklmnop'
    const print = fingerprint(key)
    expect(print).toContain(key.slice(-4))
    expect(print).toContain(String(key.length))
    expect(print).not.toContain(key.slice(0, 12))
    expect(print.startsWith('•')).toBe(true)
  })

  test('a key too short to have a meaningful tail is fully masked', () => {
    expect(fingerprint('abc')).toBe('••••')
  })
})

describe('the catalog', () => {
  test('every entry names at least one agent CLI and a unique id', () => {
    const ids = new Set<string>()
    for (const entry of CATALOG) {
      expect(ids.has(entry.id), `duplicate provider id: ${entry.id}`).toBe(false)
      ids.add(entry.id)
      expect(entry.agents.length, `${entry.id} drives no agent`).toBeGreaterThan(0)
      expect(entry.name.length).toBeGreaterThan(0)
    }
  })

  test('every local target is loopback http, never a name that resolves', () => {
    for (const entry of LOCAL) {
      const url = new URL(entry.url)
      expect(url.protocol).toBe('http:')
      expect(url.hostname).toBe('127.0.0.1')
    }
  })
})

describe('finding agent CLIs on PATH', () => {
  test('a command on PATH is found and reported with its real path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-path-'))
    try {
      const binary = join(dir, 'opencode')
      writeFileSync(binary, '#!/bin/sh\n', { mode: 0o755 })
      const found = which('opencode', { PATH: dir }, 'linux')
      expect(found).toBe(binary)
      expect(which('opencode', { PATH: '/nowhere' }, 'linux')).toBeUndefined()
      // A directory on PATH is not an executable, however executable it looks.
      mkdirSync(join(dir, 'aider'))
      expect(which('aider', { PATH: dir }, 'linux')).toBeUndefined()
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  test('Windows names get the extensions CLIs are actually installed under', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-path-win-'))
    try {
      writeFileSync(join(dir, 'claude.cmd'), '@echo off\n')
      expect(which('claude', { PATH: dir }, 'win32')).toBe(join(dir, 'claude.cmd'))
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  test('an empty PATH finds nothing instead of throwing', () => {
    expect(scanAgents({}, 'linux')).toEqual([])
  })
})

describe('turning discovered CLIs into runtimes', () => {
  const cli = (command: string): AgentCli => ({ command, label: command, path: `/usr/bin/${command}` })

  test('installed CLIs define the rotation when any are available', () => {
    const order = runtimesFor([cli('opencode'), cli('claude')], ['claude', 'opencode', 'codex'])
    expect(order).toEqual(['opencode', 'claude'])
  })

  test('additional installed agent CLIs are offered without missing fallbacks', () => {
    const order = runtimesFor([cli('cursor-agent'), cli('qwen'), cli('crush'), cli('goose')], ['claude'])
    expect(order).toEqual(['cursor-agent', 'qwen', 'crush', 'goose'])
  })

  test('nothing installed uses local shells instead of missing CLIs', () => {
    expect(runtimesFor([], ['claude', 'zsh'])).toEqual(['zsh'])
  })
})
