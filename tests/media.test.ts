import { afterEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MediaStore, detectImage } from '../src/main/media-store'

const directories: string[] = []
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))) })
const gif = Uint8Array.from(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'))
async function create() { const dir = await mkdtemp(join(tmpdir(), 'swarm-media-test-')); directories.push(dir); const store = new MediaStore(dir); await store.init(); return { dir, store } }
describe('local media cache', () => {
  it('detects allowed image headers and rejects executable content', () => {
    expect(detectImage(gif)).toBe('image/gif')
    expect(detectImage(Uint8Array.from([137,80,78,71,13,10,26,10]))).toBe('image/png')
    expect(detectImage(Uint8Array.from(Buffer.from('RIFFxxxxWEBP')))).toBe('image/webp')
    expect(() => detectImage(Uint8Array.from(Buffer.from('<script>')))).toThrow()
  })
  it('persists uploads and editable labels across store instances', async () => {
    const { dir, store } = await create()
    const asset = await store.add({ name: 'test.gif', mime: 'image/gif', bytes: gif.buffer })
    await store.rename({ id: asset.id, name: 'A quiet pixel' })
    const reopened = new MediaStore(dir); await reopened.init()
    expect(reopened.list()[0].name).toBe('A quiet pixel')
    expect((await reopened.read(asset.id)).bytes).toEqual(Buffer.from(gif))
    await reopened.remove({ id: asset.id }); expect(reopened.list()).toEqual([])
  })
  it('rejects mismatched types, oversized files and path traversal', async () => {
    const { store } = await create()
    await expect(store.add({ name: 'x.png', mime: 'image/png', bytes: gif.buffer })).rejects.toThrow('type')
    await expect(store.add({ name: 'x.gif', mime: 'image/gif', bytes: new ArrayBuffer(21 * 1024 * 1024) })).rejects.toThrow('20 MB')
    await expect(store.read('../../package.json')).rejects.toThrow('not found')
    await expect(store.rename({ id: 'missing', name: 'x' })).rejects.toThrow()
  })
  it('serializes simultaneous uploads without losing the cache index', async () => {
    const { dir, store } = await create()
    await Promise.all(Array.from({ length: 8 }, (_, i) => store.add({ name: `${i}.gif`, mime: 'image/gif', bytes: gif.buffer })))
    const reopened = new MediaStore(dir); await reopened.init(); expect(reopened.list()).toHaveLength(8)
  })
  it('quarantines a corrupt index and keeps the cache usable', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'swarm-media-corrupt-')); directories.push(dir)
    await writeFile(join(dir, 'collection.json'), '{not valid json', 'utf8')
    const store = new MediaStore(dir)
    await expect(store.init()).resolves.toBeUndefined()
    expect(store.list()).toEqual([])
    await expect(readFile(join(dir, 'collection.json.corrupt'), 'utf8')).resolves.toBe('{not valid json')
    // The store keeps working after quarantine and persists a fresh index.
    await store.add({ name: 'recovered.gif', mime: 'image/gif', bytes: gif.buffer })
    const reopened = new MediaStore(dir); await reopened.init()
    expect(reopened.list().map(asset => asset.name)).toEqual(['recovered.gif'])
  })
  it('quarantines a well-formed index with invalid shape', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'swarm-media-shape-')); directories.push(dir)
    await writeFile(join(dir, 'collection.json'), '{"not":"an array"}', 'utf8')
    const store = new MediaStore(dir)
    await expect(store.init()).resolves.toBeUndefined()
    expect(store.list()).toEqual([])
    expect(existsSync(join(dir, 'collection.json.corrupt'))).toBe(true)
  })
  it('serializes reads with removals so a read never lands on an unlinked file', async () => {
    const { store } = await create()
    const asset = await store.add({ name: 'race.gif', mime: 'image/gif', bytes: gif.buffer })
    // Removal was requested first, so a read issued after it must not observe
    // the asset — neither from the index nor as a raw ENOENT from the disk.
    const removed = store.remove({ id: asset.id })
    const readBack = store.read(asset.id)
    await removed
    await expect(readBack).rejects.toThrow('Image not found')
  })
})
