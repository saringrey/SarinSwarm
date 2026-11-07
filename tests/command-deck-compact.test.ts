import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SwarmRun } from '../src/shared/bridge'

const fixture = vi.hoisted(() => ({ run: null as SwarmRun | null }))
vi.mock('../src/renderer/lib/automation', () => ({ useRun: () => fixture.run, useAutomation: () => ({ skillIds: [], coordinator: 'codex', model: '', concurrency: 4, retries: 1, timeoutMinutes: 20 }), selectRunTask: vi.fn() }))
vi.mock('../src/renderer/lib/sessions', async importOriginal => ({ ...await importOriginal<typeof import('../src/renderer/lib/sessions')>(), useSessions: () => [], runtimeLabel: () => 'Codex' }))
vi.mock('../src/renderer/lib/workspace', () => ({ useWorkspace: () => ({ directory: '/tmp/project', notify: vi.fn() }) }))
vi.mock('../src/renderer/lib/providers', async importOriginal => ({...await importOriginal<typeof import('../src/renderer/lib/providers')>(),connectedProviders: () => []}))
vi.mock('../src/renderer/lib/storage', () => ({ readSetting: (_key: string, fallback: unknown) => fallback, saveSetting: vi.fn() }))
vi.mock('../src/renderer/lib/preferences', () => ({ usePreferences: () => ({ iconAnimations: false }) }))
vi.mock('../src/renderer/components/BroadcastDeck', () => ({ default: () => null }))
import CommandDeck from '../src/renderer/components/CommandDeck'

beforeEach(() => { vi.stubGlobal('window', { swarm: {} }); fixture.run = null })
const render = () => renderToStaticMarkup(createElement(CommandDeck, { onAssignments: vi.fn() }))
const run = (status: SwarmRun['status']): SwarmRun => ({ id: 'run-1', prompt: 'Implement search', status, tasks: [], targets: [], summary: '', startedAt: 1 })

describe('compact task composer', () => {
  it('keeps the first task editor available before a run', () => {
    const html = render()
    expect(html).toContain('data-composer-collapsed="false"')
    expect(html).toContain('Task instructions')
    expect(html).not.toContain('Expand &amp; steer')
  })
  it('displays Build by default below the editor with a keyboard hint instead of mode buttons', () => {
    const html = render()
    expect(html.indexOf('data-mission-current-intent="build"')).toBeGreaterThan(html.indexOf('</textarea>'))
    expect(html).toContain('aria-label="Current task mode"')
    expect(html).toContain('Ctrl+Tab to change mode')
    expect(html).toContain('aria-keyshortcuts="Control+Tab Control+Shift+Tab"')
    expect(html).not.toContain('data-mission-intent=')
  })
  it('collapses an active run into a strip with controls and an accessible expansion', () => {
    fixture.run = run('running')
    const html = render()
    expect(html).toContain('data-composer-collapsed="true"')
    expect(html).toContain('Implement search')
    expect(html).toContain('Expand &amp; steer')
    expect(html).toContain('aria-controls="mission-composer-body"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('hidden=""')
  })
  it('leaves approval reachable and restores task creation after completion', () => {
    fixture.run = run('awaiting_approval')
    expect(render()).toContain('Review plan')
    fixture.run = run('completed')
    expect(render()).toContain('data-composer-collapsed="false"')
  })
})
