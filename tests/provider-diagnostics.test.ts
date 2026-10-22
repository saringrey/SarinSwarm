import { afterEach, describe, expect, test, vi } from 'vitest'
import { diagnoseProviders, testProviderConnection } from '../src/main/provider-diagnostics'
import type { ProviderRecord, ProviderScan } from '../src/shared/bridge'

const provider = (id = 'openai'): ProviderRecord => ({ id, name: id, kind: 'api-key', env: 'TEST_KEY', fingerprint: '••••', agents: ['codex'], saved: true, detail: 'test' })
const scan = (entry = provider()): ProviderScan => ({ providers: [entry], agents: [], scannedAt: 1 })
afterEach(() => { vi.unstubAllGlobals() })
describe('actionable provider diagnostics', () => {
  test('reports missing CLI, unknown model, disabled provider and untested access honestly', () => {
    const diagnostics = diagnoseProviders(scan(), [], { command: 'codex', model: 'missing/model', providerIds: [] })
    expect(diagnostics.find(item => item.id === 'cli:codex')).toMatchObject({ severity: 'error', testable: false })
    expect(diagnostics.find(item => item.id === 'model:selected')?.detail).toContain('availability is unknown')
    expect(diagnostics.some(item => item.id === 'disabled:openai')).toBe(true)
    expect(diagnostics.find(item => item.id === 'test:openai')?.detail).toContain('do not establish')
  })
  test('sends credentials only as headers, prevents redirects, and returns only bounded model ids', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'gpt-test' }] })))
    vi.stubGlobal('fetch', fetcher)
    const result = await testProviderConnection({ providerId: 'openai', model: 'openai/gpt-test' }, scan(), { TEST_KEY: 'secret-test-key' })
    expect(result.status).toBe('connected')
    expect(fetcher.mock.calls[0]).toEqual(['https://api.openai.com/v1/models', expect.objectContaining({ redirect: 'error', headers: expect.objectContaining({ Authorization: 'Bearer secret-test-key' }) })])
    expect(JSON.stringify(result)).not.toContain('secret-test-key')
  })
  test('maps rejected auth and network failures to actionable messages without leaking response secrets', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('secret-error-from-server', { status: 401 })))
    const rejected = await testProviderConnection({ providerId: 'openai' }, scan(), { TEST_KEY: 'secret-key' })
    expect(rejected.summary).toContain('replace the saved key'); expect(JSON.stringify(rejected)).not.toContain('secret')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('secret-key in error') }))
    expect((await testProviderConnection({ providerId: 'openai' }, scan(), { TEST_KEY: 'secret-key' })).summary).toContain('timed out')
  })
  test('refuses credential URLs, unknown commands, and reports subscription access as unverified', async () => {
    const bad = { ...provider(), baseUrl: 'https://user:password@example.invalid/v1' }
    await expect(testProviderConnection({ providerId: 'openai' }, scan(bad), {})).rejects.toThrow('without embedded credentials')
    await expect(testProviderConnection({ command: 'sh -c evil' }, scan(), {})).rejects.toThrow('Unknown harness')
    expect((await testProviderConnection({ providerId: 'openai' }, scan(), {})).status).toBe('unverified')
    expect((await testProviderConnection({ providerId: 'opencode' }, scan(provider('opencode')), {})).status).toBe('unverified')
  })
  test('does not mistake a successful response or a catalog missing the selected model for verified access', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ unrelated: true }))))
    expect((await testProviderConnection({ providerId: 'openai' }, scan(), { TEST_KEY: 'test' })).status).toBe('unverified')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'another-model' }] }))))
    expect((await testProviderConnection({ providerId: 'openai', model: 'missing' }, scan(), { TEST_KEY: 'test' })).status).toBe('failed')
  })
  test('does not send subscription OAuth tokens to API-key discovery endpoints', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher)
    const oauth = { ...provider('anthropic'), env: 'CLAUDE_CODE_OAUTH_TOKEN', kind: 'subscription' as const }
    expect((await testProviderConnection({ providerId: 'anthropic' }, scan(oauth), { CLAUDE_CODE_OAUTH_TOKEN: 'subscription-secret' })).status).toBe('unverified')
    expect((await testProviderConnection({ providerId: 'anthropic' }, scan(provider('anthropic')), { TEST_KEY: 'sk-ant-oat01-secret' })).status).toBe('unverified')
    expect(fetcher).not.toHaveBeenCalled()
  })
})
