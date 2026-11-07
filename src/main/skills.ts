import { createHash } from 'node:crypto'
import { readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import type { SkillRecord } from '../shared/bridge'
import { builtinContext, builtinSkills } from './builtin-skills'

export class Skills {
  constructor(private userData: string) {}
  private async extras(): Promise<string[]> {
    try { const value = JSON.parse(await readFile(join(this.userData, 'skills.json'), 'utf8')); return Array.isArray(value) ? value.filter(item => typeof item === 'string').slice(0, 100) : [] } catch { return [] }
  }
  private async record(path: string, source: string): Promise<SkillRecord> {
    const canonical = await realpath(path)
    const file = join(canonical, 'SKILL.md')
    if ((await stat(file)).size > 128 * 1024) throw new Error('This skill is too large.')
    const content = await readFile(file, 'utf8')
    const name = content.match(/^name:\s*(.+)$/m)?.[1]?.trim() ?? basename(canonical)
    const description = content.match(/^description:\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '') ?? ''
    return { id: createHash('sha256').update(canonical).digest('hex').slice(0,24), name, description: description.slice(0,300), path: canonical, source }
  }
  async list(cwd = ''): Promise<SkillRecord[]> {
    const roots = [[join(homedir(), '.agents/skills'), 'User'], [join(homedir(), '.codex/skills'), 'Codex'], ...(cwd ? [[join(cwd, '.agents/skills'), 'Project'], [join(cwd, '.claude/skills'), 'Project']] : [])]
    const result: SkillRecord[] = []
    for (const [root, source] of roots) {
      try {
        for (const item of (await readdir(root, { withFileTypes: true })).slice(0,300)) {
          if ((!item.isDirectory() && !item.isSymbolicLink()) || item.name.startsWith('.')) continue
          try { result.push(await this.record(join(root,item.name),source)) } catch { }
        }
      } catch { }
    }
    for (const path of await this.extras()) { try { result.push(await this.record(path, 'Added')) } catch { } }
    const own = [...new Map(result.map(item => [item.id,item])).values()].sort((a,b) => a.name.localeCompare(b.name))
    return [...builtinSkills(), ...own]
  }
  async add(path: string): Promise<SkillRecord> {
    const item = await this.record(path, 'Added')
    await writeFile(join(this.userData,'skills.json'), JSON.stringify([...new Set([...await this.extras(),item.path])]), { mode: 0o600 })
    return item
  }
  async context(ids: string[], cwd: string): Promise<string> {
    const selected = (await this.list(cwd)).filter(item => ids.includes(item.id) && !item.path.startsWith('builtin:')).slice(0,8)
    let context = builtinContext(ids)
    for (const item of selected) context += `\n<skill name=${JSON.stringify(item.name)}>\n${(await readFile(join(item.path,'SKILL.md'),'utf8')).slice(0,8000)}\n</skill>\n`
    return context.slice(0,32000)
  }
}
