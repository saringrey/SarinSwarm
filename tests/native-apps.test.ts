import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NativeApps } from '../src/main/native-apps'

const homes: string[] = []
async function fixture(): Promise<{ home: string; applications: string; other: string }> {
  const home = await mkdtemp(join(tmpdir(), 'swarm-native-apps-'))
  homes.push(home)
  const applications = join(home, 'Applications')
  const other = join(home, 'Other')
  await mkdir(applications)
  await mkdir(other)
  return { home, applications, other }
}
async function bundle(path: string): Promise<void> {
  await mkdir(join(path, 'Contents'), { recursive: true })
  await writeFile(join(path, 'Contents', 'Info.plist'), 'fixture')
}
afterEach(async () => { await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true }))) })

describe('macOS app launcher', () => {
  it('finds Freebuff, ZCode, and other installed apps without duplicate paths', async () => {
    const { home, applications } = await fixture()
    await Promise.all(['Freebuff', 'ZCode', 'Nova'].map(name => bundle(join(applications, `${name}.app`))))
    const apps = new NativeApps({ userData: home, roots: [applications], platform: 'darwin' })
    const list = await apps.list()
    expect(list.map(item => item.name)).toEqual(['Freebuff', 'ZCode', 'Nova'])
    expect(list.find(item => item.name === 'Freebuff')).toMatchObject({ id: 'com.freebuff.desktop', installed: true })
    expect(list.find(item => item.name === 'ZCode')).toMatchObject({ id: 'dev.zcode.app', installed: true })
  })

  it('persists a user-picked bundle and reports when it moves', async () => {
    const { home, applications, other } = await fixture()
    const path = join(other, 'My Agent.app')
    await bundle(path)
    const apps = new NativeApps({ userData: home, roots: [applications], platform: 'darwin' })
    const picked = await apps.add(path)
    expect(picked).toMatchObject({ name: 'My Agent', source: 'added', installed: true })
    const reopened = new NativeApps({ userData: home, roots: [applications], platform: 'darwin' })
    expect((await reopened.list()).find(item => item.id === picked.id)).toMatchObject({ installed: true })
    await rm(path, { recursive: true })
    expect((await reopened.list()).find(item => item.id === picked.id)).toMatchObject({ installed: false })
    await expect(reopened.open(picked.id)).rejects.toThrow(/moved or removed/i)
    const moved = join(other, 'Moved', 'My Agent.app')
    await bundle(moved)
    const replacement = await reopened.add(moved, picked.id)
    expect((await reopened.list()).some(item => item.id === picked.id)).toBe(false)
    expect((await reopened.list()).find(item => item.id === replacement.id)).toMatchObject({ installed: true })
  })

  it('rejects non-app paths and launches only a validated catalog entry', async () => {
    const { home, applications, other } = await fixture()
    const path = join(applications, 'Freebuff.app')
    await bundle(path)
    const launch = vi.fn(async (_path: string) => undefined)
    const apps = new NativeApps({ userData: home, roots: [applications], platform: 'darwin', launch })
    await expect(apps.add(other)).rejects.toThrow(/application bundle/i)
    await expect(apps.open(other)).rejects.toThrow(/not in the app list/i)
    expect(await apps.open('com.freebuff.desktop')).toMatchObject({path:await realpath(path),name:'Freebuff'})
    expect(launch).toHaveBeenCalledExactlyOnceWith(await realpath(path),false)
    await apps.open('com.freebuff.desktop',true)
    expect(launch).toHaveBeenLastCalledWith(await realpath(path),true)
    await expect(apps.open('com.freebuff.desktop','yes' as unknown as boolean)).rejects.toThrow(/launch mode/i)
    expect(launch).toHaveBeenCalledTimes(2)
  })

  it('makes macOS app actions unavailable on other platforms', async () => {
    const { home, applications } = await fixture()
    const apps = new NativeApps({ userData: home, roots: [applications], platform: 'linux' })
    expect(await apps.list()).toEqual([])
    await expect(apps.add('/Applications/Freebuff.app')).rejects.toThrow(/macOS/i)
    await expect(apps.open('com.freebuff.desktop')).rejects.toThrow(/macOS/i)
  })
})
