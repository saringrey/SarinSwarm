import { afterEach, expect, it, vi } from 'vitest'
import { testProviderConnection } from '../src/main/provider-diagnostics'
import type { ProviderScan } from '../src/shared/bridge'

afterEach(() => vi.unstubAllGlobals())
it('never forwards a provider credential echoed in successful catalog data to the renderer',async () => {
  const secret = 'credential-that-must-stay-in-main'
  const scan: ProviderScan = {scannedAt:1,agents:[],providers:[{id:'openai',name:'OpenAI',kind:'api-key',env:'TEST_KEY',fingerprint:'••••main',agents:['codex'],saved:false,detail:'test'}]}
  vi.stubGlobal('fetch',vi.fn(async () => new Response(JSON.stringify({data:[{id:'safe-model'},{id:'echo-'+secret}]}))))
  const result = await testProviderConnection({providerId:'openai'},scan,{TEST_KEY:secret})
  expect(JSON.stringify(result)).not.toContain(secret)
  expect(result.models).toContain('safe-model')
})
