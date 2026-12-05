import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { AgentCli, ProviderKind, ProviderRecord } from '../shared/bridge'

const execute = promisify(execFile)

/**
 * WHAT THIS FILE IS, AND WHAT IT DELIBERATELY IS NOT
 * ==================================================
 * SarinSwarm does not proxy model traffic. It has no model client, no
 * billing surface and no token counter — the agents are external CLI processes
 * and their keys stay in this machine's keychain, exactly where those CLIs
 * already expect them.
 *
 * What it does do is the part nobody else does for you: work out what model
 * access this machine ALREADY has, and tell you about it. Every coding agent
 * you have ever signed into left a credential file behind. None of them can
 * list each other. So the cockpit reads the places those CLIs are known to
 * write, looks at the environment, and probes loopback model servers — and
 * reports findings. Secrets never cross the bridge: the renderer receives a
 * provider's name, kind, where it was found and a four-character fingerprint,
 * and that is the whole of what it is allowed to know.
 *
 * The one thing the app does DO with a secret is hand it back to a PTY, and
 * only for providers the user explicitly added. That is `providerEnv()`.
 */

export type { AgentCli, ProviderKind, ProviderRecord } from '../shared/bridge'

interface CatalogEntry {
  id: string
  name: string
  kind: ProviderKind
  /** Env vars the CLIs read, most specific first. */
  env: string[]
  /**
   * Credential files whose presence means "already signed in". The path is a
   * thunk because the home directory is resolved at scan time, not at module
   * load — tests and `app.setPath` both move it after this module is imported.
   */
  files?: { path: () => string; where: string }[]
  agents: string[]
}

const home = (): string => homedir()
/** Windows keeps the same layouts under %APPDATA%; everything else is ~. */
const opencodeData = (): string => process.env.XDG_DATA_HOME || join(home(), '.local', 'share')
const opencodeConfig = (): string => process.env.XDG_CONFIG_HOME || join(home(), '.config')

/**
 * The catalog of things worth looking for. This is deliberately a list of
 * well-known paths rather than a plug-in system: a plugin here would mean
 * executing third-party code during first run, in an app that otherwise never
 * runs anything it was not asked to.
 */
const CATALOG: CatalogEntry[] = [
  { id: 'codex', name: 'Codex', kind: 'subscription', env: [], files: [{path:()=>join(process.env.CODEX_HOME||join(home(),'.codex'),'auth.json'),where:'Codex CLI sign-in'}], agents:['codex'] },
  { id: 'qwen', name: 'Qwen Code', kind: 'subscription', env: [], files: [{path:()=>join(home(),'.qwen','oauth_creds.json'),where:'Qwen Code sign-in'}], agents:['qwen'] },
  { id: 'anthropic', name: 'Anthropic', kind: 'subscription', env: ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'], files: [{ path: () => join(home(), '.claude', '.credentials.json'), where: 'Claude Code sign-in' }], agents: ['claude'] },
  { id: 'openai', name: 'OpenAI', kind: 'api-key', env: ['OPENAI_API_KEY'], agents: ['codex'] },
  { id: 'opencode', name: 'OpenCode', kind: 'subscription', env: ['OPENCODE_API_KEY'], files: [{ path: () => join(opencodeData(), 'opencode', 'auth.json'), where: 'OpenCode sign-in' }, { path: () => join(opencodeConfig(), 'opencode', 'auth.json'), where: 'OpenCode sign-in' }], agents: ['opencode'] },
  { id: 'google', name: 'Google', kind: 'api-key', env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], files: [{ path: () => join(home(), '.gemini', 'oauth_creds.json'), where: 'Gemini CLI sign-in' }], agents: ['gemini'] },
  { id: 'openrouter', name: 'OpenRouter', kind: 'api-key', env: ['OPENROUTER_API_KEY'], agents: ['opencode', 'aider'] },
  { id: 'groq', name: 'Groq', kind: 'api-key', env: ['GROQ_API_KEY'], agents: ['aider'] },
  { id: 'xai', name: 'xAI', kind: 'api-key', env: ['XAI_API_KEY'], agents: ['aider'] },
  { id: 'mistral', name: 'Mistral', kind: 'api-key', env: ['MISTRAL_API_KEY'], agents: ['aider'] },
  { id: 'deepseek', name: 'DeepSeek', kind: 'api-key', env: ['DEEPSEEK_API_KEY'], agents: ['aider'] },
  { id: 'together', name: 'Together', kind: 'api-key', env: ['TOGETHER_API_KEY'], agents: ['aider'] },
  { id: 'perplexity', name: 'Perplexity', kind: 'api-key', env: ['PERPLEXITY_API_KEY'], agents: ['aider'] },
  { id: 'cohere', name: 'Cohere', kind: 'api-key', env: ['COHERE_API_KEY'], agents: ['aider'] },
  { id: 'github', name: 'GitHub Models', kind: 'api-key', env: ['GITHUB_TOKEN', 'GH_TOKEN'], agents: ['codex', 'opencode'] },
  { id: 'cursor', name: 'Cursor', kind: 'subscription', env: ['CURSOR_API_KEY'], files: [{ path: () => join(home(), '.cursor', 'cli-config.json'), where: 'Cursor CLI sign-in' }], agents: ['cursor-agent'] }
]

/** Loopback model servers. No name resolution, no TLS, no outbound traffic. */
const LOCAL: { id: string; name: string; url: string; env: string }[] = [
  { id: 'ollama', name: 'Ollama', url: 'http://127.0.0.1:11434/api/tags', env: 'OLLAMA_HOST' },
  { id: 'lmstudio', name: 'LM Studio', url: 'http://127.0.0.1:1234/v1/models', env: 'LMSTUDIO_API_KEY' },
  { id: 'llamacpp', name: 'llama.cpp / vLLM', url: 'http://127.0.0.1:8000/v1/models', env: 'OPENAI_BASE_URL' }
]

/** Agent CLIs worth reporting. The cockpit only ever launches these by name. */
export const AGENT_CLIS: { command: string; label: string }[] = [
  { command: 'claude', label: 'Claude Code' },
  { command: 'codex', label: 'Codex CLI' },
  { command: 'opencode', label: 'OpenCode' },
  { command: 'gemini', label: 'Gemini CLI' },
  { command: 'agy', label: 'Antigravity CLI' },
  { command: 'aider', label: 'Aider' },
  { command: 'cursor-agent', label: 'Cursor CLI' },
  { command: 'qwen', label: 'Qwen Code' },
  { command: 'crush', label: 'Crush' },
  { command: 'goose', label: 'Goose' },
  { command: 'hermes', label: 'Hermes' },
  { command: 'freebuff', label: 'Freebuff' },
  { command: 'cline', label: 'Cline' }
]

/** Bounded read: a credential file is small, and an unbounded read is a DoS. */
const MAX_FILE_BYTES = 256 * 1024
const SECRET_KEY = /key|token|secret|password|credential|oauth|account|refresh|access|bearer|session/i
/**
 * Fields that are long-ish but mean nothing. Without this, a signed-in CLI's
 * account metadata would read as a secret.
 */
const BENIGN_KEY = /^(type|version|model|provider|plan|lastUsed|createdAt|updatedAt|expires?|scope|region)$/i
const SECRET_LENGTH = 20
/**
 * A long opaque string is treated as access even when its field name is one
 * this app has never heard of. OpenCode writes `refresh` and `access`, Codex
 * writes `tokens`, and every one of them renames things between versions; an
 * allow-list of field names reports "nothing found" on a machine that is
 * signed in, which is the one failure this screen must not have. A false
 * positive only costs one row that says where it was found, which the user can
 * read and dismiss.
 */
const LONG_STRING = 24

/**
 * Walks a parsed credential file looking for something that actually looks
 * like access, rather than checking for a key that a particular version of a
 * particular CLI happens to use. A file that exists but holds an empty shell is
 * a signed-out CLI, and reporting it would be a lie.
 */
function holdsAccess(value: unknown, depth = 0): boolean {
  if (depth > 6 || !value || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(item => holdsAccess(item, depth + 1))
  return Object.entries(value as Record<string, unknown>).some(([key, item]) => {
    if (typeof item === 'string') {
      if (BENIGN_KEY.test(key)) return false
      const length = item.trim().length
      return length >= SECRET_LENGTH && (SECRET_KEY.test(key) || length >= LONG_STRING)
    }
    if (item && typeof item === 'object') return SECRET_KEY.test(key) ? Object.keys(item as object).length > 0 : holdsAccess(item, depth + 1)
    return false
  })
}

function readCredential(path: string): boolean {
  try {
    if (!existsSync(path)) return false
    if (statSync(path).size > MAX_FILE_BYTES) return false
    return holdsAccess(JSON.parse(readFileSync(path, 'utf8')))
  } catch { return false }
}

/** Last four characters only. Enough to tell two keys apart, useless if leaked. */
function fingerprint(value: string): string {
  const trimmed = value.trim()
  return trimmed.length <= 4 ? '••••' : `••••••••${trimmed.slice(-4)} · ${trimmed.length} chars`
}

function which(command: string, env: NodeJS.ProcessEnv, platform: string): string | undefined {
  const names = platform === 'win32' ? [`${command}.exe`, `${command}.cmd`, `${command}.bat`, command] : [command]
  for (const dir of (env.PATH || '').split(delimiter).filter(Boolean)) {
    for (const name of names) {
      const full = join(dir, name)
      try { if (statSync(full).isFile()) return full } catch { /* not on this PATH entry */ }
    }
  }
  return undefined
}

export function scanAgents(env: NodeJS.ProcessEnv = process.env, platform = process.platform): AgentCli[] {
  const found: AgentCli[] = []
  for (const cli of AGENT_CLIS) {
    const path = which(cli.command, env, platform)
    if (path) found.push({ command: cli.command, label: cli.label, path })
  }
  return found
}

/** Probes one loopback server. Refused or timed out simply means "not running". */
async function probe(entry: typeof LOCAL[number]): Promise<boolean> {
  try {
    const response = await fetch(entry.url, { signal: AbortSignal.timeout(600) })
    return response.ok
  } catch { return false }
}

export async function scanProviders(): Promise<ProviderRecord[]> {
  const found: ProviderRecord[] = []
  for (const entry of CATALOG) {
    let detail = ''
    let fingerprintText = 'signed in'
    const file = entry.files?.find(candidate => readCredential(candidate.path()))
    if (file) detail = file.where
    for (const name of entry.env) {
      const value = envValue(name)
      if (value) { detail = detail || `${name} in your environment`; if (name.endsWith('_API_KEY') || name.endsWith('_TOKEN')) fingerprintText = fingerprint(value) }
    }
    // Claude's macOS sign-in can live only in Keychain; let the CLI check it without reading secrets.
    if (!detail && entry.id === 'anthropic') {
      const binary = which('claude', process.env, process.platform)
      if (binary) {
        try {
          const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
          const launch = launchCommand(binary, ['auth', 'status'])
          const { stdout } = await execute(launch.command, launch.args, { env, timeout: 5000, maxBuffer: 64 * 1024, windowsHide: true })
          if (JSON.parse(stdout).loggedIn === true) detail = 'Claude Code CLI sign-in (verified locally)'
        } catch { /* Signed out, unsupported CLI, or unavailable keychain; keep other providers discoverable. */ }
      }
    }
    if (!detail) continue
    found.push({
      id: entry.id,
      name: entry.name,
      kind: entry.kind,
      detail,
      env: entry.env.find(name => envValue(name)) || entry.env[0] || '',
      fingerprint: fingerprintText,
      agents: entry.agents,
      saved: false
    })
  }
  const live = await Promise.all(LOCAL.map(async entry => ({ entry, up: await probe(entry) })))
  for (const { entry, up } of live) {
    if (!up) continue
    found.push({ id: entry.id, name: entry.name, kind: 'local', detail: `running on ${new URL(entry.url).host}`, env: entry.env, fingerprint: 'no key needed', agents: ['opencode', 'aider'], saved: false })
  }
  return found
}

function envValue(name: string): string | undefined {
  const value = process.env[name]
  return value && value.trim() ? value : undefined
}

/**
 * Windows cannot execFile a .cmd or .bat without cmd.exe, and cmd.exe re-parses
 * every argument, so an agent prompt could turn into a command. npm, pnpm and
 * yarn shims only run `node <script> %*`, so run that script with node directly
 * and keep each argument separate. Anything else is refused.
 */
export function cmdShimScript(shim: string, content: string): string | undefined {
  const match = /"%~?dp0%?\\([^"%]+?\.[cm]?js)"\s+%\*/i.exec(content)
  return match ? join(dirname(shim), ...match[1].split('\\')) : undefined
}

export function launchCommand(binary: string, args: string[], env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): { command: string; args: string[] } {
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(binary)) return { command: binary, args }
  const script = cmdShimScript(binary, readFileSync(binary, 'utf8'))
  if (!script) throw new Error(`${basename(binary)} is a batch script, not an npm shim. Windows cannot pass prompts to it safely; install the CLI as an .exe or an npm package.`)
  const local = join(dirname(binary), 'node.exe')
  const node = existsSync(local) ? local : which('node', env, platform)
  if (!node) throw new Error(`${basename(binary)} needs Node.js, and node is not on PATH.`)
  return { command: node, args: [script, ...args] }
}

export { CATALOG, LOCAL, fingerprint, holdsAccess, readCredential, which }
