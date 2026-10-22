import type { MediaAsset } from '../../shared/bridge'
interface StoredAsset { id: string; name: string; mime: string; bytes: ArrayBuffer }
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('swarm-media-v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('assets', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('assets', mode), request = action(tx.objectStore('assets'))
    tx.oncomplete = () => { db.close(); resolve(request.result) }
    tx.onerror = () => { db.close(); reject(tx.error) }
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}
const urls = new Map<string, string>()
function toAsset(item: StoredAsset): MediaAsset {
  if (!urls.has(item.id)) urls.set(item.id, URL.createObjectURL(new Blob([item.bytes], { type: item.mime })))
  return { id: item.id, name: item.name, mime: item.mime, size: item.bytes.byteLength, url: urls.get(item.id)! }
}
export const mediaClient = {
  async list(): Promise<MediaAsset[]> { return window.swarm ? window.swarm.media.list() : (await transaction<StoredAsset[]>('readonly', store => store.getAll())).map(toAsset) },
  async add(file: File): Promise<MediaAsset> {
    if (!['image/gif', 'image/png', 'image/webp'].includes(file.type) || file.size === 0 || file.size > 20 * 1024 * 1024) throw new Error('Choose a GIF, PNG or WebP under 20 MB')
    const request = { name: file.name.slice(0,120), mime: file.type, bytes: await file.arrayBuffer() }
    if (window.swarm) return window.swarm.media.add(request)
    const existing = await this.list()
    if (existing.length >= 100 || existing.reduce((sum, asset) => sum + asset.size, 0) + file.size > 200 * 1024 * 1024) throw new Error('Media cache limit reached (100 images / 200 MB)')
    const item = { ...request, id: crypto.randomUUID() }
    await transaction('readwrite', store => store.put(item))
    return toAsset(item)
  },
  async rename(id: string, name: string): Promise<void> {
    if (!name.trim()) throw new Error('A label cannot be empty')
    if (window.swarm) return window.swarm.media.rename({ id, name })
    const item = await transaction<StoredAsset>('readonly', store => store.get(id))
    if (!item) throw new Error('Image not found')
    await transaction('readwrite', store => store.put({ ...item, name }))
  },
  async remove(id: string): Promise<void> {
    if (window.swarm) return window.swarm.media.remove({ id })
    await transaction('readwrite', store => store.delete(id))
    const url = urls.get(id); if (url) URL.revokeObjectURL(url); urls.delete(id)
  }
}
