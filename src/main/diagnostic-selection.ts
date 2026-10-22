import type { ProviderRecord } from '../shared/bridge'
export interface DiagnosticSelection { command?: string; model?: string; providerIds?: string[] | null }
export function diagnosticSelection(value: unknown): DiagnosticSelection | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid diagnostic selection.')
  const selection = value as DiagnosticSelection
  if ((selection.command !== undefined && (typeof selection.command !== 'string' || selection.command.length > 100)) || (selection.model !== undefined && (typeof selection.model !== 'string' || selection.model.length > 500)) || (selection.providerIds !== undefined && selection.providerIds !== null && (!Array.isArray(selection.providerIds) || selection.providerIds.length > 100 || selection.providerIds.some(id => typeof id !== 'string' || id.length > 128)))) throw new Error('Invalid diagnostic selection.')
  return {command:selection.command,model:selection.model,providerIds:selection.providerIds}
}
export function connectionEnvironment(providerId: string | undefined, providers: ProviderRecord[], environment: Record<string,string | undefined>, unseal: (ids: string[]) => Record<string,string>): Record<string,string | undefined> {
  const provider = providers.find(provider => provider.id === providerId)
  return provider?.saved ? {...environment,...unseal([provider.id])} : {...environment}
}
