import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import * as pty from 'node-pty'
import type { PtyData, PtyExit, SessionInfo } from '../shared/bridge'
import { dimensions, record, sessionId, validateSpawn } from './validation'

export function defaultShell(platform = process.platform, env = process.env): string {
  if (platform === 'win32') {
    const powershell = join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    return existsSync(powershell) ? powershell : env.ComSpec || 'cmd.exe'
  }
  return env.SHELL || (existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/sh')
}
/** LTSC ships PowerShell with scripts disabled, and npm puts a .ps1 shim ahead of each .cmd,
 * so `claude` or `codex` would fail to start. RemoteSigned for this process only runs local
 * shims and still refuses unsigned downloaded scripts; a Group Policy setting still wins. */
export function defaultShellArgs(shell: string, platform = process.platform): string[] {
  if (platform !== 'win32') return ['-l']
  return /(^|[\\/])powershell\.exe$/i.test(shell) ? ['-NoLogo', '-ExecutionPolicy', 'RemoteSigned'] : []
}
/**
 * Arguments that make the shell run `command` as soon as it starts. The shell is still a login,
 * interactive one, so the same startup files run and the program gets the same PATH, variables and
 * aliases as if it had been typed. What it skips is the prompt: nothing waits for it to be drawn,
 * and prompt and history hooks (which can take seconds each) never run. When the program exits the
 * pane carries on as an ordinary shell, as before. Only zsh starts this way: the bash that ships
 * with macOS (3.2) does not come back from an interrupt in such a script, so bash, other shells and
 * Windows keep the typed start.
 *
 * Each step is on its own line so a command that ends in a comment or `&` cannot swallow the next.
 * - The trap is there because a shell abandons the rest of a script when its foreground program is
 *   interrupted; with it, Ctrl-C ends the program and the pane still becomes a shell.
 * - A suspended program (Ctrl-Z) would be orphaned by the `exec`, so it is resumed instead.
 */
export function commandArgs(shell: string, command: string, platform = process.platform): string[] | undefined {
  if (platform === 'win32' || basename(shell) !== 'zsh') return undefined
  return ['-l', '-i', '-c', ['trap : INT', command, 'while [ -n "$(jobs -s)" ]; do fg; done', 'trap - INT', `exec '${shell.replaceAll("'", "'\\''")}' -l`].join('\n')]
}
type Entry = { process: pty.IPty; owner: number; startedAt: number; pending: string; timer?: ReturnType<typeof setTimeout>; subscriptions: pty.IDisposable[] }
export class PtyManager {
  private sessions = new Map<string, Entry>()
  constructor(private emit: (owner: number, channel: 'pty:data' | 'pty:exit', payload: PtyData | PtyExit) => void) {}
  spawn(owner: number, raw: unknown): SessionInfo {
    const req = validateSpawn(raw)
    if (this.sessions.has(req.id)) throw new Error('Session already exists')
    if (this.sessions.size >= 24) throw new Error('Session limit reached (24)')
    const cwd = req.cwd || homedir()
    if (!statSync(cwd).isDirectory()) throw new Error('Working directory is not a directory')
    const shell = req.shell || defaultShell()
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
    Object.assign(env, req.env, { TERM: 'xterm-256color', COLORTERM: 'truecolor' })
    const direct = req.command && !req.args ? commandArgs(shell, req.command) : undefined
    const child = pty.spawn(shell, direct || req.args || defaultShellArgs(shell), { name: 'xterm-256color', cwd, env, cols: req.cols || 80, rows: req.rows || 24 })
    const entry: Entry = { process: child, owner, startedAt: Date.now(), pending: '', subscriptions: [] }
    this.sessions.set(req.id, entry)
    const flush = () => {
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = undefined
      if (entry.pending) { this.emit(owner, 'pty:data', { id: req.id, data: entry.pending }); entry.pending = '' }
    }
    entry.subscriptions.push(child.onData(data => {
      entry.pending += data
      if (entry.pending.length >= 65536) flush()
      else if (!entry.timer) entry.timer = setTimeout(flush, 12)
    }))
    entry.subscriptions.push(child.onExit(event => {
      flush()
      if (this.sessions.get(req.id) === entry) this.sessions.delete(req.id)
      this.emit(owner, 'pty:exit', { id: req.id, ...event })
      entry.subscriptions.forEach(subscription => subscription.dispose())
    }))
    return { id: req.id, pid: child.pid, shell, cwd, launched: Boolean(direct) }
  }
  /** Live sessions' root process ids and start times, for resource measurement. */
  processes(): Map<string, { pid: number; startedAt: number }> {
    return new Map([...this.sessions].map(([id, entry]) => [id, { pid: entry.process.pid, startedAt: entry.startedAt }]))
  }
  private owned(owner: number, raw: unknown): { input: Record<string, unknown>; entry: Entry } {
    const input = record(raw), id = sessionId(input.id), entry = this.sessions.get(id)
    if (!entry || entry.owner !== owner) throw new Error('Session is unavailable')
    return { input, entry }
  }
  write(owner: number, raw: unknown): void {
    const { input, entry } = this.owned(owner, raw)
    if (typeof input.data !== 'string') throw new Error('Invalid terminal input')
    // node-pty drops writes above 64 KiB; slice instead of rejecting the paste.
    for (let offset = 0; offset < input.data.length; offset += 65536) entry.process.write(input.data.slice(offset, offset + 65536))
  }
  resize(owner: number, raw: unknown): void {
    const { input, entry } = this.owned(owner, raw)
    const { cols, rows } = dimensions(input.cols, input.rows)
    entry.process.resize(cols, rows)
  }
  kill(owner: number, raw: unknown): void {
    const input = record(raw), id = sessionId(input.id), entry = this.sessions.get(id)
    if (!entry) return
    if (entry.owner !== owner) throw new Error('Session is unavailable')
    this.sessions.delete(id)
    if (entry.timer) clearTimeout(entry.timer)
    entry.subscriptions.forEach(subscription => subscription.dispose())
    entry.process.kill()
    this.emit(owner, 'pty:exit', { id, exitCode: -1 })
  }
  cleanup(owner?: number): void {
    for (const [id, entry] of this.sessions) if (owner === undefined || entry.owner === owner) this.kill(entry.owner, { id })
  }
}
