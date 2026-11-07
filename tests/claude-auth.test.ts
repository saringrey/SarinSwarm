import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scanProviders } from '../src/main/provider-scan'
import { coordinatorChoices } from '../src/shared/orchestrator-options'

// Exercise CLI discovery when there is no plaintext credential file, as on macOS Keychain.
vi.mock('node:fs', async importOriginal => ({...await importOriginal<typeof import('node:fs')>(), existsSync: () => false}))
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Claude CLI sign-in discovery', () => {
  it.each([true, false, 'true', 'malformed', 'unsupported'])('checks local CLI status without exposing account data (%s)', async loggedIn => {
    const directory = await mkdtemp(join(tmpdir(), 'swarm-claude-auth-'))
    const path = join(directory, 'claude')
    const payload = loggedIn === 'malformed' ? 'not JSON' : JSON.stringify({loggedIn,email:'private@example.test',accessToken:'fixture-secret-never-expose'})
    await writeFile(path, `#!${process.execPath}\nif(process.argv.slice(2).join(' ')!=='auth status')process.exit(2);console.log(${JSON.stringify(payload)});process.exit(${loggedIn === 'unsupported' ? 1 : 0})`, {mode:0o755})
    vi.stubEnv('PATH', directory)
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', '')
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No local server')))
    try {
      const providers = await scanProviders()
      const anthropic = providers.find(provider => provider.id === 'anthropic')
      expect(!!anthropic).toBe(loggedIn === true)
      expect(JSON.stringify(providers)).not.toContain('private@example.test')
      expect(JSON.stringify(providers)).not.toContain('fixture-secret-never-expose')
      const choices = coordinatorChoices({providers,agents:[{command:'claude',label:'Claude Code',path}],scannedAt:1}, [])
      expect(choices.some(choice => choice.command === 'claude')).toBe(loggedIn === true)
    } finally { await rm(directory, {recursive:true,force:true}) }
  })
})
