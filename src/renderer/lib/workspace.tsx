import { createContext, useContext } from 'react'

/** Whether a message is news or a failure. A failure is announced assertively. */
export type Tone = 'info' | 'error'

export interface WorkspaceContextValue {
  directory: string
  /** `error` asks the shell to announce the message as an alert rather than as status. */
  notify(message: string, tone?: Tone): void
}
export const WorkspaceContext = createContext<WorkspaceContextValue>({ directory: '', notify: () => undefined })
export function useWorkspace(): WorkspaceContextValue { return useContext(WorkspaceContext) }
