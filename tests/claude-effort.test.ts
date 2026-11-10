import { describe, it, expect } from 'vitest'
import { claudeEnvironment } from '../src/main/orchestrator'
import { effortFor, isEffortChoice, coordinatorModels } from '../src/shared/orchestrator-options'

describe('Claude effort policy', () => {
  it('auto keeps scouts cheap and saves extra high for long unattended work', () => {
    expect(effortFor('auto', 'scout')).toBe('low')
    expect(effortFor('auto', 'plan')).toBe('high')
    expect(effortFor('auto', 'reviewer')).toBe('high')
    expect(effortFor('auto', 'builder')).toBe('xhigh')
    expect(effortFor('auto', 'integrate')).toBe('xhigh')
    expect(effortFor(undefined, 'debugger')).toBe('xhigh')
  })
  it('an explicit level applies everywhere and default sends nothing', () => {
    expect(effortFor('medium', 'builder')).toBe('medium')
    expect(effortFor('default', 'builder')).toBeUndefined()
  })
  it('validates saved choices', () => {
    expect(['auto', 'default', 'low', 'xhigh', 'max'].every(isEffortChoice)).toBe(true)
    expect(isEffortChoice('ultra')).toBe(false)
    expect(isEffortChoice(undefined)).toBe(false)
  })
  it('lists the fable alias for Claude coordinators', () => {
    expect(coordinatorModels('claude', [])[1]).toEqual({ value: 'fable', label: 'Claude Fable (latest)' })
  })
})

describe('claudeEnvironment', () => {
  it('only touches Claude Code agents', () => {
    expect(claudeEnvironment('codex', 'xhigh', 'builder', {})).toEqual({})
  })
  it('sets effort and room for 128K replies on long builds', () => {
    expect(claudeEnvironment('claude', 'auto', 'builder', {})).toEqual({ CLAUDE_CODE_EFFORT_LEVEL: 'xhigh', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '128000' })
    expect(claudeEnvironment('claude', 'auto', 'scout', {})).toEqual({ CLAUDE_CODE_EFFORT_LEVEL: 'low' })
  })
  it('respects values the person exported unless they picked a level in the app', () => {
    const inherited = { CLAUDE_CODE_EFFORT_LEVEL: 'medium', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '64000' }
    expect(claudeEnvironment('claude', 'auto', 'builder', inherited)).toEqual({})
    expect(claudeEnvironment('claude', 'max', 'builder', inherited)).toEqual({ CLAUDE_CODE_EFFORT_LEVEL: 'max' })
    expect(claudeEnvironment('claude', 'default', 'builder', {})).toEqual({})
  })
})
