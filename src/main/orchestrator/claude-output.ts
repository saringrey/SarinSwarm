/** Decode only display text and the final response; never persist raw session metadata or tool arguments. */
export function claudeMessage(line: string): { output: string; result?: string; error?: string; rateLimited?: boolean; usedTools?: boolean } {
  const message = JSON.parse(line)
  if (!message || typeof message !== 'object') throw new Error('Claude returned an invalid stream message.')
  if (message.type === 'system' && message.subtype === 'init') return { output: 'Claude session started.\n' }
  if (message.type === 'system' && message.subtype === 'permission_denied') return { output: 'Claude needs permission for a tool; unattended permission requests are denied.\n' }
  if (message.type === 'assistant' && Array.isArray(message.message?.content)) {
    return { ...(message.error === 'rate_limit' ? { rateLimited: true } : {}),
      ...(message.message.content.some((block: { type?: string }) => block?.type === 'tool_use') ? { usedTools: true } : {}),
      output: message.message.content.map((block: { type?: string; text?: string; name?: string }) =>
      block?.type === 'text' && typeof block.text === 'string' ? block.text + '\n' :
      block?.type === 'tool_use' && typeof block.name === 'string' ? `[Tool: ${block.name}]\n` : ''
    ).join('') }
  }
  if (message.type === 'result') {
    const result = typeof message.result === 'string' ? message.result : ''
    const denied = Array.isArray(message.permission_denials) && message.permission_denials.length > 0
    const error = denied ? 'Claude could not complete unattended work because tool permission was denied. Review its CLI permissions and retry.' :
      message.is_error ? result || 'Claude failed without a final response. Check its account, model and CLI settings.' :
      !result.trim() ? 'Claude finished without a final response.' : undefined
    return { ...(denied ? { rateLimited: false } : {}), output: error ? result + '\n' : '', result, error }
  }
  return { output: '' }
}
