import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { constants } from 'node:fs'
import { promisify } from 'node:util'
import type { ModelRecord, ProviderScan } from '../shared/bridge'
import { AGENT_CLIS, LOCAL, launchCommand } from './provider-scan'
import {coordinatorChoices,coordinatorModels} from '../shared/orchestrator-options'

const execute = promisify(execFile)
export interface ProviderDiagnostic { id: string; kind: 'cli' | 'auth' | 'configuration' | 'model'; severity: 'error' | 'warning' | 'info'; title: string; detail: string; fix: string; command?: string; providerId?: string; testable: boolean }
export interface ConnectionRequest { providerId?: string; command?: string; model?: string }
export interface ConnectionResult { ok: boolean; status: 'connected' | 'unverified' | 'failed'; summary: string; checkedAt: number; models: string[] }
const cliHelp: Record<string, string> = { claude: 'Install Claude Code, then run claude auth login in your terminal.', codex: 'Install Codex CLI, then run codex login in your terminal.', opencode: 'Install OpenCode, then run opencode auth login in your terminal.', gemini: 'Install Gemini CLI, then start gemini in your terminal to sign in.', aider: 'Install Aider and configure its provider API key in your shell or Providers settings.' }

export function diagnoseProviders(scan: ProviderScan, models: ModelRecord[], selection?: { command?: string; model?: string; providerIds?: string[] | null }): ProviderDiagnostic[] {
  const diagnostics: ProviderDiagnostic[] = []
  const configured=coordinatorChoices(scan,selection?.providerIds??null)
  for (const cli of AGENT_CLIS) if (!scan.agents.some(agent => agent.command === cli.command)) diagnostics.push({ id: `cli:${cli.command}`, kind: 'cli', severity: selection?.command === cli.command ? 'error' : 'info', title: `${cli.label} is not on PATH`, detail: 'The app cannot launch this harness until its executable is available.', fix: cliHelp[cli.command] ?? `Install ${cli.label} using its official instructions, then relaunch Swarm to refresh PATH.`, command: cli.command, testable: false })
  for (const agent of scan.agents) {
    const providers = scan.providers.filter(provider => provider.agents.includes(agent.command))
    if (!providers.length&&!configured.some(choice=>choice.command===agent.command)) diagnostics.push({ id: `auth:${agent.command}`, kind: 'auth', severity: 'warning', title: `No credentials discovered for ${agent.label}`, detail: 'Discovery cannot prove this CLI is signed in; some CLIs use their own keychain.', fix: cliHelp[agent.command] ?? `Open ${agent.command} in a terminal and complete its provider setup. Then rescan and test the connection.`, command: agent.command, testable: true })
  }
  for (const provider of scan.providers) {
    if (selection?.providerIds && !selection.providerIds.includes(provider.id)) diagnostics.push({ id: `disabled:${provider.id}`, kind: 'configuration', severity: 'info', title: `${provider.name} is disabled for new agents`, detail: 'Its saved configuration is retained.', fix: 'Enable this provider in Providers before starting another agent.', providerId: provider.id, testable: true })
    diagnostics.push({ id: `test:${provider.id}`, kind: 'auth', severity: 'info', title: `${provider.name}: connection not yet tested`, detail: 'Detected credentials or a running server do not establish current model access.', fix: 'Run Test connection to check the provider now. Expired credentials must be renewed in the CLI or replaced in Providers.', providerId: provider.id, testable: true })
  }
  if (selection?.model && !coordinatorModels(selection.command??'opencode',models).some(model=>model.value===selection.model)) diagnostics.push({ id: 'model:selected', kind: 'model', severity: 'warning', title: 'Selected model is absent from the discovered catalog', detail: models.length ? 'The model may be unavailable, renamed, or private to another harness.' : 'No model catalog was reported; availability is unknown.', fix: 'Refresh models, choose a reported model, and test its provider. A catalog match does not guarantee generation access.', testable: false })
  return diagnostics
}

const REMOTE: Record<string, string> = { anthropic: 'https://api.anthropic.com/v1/models', openai: 'https://api.openai.com/v1/models', google: 'https://generativelanguage.googleapis.com/v1beta/models', openrouter: 'https://openrouter.ai/api/v1/models', groq: 'https://api.groq.com/openai/v1/models', xai: 'https://api.x.ai/v1/models', mistral: 'https://api.mistral.ai/v1/models', deepseek: 'https://api.deepseek.com/models', together: 'https://api.together.xyz/v1/models' }
async function boundedJSON(response: Response): Promise<unknown> {
  if (!response.body) throw new Error('Empty response')
  const reader = response.body.getReader(), chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) { const item = await reader.read(); if (item.done) break; length += item.value.length; if (length > 1024 * 1024) throw new Error('Response too large'); chunks.push(item.value) }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally { await reader.cancel().catch(() => undefined) }
}
export async function testProviderConnection(request: ConnectionRequest, scan: ProviderScan, env: NodeJS.ProcessEnv = process.env): Promise<ConnectionResult> {
  const result = (status: ConnectionResult['status'], summary: string, models: string[] = []): ConnectionResult => ({ ok: status === 'connected', status, summary, checkedAt: Date.now(), models })
  if (!request || typeof request !== 'object' || (request.model !== undefined && (typeof request.model !== 'string' || request.model.length > 256))) throw new Error('Invalid connection test.')
  if (request.command && !request.providerId) {
    if (!AGENT_CLIS.some(cli => cli.command === request.command)) throw new Error('Unknown harness.')
    const cli = scan.agents.find(agent => agent.command === request.command)
    if (!cli) return result('failed', 'CLI not found. Install it and relaunch Swarm to refresh PATH.')
    try {
      await access(cli.path, constants.X_OK)
      const launch = launchCommand(cli.path, ['--version'], env)
      await execute(launch.command, launch.args, { timeout: 8000, maxBuffer: 64 * 1024, env, windowsHide: true })
      return result('unverified', 'CLI responds. Its provider authentication and model access still require a provider connection test or a task in that CLI.')
    } catch { return result('failed', 'The CLI could not run. Check installation permissions and relaunch Swarm after fixing PATH.') }
  }
  const provider = scan.providers.find(item => item.id === request.providerId)
  if (!provider) throw new Error('Choose a discovered provider before testing.')
  if (/OAUTH|ACCESS_TOKEN|REFRESH_TOKEN/i.test(provider.env)) return result('unverified', 'This is CLI-managed OAuth access, not an API key. Renew sign-in in its CLI and verify model access there; subscription tokens are not sent to API-key discovery endpoints.')
  const local = LOCAL.find(item => item.id === provider.id)
  let endpoint = local?.url ?? REMOTE[provider.id]
  if (provider.baseUrl) {
    const base = new URL(provider.baseUrl)
    if (base.username || base.password || base.search || base.hash || (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)))) throw new Error('The provider URL must use HTTPS or loopback HTTP without embedded credentials.')
    endpoint = base.href.replace(/\/$/, '')+'/models'
  }
  if (!endpoint) return result('unverified', 'This provider uses CLI-managed authentication or an unsupported discovery API. Renew sign-in in its CLI and verify with a task there.')
  const headers: Record<string, string> = { Accept: 'application/json' }
  let probeSecret = ''
  if (!local) {
    const key = env[provider.env]?.trim()
    if (!key) return result('unverified', 'No API key is available for this probe. CLI subscription credentials remain in their own keychain; sign in through that CLI.')
    if (key.startsWith('sk-ant-oat')) return result('unverified', 'This credential is a CLI subscription token. Renew CLI sign-in and verify access there; it is not sent to an API-key endpoint.')
    probeSecret = key
    if (provider.id === 'anthropic') { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01' }
    else if (provider.id === 'google') headers['x-goog-api-key'] = key
    else headers.Authorization = `Bearer ${key}`
  }
  try {
    const response = await fetch(endpoint, { headers, redirect: 'error', signal: AbortSignal.timeout(8000) })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return result('failed', response.status === 401 || response.status === 403 ? 'Authentication was rejected. Renew CLI sign-in or replace the saved key, then test again.' : response.status === 429 ? 'Provider rate limit reached. Wait or check your provider quota before retrying.' : `Provider returned HTTP ${response.status}. Check its base URL and service status.`)
    }
    const body = await boundedJSON(response) as { data?: { id?: unknown }[]; models?: { name?: unknown }[] }
    const records = Array.isArray(body?.data) ? body.data.map(item => item?.id) : Array.isArray(body?.models) ? body.models.map(item => item?.name) : null
    if (!records) return result('unverified', 'The endpoint responded but did not return a recognized model catalog. Check the provider base URL.')
    const models = [...new Set(records.filter((id): id is string => typeof id === 'string' && id.length <= 256 && !/[\x00-\x1f]/.test(id) && (!probeSecret || !id.includes(probeSecret))))].slice(0, 1000)
    if (request.model && !models.some(id => id === request.model || id === request.model!.split('/').slice(1).join('/') || id === 'models/'+request.model)) return result('failed', 'Connection succeeded, but the selected model was not listed. Refresh models and choose one available to this account.', models)
    return result('connected', `Model discovery succeeded (${models.length} reported). This test does not generate content or verify billing capacity.`, models)
  } catch { return result('failed', 'Connection failed or timed out. Check the network, provider URL, and whether the local server is running; then test again.') }
}
