import { describe, expect, it } from 'vitest'
import { claudeMessage } from '../src/main/orchestrator/claude-output'
import { runnerArguments } from '../src/main/orchestrator'

describe('Claude unattended execution', () => {
  it('streams progress and denies unanswered prompts while preserving permission modes', () => {
    for (const readOnly of [true, false]) {
      const { args } = runnerArguments('claude', 'the brief', readOnly)
      expect(args).toContain('stream-json')
      expect(args).toContain('--verbose')
      expect(args[args.indexOf('--permission-prompts') + 1]).toBe('none')
      expect(args[args.indexOf('--permission-mode') + 1]).toBe(readOnly ? 'plan' : 'acceptEdits')
      expect(args.at(-1)).toBe('the brief')
      expect(args).not.toContain('--dangerously-skip-permissions')
    }
  })
  it('exposes text and tool names without raw account metadata or tool arguments', () => {
    expect(claudeMessage(JSON.stringify({type:'system',subtype:'init',apiKeySource:'private-metadata'}))).toEqual({output:'Claude session started.\n'})
    const message = claudeMessage(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:'Inspecting the file.'},{type:'tool_use',name:'Read',input:{path:'/private-path',token:'secret'}}]}}))
    expect(message.output).toBe('Inspecting the file.\n[Tool: Read]\n')
    expect(message.usedTools).toBe(true)
    expect(claudeMessage(JSON.stringify({type:'user',message:{content:[{type:'tool_result',content:'secret raw tool result'}]}}))).toEqual({output:''})
  })
  it('distinguishes structured rate limits from ordinary assistant text', () => {
    const message = {type:'assistant',message:{content:[{type:'text',text:'rate_limit'}]}}
    expect(claudeMessage(JSON.stringify(message)).rateLimited).toBeUndefined()
    expect(claudeMessage(JSON.stringify({...message,error:'rate_limit'})).rateLimited).toBe(true)
    expect(claudeMessage(JSON.stringify({...message,error:'authentication_failed'})).rateLimited).toBeUndefined()
  })
  it('returns final text separately from live progress for plan and result validation', () => {
    const result = '{"tasks":[]}'
    expect(claudeMessage(JSON.stringify({type:'result',subtype:'success',result}))).toEqual({output:'',result,error:undefined})
  })
  it('fails on a denied tool, CLI error or missing final text even with a successful exit code', () => {
    expect(claudeMessage(JSON.stringify({type:'result',result:'Claimed success',permission_denials:[{tool_name:'Bash'}]})).error).toContain('permission was denied')
    expect(claudeMessage(JSON.stringify({type:'result',is_error:true,result:'Model unavailable'})).error).toBe('Model unavailable')
    expect(claudeMessage(JSON.stringify({type:'result',result:''})).error).toContain('without a final response')
    expect(() => claudeMessage('malformed')).toThrow()
    expect(() => claudeMessage('null')).toThrow()
  })
})
