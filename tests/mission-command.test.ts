import { describe, expect, it } from 'vitest'
import { missionMention, parseMissionCommand, selectMissionTargets } from '../src/renderer/lib/mission-command'
import type { RunTarget } from '../src/shared/bridge'

const targets: RunTarget[] = [
  {id:'agent-1',name:'Builder One · Codex',harness:'codex'},
  {id:'agent-2',name:'Debugger · Claude',harness:'claude'},
  {id:'window-42',name:'Safari',mention:'safari',windowId:42}
]

describe('global Mission Bar command parsing',() => {
  it('keeps real agent and native application names addressable',() => {
    expect(['Codex','Freebuff','ZCode','Builder One · Codex'].map(missionMention)).toEqual(['codex','freebuff','zcode','builder-one'])
    expect(parseMissionCommand('inspect @builder-one',targets).targetIds).toEqual(['agent-1'])
    expect(parseMissionCommand('inspect @builder-one-codex',targets).targetIds).toEqual(['agent-1'])
    expect(parseMissionCommand('inspect @zcode',[{id:'window-10',name:'ZCode',mention:missionMention('ZCode'),windowId:10}]).targetIds).toEqual(['window-10'])
  })
  it('turns slash intents into explicit strategy instructions',() => {
    expect(parseMissionCommand('/fix repair the broken toolbar',targets)).toMatchObject({intent:'fix',targetIds:[]})
    expect(parseMissionCommand('/fix repair the broken toolbar',targets).prompt).toContain('identify its root cause')
    expect(parseMissionCommand('/REVIEW settings',targets).prompt).toContain('do not modify files')
    expect(parseMissionCommand('/plan',targets).prompt).toBe('')
    expect(parseMissionCommand('/plan',targets).intent).toBe('plan')
  })
  it('accepts clicked task types without requiring or changing slash commands in the brief',() => {
    for (const intent of ['plan','build','fix'] as const) {
      const brief = 'Inspect the toolbar\n  preserve this indentation'
      const parsed = parseMissionCommand(brief,targets,intent)
      expect(parsed.intent).toBe(intent)
      expect(parsed.prompt).toContain(brief)
      expect(parsed.targetIds).toEqual([])
    }
    expect(parseMissionCommand('/plan inspect',targets,'fix').intent).toBe('fix')
    expect(parseMissionCommand('',targets,'plan').prompt).toBe('')
  })
  it('resolves explicit @target pins and removes mention syntax from the brief',() => {
    expect(parseMissionCommand('/build add retries @agent-1',targets)).toMatchObject({prompt:expect.stringContaining('add retries'),intent:'build',targetIds:['agent-1']})
    expect(parseMissionCommand('inspect camera @Safari',targets).targetIds).toEqual(['window-42'])
    expect(parseMissionCommand('inspect camera @safari',targets).targetIds).toEqual(['window-42'])
    expect(parseMissionCommand('inspect camera @agent-1',targets).prompt).toBe('inspect camera')
    expect(parseMissionCommand('@agent-1 and @agent-2 split the fix',targets).targetIds).toEqual(['agent-1','agent-2'])
  })
  it('fails closed when a target pin is unknown',() => {
    expect(() => parseMissionCommand('do work @ghost',targets)).toThrow('No active agent matches @ghost.')
  })
  it('routes an explicitly targeted mission only to selected agents',() => {
    expect(selectMissionTargets(targets,['agent-2'])).toEqual([targets[1]])
    expect(selectMissionTargets(targets,[])).toEqual(targets)
  })
})
