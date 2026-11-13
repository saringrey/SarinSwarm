import type { SpawnRequest } from '../shared/bridge'

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object')
  return value as Record<string, unknown>
}
export function text(value: unknown, label: string, max = 4096): string {
  if (typeof value !== 'string' || !value.length || value.length > max || value.includes('\0')) throw new Error(`Invalid ${label}`)
  return value
}
export function sessionId(value: unknown): string {
  const id = text(value, 'session id', 80)
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid session id')
  return id
}
export function dimensions(cols: unknown, rows: unknown): { cols: number; rows: number } {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || Number(cols) < 2 || Number(cols) > 500 || Number(rows) < 1 || Number(rows) > 300) throw new Error('Invalid terminal dimensions')
  return { cols: Number(cols), rows: Number(rows) }
}
export function validateSpawn(value: unknown): SpawnRequest {
  const input = record(value)
  const result: SpawnRequest = { id: sessionId(input.id) }
  if (input.shell !== undefined) result.shell = text(input.shell, 'shell')
  if (input.cwd !== undefined) result.cwd = text(input.cwd, 'working directory')
  if (input.args !== undefined) {
    if (!Array.isArray(input.args) || input.args.length > 64) throw new Error('Invalid shell arguments')
    result.args = input.args.map(arg => text(arg, 'argument', 8192))
  }
  if (input.command !== undefined) {
    result.command = text(input.command, 'command', 8192)
    if (/[\r\n\x00-\x08\x0b-\x1f\x7f]/.test(result.command)) throw new Error('Invalid command')
  }
  if (input.env !== undefined) {
    const env = record(input.env)
    if (Object.keys(env).length > 128) throw new Error('Too many environment variables')
    result.env = {}
    for (const [key, val] of Object.entries(env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof val !== 'string' || val.length > 8192 || val.includes('\0')) throw new Error('Invalid environment variable')
      result.env[key] = val
    }
  }
  if (input.cols !== undefined || input.rows !== undefined) Object.assign(result, dimensions(input.cols, input.rows))
  return result
}
