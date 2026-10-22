import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProviderRecord } from '../shared/bridge'
import { fingerprint } from './provider-scan'

export type { AgentCli, ProviderKind, ProviderRecord } from '../shared/bridge'

/* --- providers the user added by hand ------------------------------------- */

interface StoredProvider {
  id: string
  name: string
  baseUrl: string
  env: string
  /** base64 of safeStorage.encryptString(apiKey). Never the plaintext. */
  sealed: string
  createdAt: number
}

/**
 * Env var names offered in the add form, so a new key lands where the CLIs
 * already look for it instead of somewhere the user invented.
 */
const ENV_NAMES = [
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENCODE_API_KEY', 'GEMINI_API_KEY',
  'OPENROUTER_API_KEY', 'GROQ_API_KEY', 'XAI_API_KEY', 'MISTRAL_API_KEY',
  'DEEPSEEK_API_KEY', 'TOGETHER_API_KEY', 'PERPLEXITY_API_KEY', 'COHERE_API_KEY',
  'GITHUB_TOKEN'
]

export function envNames(): string[] { return [...ENV_NAMES] }

function storePath(): string { return join(app.getPath('userData'), 'providers.json') }

function readStore(): StoredProvider[] {
  try {
    const raw = JSON.parse(readFileSync(storePath(), 'utf8'))
    return Array.isArray(raw) ? raw.filter(item => item && typeof item.id === 'string' && typeof item.sealed === 'string') : []
  } catch { return [] }
}

function writeStore(items: StoredProvider[]): void {
  writeFileSync(storePath(), JSON.stringify(items, null, 2), { mode: 0o600 })
}

/**
 * Rejects a write rather than silently storing the key in the clear. If the
 * OS keychain is unavailable there is no honest place to put a secret this app
 * does not need, so there is no path that stores one.
 */
function seal(value: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no encrypted key store, so keys cannot be saved. Add the key to your shell environment instead.')
  return safeStorage.encryptString(value).toString('base64')
}

function unseal(value: string): string {
  if (!safeStorage.isEncryptionAvailable()) return ''
  try { return safeStorage.decryptString(Buffer.from(value, 'base64')) } catch { return '' }
}

export interface AddProviderRequest { name: string; baseUrl: string; apiKey: string; env: string }

export function addProvider(raw: unknown): ProviderRecord {
  const request = raw as Partial<AddProviderRequest>
  const name = typeof request?.name === 'string' ? request.name.trim() : ''
  const baseUrl = typeof request?.baseUrl === 'string' ? request.baseUrl.trim() : ''
  const apiKey = typeof request?.apiKey === 'string' ? request.apiKey.trim() : ''
  const env = typeof request?.env === 'string' ? request.env.trim() : ''
  if (!name || name.length > 60) throw new Error('Give the provider a name of 1 to 60 characters.')
  if (!env || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(env)) throw new Error('Choose the environment variable this key should be exported as.')
  if (!apiKey || apiKey.length > 8192 || /[\s\0]/.test(apiKey)) throw new Error('That does not look like an API key.')
  if (baseUrl) {
    let parsed: URL
    try { parsed = new URL(baseUrl) } catch { throw new Error('The base URL is not a valid URL.') }
    if (parsed.protocol !== 'https:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') throw new Error('Use an https URL, or a loopback address for a local server.')
    if (parsed.protocol === 'http:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') throw new Error('Plain http is only allowed on loopback.')
  }
  const items = readStore()
  const record: StoredProvider = { id: `custom-${items.length}-${Date.now().toString(36)}`, name, baseUrl, env, sealed: seal(apiKey), createdAt: Date.now() }
  items.push(record)
  try { writeStore(items) } catch (error) { throw new Error(`Could not write the key store: ${String(error)}`) }
  return { id: record.id, name, kind: 'api-key', detail: baseUrl ? `${baseUrl} · added by hand` : 'added by hand', env, fingerprint: fingerprint(apiKey), agents: ['opencode', 'aider', 'codex'], ...(baseUrl ? { baseUrl } : {}), saved: true }
}

export function removeProvider(id: unknown): void {
  if (typeof id !== 'string' || !id.startsWith('custom-')) throw new Error('Only providers you added can be removed.')
  writeStore(readStore().filter(item => item.id !== id))
}

export function listSavedProviders(): ProviderRecord[] {
  return readStore().map(item => ({
    id: item.id,
    name: item.name,
    kind: 'api-key',
    detail: item.baseUrl ? `${item.baseUrl} · added by hand` : 'added by hand',
    env: item.env,
    fingerprint: '••••••••' + unseal(item.sealed).slice(-4),
    agents: ['opencode', 'aider', 'codex'],
    ...(item.baseUrl ? { baseUrl: item.baseUrl } : {}),
    saved: true
  }))
}

/**
 * The one place a secret leaves the keychain: the environment of a PTY the user
 * asked for. Discovered providers need nothing here — their variables are
 * already in this process's environment and are inherited by every spawn. Only
 * hand-added keys are injected, and the base URL is derived from the key's own
 * variable name so a user does not have to configure it twice.
 */
export function providerEnv(selectedIds?: unknown): Record<string, string> {
  if (selectedIds !== undefined && selectedIds !== null && (!Array.isArray(selectedIds) || selectedIds.length > 100 || selectedIds.some(id => typeof id !== 'string' || id.length > 128))) throw new Error('Invalid enabled providers')
  const enabled = selectedIds === undefined || selectedIds === null ? null : new Set(selectedIds as string[])
  const env: Record<string, string> = {}
  const stored = readStore()
  const active = stored.filter(item => enabled === null || enabled.has(item.id))
  const variables = (item: StoredProvider): string[] => {
    if (!item.baseUrl) return [item.env]
    const base = item.env.endsWith('_API_KEY') ? item.env.slice(0, -8) : item.env.replace(/_TOKEN$/, '')
    return [item.env, `${base}_BASE_URL`]
  }
  const activeVariables = new Set(active.flatMap(variables))
  for (const item of stored) if (enabled !== null && !enabled.has(item.id)) {
    for (const variable of variables(item)) if (!activeVariables.has(variable)) env[variable] = ''
  }
  for (const item of active) {
    const key = unseal(item.sealed)
    if (!key) continue
    env[item.env] = key
    if (item.baseUrl) {
      env[variables(item)[1]] = item.baseUrl
    }
  }
  return env
}
