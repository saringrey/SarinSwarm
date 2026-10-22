import { beforeEach, describe, expect, it } from 'vitest'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } } })
const { readTemplates, saveTemplate, deleteTemplate } = await import('../src/renderer/lib/templates')
const { paneDefaults } = await import('../src/renderer/lib/pane-appearance')
const agents = [{ preset: 'zsh' as const, task: 'Build', custom: '' }, { preset: 'zsh' as const, task: 'Review', custom: '' }]

describe('swarm templates', () => {
  beforeEach(() => store.clear())
  it('saves, replaces by name, and deletes', () => {
    saveTemplate({ name: ' Pair ', agents, arrangement: 'columns', appearance: paneDefaults })
    expect(readTemplates().map(t => t.name)).toEqual(['Pair'])
    saveTemplate({ name: 'Pair', agents: agents.slice(0, 1), arrangement: 'rows', appearance: paneDefaults })
    expect(readTemplates()).toHaveLength(1)
    expect(readTemplates()[0].agents).toHaveLength(1)
    deleteTemplate('Pair')
    expect(readTemplates()).toEqual([])
  })
  it('refuses a nameless template and ignores corrupt storage', () => {
    expect(() => saveTemplate({ name: '  ', agents, arrangement: 'balanced', appearance: paneDefaults })).toThrow(/name/)
    store.set('swarm.v1.swarmTemplates', JSON.stringify([{ name: 'bad', agents: [{ preset: 'nope' }], arrangement: 'balanced' }, 'junk']))
    expect(readTemplates()).toEqual([])
  })
})
