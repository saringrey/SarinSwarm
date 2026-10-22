import { mkdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

export function projectFolderName(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Enter a project folder name.')
  const name = value.trim()
  if (!name || name.length > 80 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /^\.+$/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    throw new Error('Use a folder name of 1–80 characters without path separators or reserved characters.')
  }
  return name
}

export async function openProject(path: unknown): Promise<string> {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw new Error('Choose an absolute project directory.')
  const resolved = await realpath(path)
  if (!(await stat(resolved)).isDirectory()) throw new Error('The project path must be a directory.')
  return resolved
}

export async function createProject(request: unknown): Promise<string> {
  if (!request || typeof request !== 'object') throw new Error('Invalid project request.')
  const { parent, name } = request as { parent?: unknown; name?: unknown }
  const folder = projectFolderName(name)
  const root = await openProject(parent)
  const path = join(root, folder)
  try { await mkdir(path) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('That folder already exists. Open it as an existing project instead.')
    throw error
  }
  return path
}
