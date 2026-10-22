import { relative, isAbsolute } from 'node:path'
export class WorkspaceMutations {
  private pending: Promise<unknown> = Promise.resolve()
  run<T>(action: () => Promise<T> | T): Promise<T> {
    const next = this.pending.then(action)
    this.pending = next.catch(() => undefined)
    return next
  }
}
export function overlappingProjects(a: string,b: string): boolean {
  const contains = (parent: string,child: string) => {const path = relative(parent,child);return path === '' || (!path.startsWith('..') && !isAbsolute(path))}
  return contains(a,b) || contains(b,a)
}
