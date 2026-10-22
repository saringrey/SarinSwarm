import { readSetting, saveSetting } from './storage'
import { validAgents, type AgentConfig, type PaneArrangement } from './projects'
import { normalizePane, type PaneAppearance } from './pane-appearance'

/** A whole launcher setup — runtimes, briefs, arrangement and look — saved under a name. */
export interface SwarmTemplate { name: string; agents: AgentConfig[]; arrangement: PaneArrangement; appearance: PaneAppearance }

const KEY = 'swarmTemplates'
const LIMIT = 24

function valid(value: unknown): value is SwarmTemplate {
  if (!value || typeof value !== 'object') return false
  const template = value as SwarmTemplate
  return typeof template.name === 'string' && template.name.trim().length > 0 && template.name.length <= 40
    && validAgents(template.agents) && ['balanced', 'columns', 'rows'].includes(template.arrangement)
}

export function readTemplates(): SwarmTemplate[] {
  const raw = readSetting<unknown>(KEY, [])
  return Array.isArray(raw) ? raw.filter(valid).map(template => ({ ...template, appearance: normalizePane(template.appearance) })).slice(0, LIMIT) : []
}

/** Saving under an existing name replaces it, so a template can be refined in place. */
export function saveTemplate(template: SwarmTemplate): SwarmTemplate[] {
  const name = template.name.trim().slice(0, 40)
  if (!name) throw new Error('Give the template a name.')
  if (!valid({ ...template, name })) throw new Error('This setup cannot be saved as a template.')
  const next = [{ ...template, name }, ...readTemplates().filter(item => item.name !== name)].slice(0, LIMIT)
  saveSetting(KEY, next)
  return next
}

export function deleteTemplate(name: string): SwarmTemplate[] {
  const next = readTemplates().filter(item => item.name !== name)
  saveSetting(KEY, next)
  return next
}
