import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { MediaAsset } from '../shared/bridge'
import { record, text } from './validation'

const MAX_FILE = 20 * 1024 * 1024
const MAX_CACHE = 200 * 1024 * 1024
export function detectImage(bytes: Uint8Array): string {
  const prefix = Buffer.from(bytes.subarray(0, 12))
  if (prefix.subarray(0, 6).toString() === 'GIF89a' || prefix.subarray(0, 6).toString() === 'GIF87a') return 'image/gif'
  if (prefix.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png'
  if (prefix.subarray(0, 4).toString() === 'RIFF' && prefix.subarray(8,12).toString() === 'WEBP') return 'image/webp'
  throw new Error('Only GIF, PNG and WebP images are accepted')
}
export class MediaStore {
  private assets: MediaAsset[] = []
  private queue: Promise<unknown> = Promise.resolve()
  constructor(private directory: string) {}
  async init(): Promise<void> {
    await mkdir(this.directory, { recursive: true })
    try {
      const parsed: unknown = JSON.parse(await readFile(join(this.directory, 'collection.json'), 'utf8'))
      if (!Array.isArray(parsed)) throw new Error('Invalid media index')
      this.assets = parsed.map(value => {
        const asset = record(value)
        const id = text(asset.id, 'asset id', 36)
        if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid asset id')
        const mime = text(asset.mime, 'MIME type', 20)
        if (!['image/gif', 'image/png', 'image/webp'].includes(mime)) throw new Error('Invalid asset type')
        if (!Number.isInteger(asset.size) || Number(asset.size) <= 0 || Number(asset.size) > MAX_FILE) throw new Error('Invalid asset size')
        return { id, name: text(asset.name, 'label', 120), mime, size: Number(asset.size), url: `swarm-media://asset/${id}` }
      })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      // A corrupt index must not brick startup: park it for inspection and
      // start empty. The next successful save writes a fresh collection.json.
      try { await rename(join(this.directory, 'collection.json'), join(this.directory, 'collection.json.corrupt')) } catch (quarantine) { console.warn('media-cache: could not quarantine corrupt index', quarantine) }
      console.warn('media-cache: collection.json was corrupt, started empty')
      this.assets = []
    }
  }
  list(): MediaAsset[] { return this.assets.map(asset => ({ ...asset })) }
  private mutate<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn)
    this.queue = next.catch(() => undefined)
    return next
  }
  private async save(): Promise<void> {
    const path = join(this.directory, 'collection.json')
    await writeFile(`${path}.tmp`, JSON.stringify(this.assets), { mode: 0o600 })
    await rename(`${path}.tmp`, path)
  }
  add(raw: unknown): Promise<MediaAsset> {
    return this.mutate(async () => {
      const input = record(raw), name = text(input.name, 'label', 120)
      if (!(input.bytes instanceof ArrayBuffer) || input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_FILE) throw new Error('Image must be under 20 MB')
      const bytes = new Uint8Array(input.bytes), mime = detectImage(bytes)
      if (mime !== input.mime) throw new Error('Image type does not match its contents')
      if (this.assets.length >= 100 || this.assets.reduce((sum, asset) => sum + asset.size, 0) + bytes.byteLength > MAX_CACHE) throw new Error('Media cache limit reached (100 images / 200 MB)')
      const id = randomUUID(), asset = { id, name, mime, size: bytes.byteLength, url: `swarm-media://asset/${id}` }
      await writeFile(join(this.directory, id), bytes, { mode: 0o600 })
      this.assets.push(asset)
      try { await this.save() } catch (error) { this.assets.pop(); await unlink(join(this.directory, id)); throw error }
      return asset
    })
  }
  rename(raw: unknown): Promise<void> {
    return this.mutate(async () => {
      const input = record(raw), asset = this.assets.find(asset => asset.id === input.id)
      if (!asset) throw new Error('Image not found')
      const previous = asset.name
      asset.name = text(input.name, 'label', 120)
      try { await this.save() } catch (error) { asset.name = previous; throw error }
    })
  }
  remove(raw: unknown): Promise<void> {
    return this.mutate(async () => {
      const input = record(raw), previous = this.assets, asset = this.assets.find(asset => asset.id === input.id)
      if (!asset) throw new Error('Image not found')
      this.assets = this.assets.filter(item => item !== asset)
      try { await this.save() } catch (error) { this.assets = previous; throw error }
      await unlink(join(this.directory, asset.id))
    })
  }
  read(id: string): Promise<{ bytes: Buffer; mime: string }> {
    // Reads share the mutation queue so an index hit can never race an unlink.
    return this.mutate(async () => {
      const asset = this.assets.find(asset => asset.id === id)
      if (!asset) throw new Error('Image not found')
      return { bytes: await readFile(join(this.directory, asset.id)), mime: asset.mime }
    })
  }
}
