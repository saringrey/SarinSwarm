import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { app, desktopCapturer, nativeImage, shell, systemPreferences, type NativeImage } from 'electron'
import { join } from 'node:path'
import { contentInsets, darkInsets, hasInsets, transparentInsets } from '../shared/pointer-mapping'
import type { NativeInput, NativePermissions, NativeWindow, NativeSize, NativeMenuItem, NativeCaret } from '../shared/bridge'

export function validateNativeInput(raw: unknown): NativeInput {
  const input = raw as NativeInput
  if (!input || !Number.isInteger(input.windowId) || input.windowId < 1 || !['pointer','scroll','key','text','menu'].includes(input.kind)) throw new Error('Invalid window input')
  for (const axis of ['x','y'] as const) if (input[axis] !== undefined && (!Number.isFinite(input[axis]) || input[axis]! < 0 || input[axis]! > 1)) throw new Error('Invalid pointer position')
  if (input.kind === 'pointer' && (input.x === undefined || input.y === undefined || !['down','up','move'].includes(input.phase ?? ''))) throw new Error('Invalid pointer event')
  if (input.button !== undefined && (!Number.isInteger(input.button) || ![-1,0,1,2].includes(input.button) || (input.kind === 'pointer' && input.phase !== 'move' && input.button < 0))) throw new Error('Invalid mouse button')
  if (input.text !== undefined && (typeof input.text !== 'string' || input.text.length > 8192 || input.text.includes('\0'))) throw new Error('Invalid text input')
  if (input.key !== undefined && (typeof input.key !== 'string' || input.key.length > 30)) throw new Error('Invalid key')
  if (input.code !== undefined && (typeof input.code !== 'string' || !/^[A-Za-z0-9]{0,30}$/.test(input.code))) throw new Error('Invalid key')
  if (input.modifiers !== undefined && (!Array.isArray(input.modifiers) || input.modifiers.some(value => !['meta','ctrl','alt','shift'].includes(value)))) throw new Error('Invalid modifiers')
  for (const axis of ['deltaX','deltaY'] as const) if (input[axis] !== undefined && (!Number.isFinite(input[axis]) || Math.abs(input[axis]!) > 2000)) throw new Error('Invalid scroll event')
  if (input.kind === 'menu' && (!Array.isArray(input.path) || input.path.length < 1 || input.path.length > 12 || input.path.some(index => !Number.isInteger(index) || index < 0 || index > 2000) || typeof input.text !== 'string' || !input.text.length)) throw new Error('Invalid app menu action')
  return input
}

function coalescable(input: NativeInput): boolean { return input.kind === 'scroll' || (input.kind === 'pointer' && input.phase === 'move') }
function sameModifiers(a: NativeInput, b: NativeInput): boolean { return [...a.modifiers ?? []].sort().join() === [...b.modifiers ?? []].sort().join() }
function mergeable(waiting: NativeInput, input: NativeInput): boolean {
  return waiting.kind === input.kind && sameModifiers(waiting, input) && (input.kind === 'scroll' || (waiting.button ?? -1) === (input.button ?? -1))
}
function merge(waiting: NativeInput, input: NativeInput): NativeInput {
  if (input.kind !== 'scroll') return input
  const add = (axis: 'deltaX'|'deltaY') => Math.max(-2000, Math.min(2000, (waiting[axis] ?? 0) + (input[axis] ?? 0)))
  return { ...input, deltaX: add('deltaX'), deltaY: add('deltaY') }
}

/** native/SwarmControl.swift on macOS, native/swarm-control-win.c on Windows; same line protocol. */
export function helperName(platform: string = process.platform): string { return platform === 'win32' ? 'swarm-control.exe' : 'swarm-control' }

/** Where the packaged helpers live: next to the app's resources, or in the checkout while developing. */
function nativeFile(name: string): string { return app.isPackaged ? join(process.resourcesPath, 'native', name) : join(import.meta.dirname, '../../build/native', name) }

/**
 * Stops macOS drawing the pointer into captured windows (native/capture-pointer.m). Without it a
 * mirrored app shows a second pointer under the real one. Call once, before the first capture.
 */
export function keepPointerOutOfCaptures(): void {
  if (process.platform !== 'darwin') return
  try { process.dlopen({ exports: {} }, nativeFile('capture-pointer.node')) }
  catch (error) { console.warn('Mirrored apps will show a second pointer:', error instanceof Error ? error.message : error) }
}

export class NativeControl {
  private child?: ChildProcessWithoutNullStreams
  private sequence = 0
  private pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>()
  private allowed = new Map<number,number>()
  private owners = new Map<number,string>()
  private manualButtons = new Map<number,Set<number>>()
  private held = new Map<string,Map<string,NativeInput>>()
  private selected?: string
  private start(): ChildProcessWithoutNullStreams {
    if (process.platform !== 'darwin' && process.platform !== 'win32') throw new Error('Native app control requires macOS or Windows.')
    if (this.child) return this.child
    const binary = nativeFile(helperName())
    const child = spawn(binary, [], { stdio: ['pipe','pipe','pipe'] })
    this.child = child
    createInterface({ input: child.stdout }).on('line', line => {
      try {
        const response = JSON.parse(line)
        const pending = this.pending.get(response.requestId)
        if (!pending) return
        clearTimeout(pending.timer); this.pending.delete(response.requestId)
        response.error ? pending.reject(new Error(response.error)) : pending.resolve(response.result)
      } catch { /* A malformed helper response never reaches the renderer. */ }
    })
    const stopped = () => { if (this.child === child) this.stop('Native app control stopped.') }
    child.on('error', stopped); child.on('exit', stopped)
    child.stdin.on('error', () => undefined)
    if (process.env.SWARM_NATIVE_DEBUG === '1') child.stderr.on('data',chunk=>console.debug(String(chunk).slice(0,8192)))
    else child.stderr.resume()
    return child
  }
  private stop(reason: string): void {
    const child = this.child
    this.child = undefined
    child?.kill()
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error(reason)) }
    this.pending.clear()
  }
  private request<T>(request: object): Promise<T> {
    const child = this.start(), requestId = ++this.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop('Native app control timed out.'), 10000)
      this.pending.set(requestId, { resolve: value => resolve(value as T), reject, timer })
      child.stdin.write(`${JSON.stringify({ ...request, requestId })}\n`)
    })
  }
  async icon(path: string): Promise<string> { return this.request({mode:'icon',path}) }
  private static readonly enumerationTtlMs = 1500
  private metadataCache?: { at: number; value: (NativeWindow & { width: number; height: number })[] }
  private sourceCache = new Map<string, { at: number; value: Awaited<ReturnType<typeof desktopCapturer.getSources>> }>()
  private async windowMetadata(): Promise<(NativeWindow & { width: number; height: number })[]> {
    const cached = this.metadataCache
    if (cached && Date.now() - cached.at < NativeControl.enumerationTtlMs) return cached.value
    const value = await this.request<(NativeWindow & { width: number; height: number })[]>({ mode: 'windows' })
    this.metadataCache = { at: Date.now(), value }
    return value
  }
  private async windowSources(options: Parameters<typeof desktopCapturer.getSources>[0]): Promise<Awaited<ReturnType<typeof desktopCapturer.getSources>>> {
    const key = JSON.stringify(options)
    const cached = this.sourceCache.get(key)
    if (cached && Date.now() - cached.at < NativeControl.enumerationTtlMs) return cached.value
    let value: Awaited<ReturnType<typeof desktopCapturer.getSources>>
    try { value = await desktopCapturer.getSources(options) }
    catch (error) {
      // macOS refuses window capture outright when Screen Recording is off,
      // and Electron reports it only as "Failed to get sources".
      if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') throw new Error(await this.signed() ? NativeControl.screenRecordingMessage : NativeControl.unsignedMessage)
      throw error
    }
    this.sourceCache.set(key, { at: Date.now(), value })
    return value
  }
  static readonly screenRecordingMessage = "Screen Recording is off for SarinSwarm. Turn it on in System Settings → Privacy & Security → Screen & System Audio Recording, then quit and reopen the app."
  static readonly unsignedMessage = "This copy of SarinSwarm is not fully signed, so macOS does not apply its Screen Recording or Accessibility permission. Install a finished build again (npm run package, then npm run install:mac)."
  /**
   * macOS keys privacy grants to the app's signature. A copy taken before signing finished still
   * opens, but macOS treats it as an unknown app: the toggles in System Settings show on and do
   * nothing. Saying so beats sending the user to flip them again.
   */
  private signature?: Promise<boolean>
  private signed(): Promise<boolean> {
    if (process.platform !== 'darwin' || !app.isPackaged) return Promise.resolve(true)
    return this.signature ??= import('node:child_process').then(({ execFile }) => new Promise<boolean>(resolve => {
      execFile('/usr/bin/codesign', ['-dv', '--verbose=2', join(process.execPath, '../../..')], { timeout: 10_000 }, (_error, _stdout, stderr) => resolve(!/TeamIdentifier=not set|not signed at all/.test(String(stderr))))
    })).catch(() => true)
  }
  async permissions(): Promise<NativePermissions> {
    // Windows has no capture or input permission to grant; elevated apps are refused per input instead.
    if (process.platform === 'win32') return { screen: 'granted', accessibility: true }
    if (process.platform !== 'darwin') return { screen: 'unavailable', accessibility: false }
    const result = await this.request<{ accessibility: boolean }>({ mode: 'permissions' })
    return { screen: systemPreferences.getMediaAccessStatus('screen'), accessibility: result.accessibility, signed: await this.signed() }
  }
  async windows(): Promise<NativeWindow[]> {
    const [metadata, sources] = await Promise.all([this.windowMetadata(), this.windowSources({ types: ['window'], fetchWindowIcons: true, thumbnailSize: { width: 156, height: 96 } })])
    const windows = sources.flatMap(source => {
      const windowId = Number(source.id.split(':')[1])
      const info = metadata.find(item => item.windowId === windowId)
      if (!info || info.pid === process.pid || info.appName === "SarinSwarm" || info.appName === 'Electron') return []
      return [{ ...info, id: source.id, title: source.name, icon: source.appIcon?.toDataURL(), preview: source.thumbnail.isEmpty() ? undefined : source.thumbnail.toDataURL() }]
    })
    return windows
  }
  async prepare(id: string): Promise<void> {
    if (typeof id !== 'string') throw new Error('Invalid window source.')
    const [metadata,sources] = await Promise.all([this.windowMetadata(),this.windowSources({types:['window'],thumbnailSize:{width:0,height:0}})])
    const selected = sources.find(item => item.id === id)
    const info = selected && metadata.find(item => item.windowId === Number(selected.id.split(':')[1]))
    if (!selected || !info || info.pid === process.pid) throw new Error('This window is no longer available.')
    const previous=this.allowed.get(info.windowId)
    if(previous!==undefined&&previous!==info.pid)throw new Error('This window identity changed. Relaunch Swarm before choosing the replacement.')
    this.allowed.set(info.windowId,info.pid); this.selected = id
  }
  async takeSource() {
    const id = this.selected; this.selected = undefined
    if (!id) return undefined
    return (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })).find(item => item.id === id)
  }
  hasSelection(): boolean { return Boolean(this.selected) }
  resource(windowId: number): string {
    if (!Number.isInteger(windowId) || !this.allowed.has(windowId)) throw new Error('Select this window before controlling it.')
    return `native-app:${this.allowed.get(windowId)}`
  }
  claim(windowId: number, owner: string): void {
    this.resource(windowId)
    if (typeof owner !== 'string' || !owner || owner.length > 200) throw new Error('Invalid native app owner.')
    const pid = this.allowed.get(windowId)!
    const current = this.owners.get(pid)
    if (current && current !== owner) throw new Error('This app is already controlled by another task.')
    if ([...this.manualButtons].some(([id,buttons])=>this.allowed.get(id)===pid&&buttons.size)) throw new Error('Finish the manual drag before assigning this app to an agent.')
    this.owners.set(pid,owner)
  }
  async release(owner: string): Promise<void> {
    for (const [key,input] of this.held.get(owner)??[]) {
      try { await this.input({...input,phase:'up'},undefined,owner) }
      catch(error) {
        const windows=await this.request<NativeWindow[]>({mode:'windows'})
        if(windows.some(window=>window.windowId===input.windowId&&window.pid===this.allowed.get(input.windowId))) throw error
        this.held.get(owner)?.delete(key)
      }
    }
    this.held.delete(owner)
    for (const [pid,current] of this.owners) if (current === owner) this.owners.delete(pid)
  }
  private checkOwner(windowId: number, owner?: string): void {
    const current = this.owners.get(this.allowed.get(windowId)!)
    if(owner&&current!==owner)throw new Error('This task does not own the app.')
    if (current && current !== owner) throw new Error('An agent owns this app. Stop its task before using manual controls.')
  }
  async input(raw: unknown, returnPid?: number, owner?: string): Promise<void> {
    const input = validateNativeInput(raw)
    if (!this.allowed.has(input.windowId)) throw new Error('Select this window before controlling it.')
    this.checkOwner(input.windowId,owner)
    const button=input.button??0
    const key=`${input.windowId}:${button}`
    if (!owner&&input.kind==='pointer'&&input.phase==='down') {
      const buttons=this.manualButtons.get(input.windowId)??new Set<number>()
      buttons.add(button);this.manualButtons.set(input.windowId,buttons)
    }
    if(owner&&input.kind==='pointer'&&(input.phase==='down'||(input.phase==='move'&&this.held.get(owner)?.has(key)))) {
      const buttons=this.held.get(owner)??new Map<string,NativeInput>()
      buttons.set(key,input);this.held.set(owner,buttons)
    }
    if (!owner && coalescable(input)) return this.coalesce(input, returnPid)
    this.flush(input.windowId)
    await this.dispatch(input, returnPid)
    // Failed dispatch may already have reached the app; keep the lease until a confirmed up.
    if(input.kind==='pointer'&&input.phase==='up') {
      if(owner)this.held.get(owner)?.delete(key)
      else this.manualButtons.get(input.windowId)?.delete(button)
    }
  }
  private dispatch(input: NativeInput, returnPid?: number): Promise<void> {
    return this.request({ ...input, mode: 'input', returnPid, expectedPid:this.allowed.get(input.windowId) })
  }
  // A trackpad sends pointer moves and scrolls faster than the helper posts them. Each window keeps
  // at most one in flight and one waiting: a newer move replaces the waiting one and scrolls add up,
  // so the app follows the pointer as it is now instead of replaying a backlog.
  private lanes = new Map<number,{ inFlight: number; next?: { input: NativeInput; returnPid?: number; waiters: { resolve(): void; reject(error: Error): void }[] } }>()
  private coalesce(input: NativeInput, returnPid?: number): Promise<void> {
    const lane = this.lanes.get(input.windowId) ?? { inFlight: 0 }
    this.lanes.set(input.windowId, lane)
    const next = lane.next
    if (next && mergeable(next.input, input)) {
      next.input = merge(next.input, input); next.returnPid = returnPid
      return new Promise((resolve, reject) => next.waiters.push({ resolve, reject }))
    }
    if (next) this.flush(input.windowId)
    if (!lane.inFlight) return this.send(input, returnPid)
    return new Promise((resolve, reject) => { lane.next = { input, returnPid, waiters: [{ resolve, reject }] } })
  }
  private send(input: NativeInput, returnPid?: number): Promise<void> {
    const lane = this.lanes.get(input.windowId) ?? { inFlight: 0 }
    this.lanes.set(input.windowId, lane)
    lane.inFlight++
    const done = this.dispatch(input, returnPid)
    const settled = () => {
      lane.inFlight--
      if (lane.inFlight || this.lanes.get(input.windowId) !== lane) return
      if (lane.next) this.flush(input.windowId)
      else this.lanes.delete(input.windowId)
    }
    done.then(settled, settled)
    return done
  }
  /** Sends a waiting move or scroll now, so a click, key or release lands after it. */
  private flush(windowId: number): void {
    const next = this.lanes.get(windowId)?.next
    if (!next) return
    this.lanes.get(windowId)!.next = undefined
    this.send(next.input, next.returnPid).then(() => next.waiters.forEach(waiter => waiter.resolve()), error => next.waiters.forEach(waiter => waiter.reject(error)))
  }
  async menu(windowId: number, returnPid?: number): Promise<NativeMenuItem[]> {
    if (!Number.isInteger(windowId) || !this.allowed.has(windowId)) throw new Error('Select this window before using its menu.')
    this.checkOwner(windowId)
    return this.request({windowId,mode:'menu',returnPid,expectedPid:this.allowed.get(windowId)})
  }
  async caret(windowId: number): Promise<NativeCaret> {
    if (!Number.isInteger(windowId) || !this.allowed.has(windowId)) throw new Error('Select this window before reading its caret.')
    return this.request({windowId,mode:'caret',expectedPid:this.allowed.get(windowId)})
  }
  async resize(raw: unknown): Promise<void> {
    const size = raw as NativeSize
    if (!size || !Number.isInteger(size.windowId) || !this.allowed.has(size.windowId) || ![size.width,size.height].every(value => Number.isInteger(value) && value >= 128 && value <= 8192)) throw new Error('Invalid native window size.')
    const docked = size.x !== undefined || size.y !== undefined
    if (docked && ![size.x,size.y].every(value => Number.isInteger(value) && Math.abs(value!) <= 100_000)) throw new Error('Invalid native window position.')
    if (size.fit !== undefined && typeof size.fit !== 'boolean') throw new Error('Invalid native window size.')
    this.checkOwner(size.windowId)
    await this.request({windowId:size.windowId,width:size.width,height:size.height,...(docked ? {x:size.x,y:size.y,fit:size.fit !== false} : {}),mode:'resize',expectedPid:this.allowed.get(size.windowId)})
    this.metadataCache = undefined
  }
  /** Puts a mirrored window back where it was before its pane resized or moved it. */
  async restore(windowId: number): Promise<void> {
    if (!Number.isInteger(windowId) || !this.allowed.has(windowId)) return
    await this.request({windowId,mode:'restore',expectedPid:this.allowed.get(windowId)}).catch(() => undefined)
    this.metadataCache = undefined
  }
  async screenshot(windowId: number): Promise<Buffer> {
    this.resource(windowId)
    const metadata = await this.request<NativeWindow[]>({mode:'windows'})
    if (!metadata.some(window => window.windowId === windowId && window.pid === this.allowed.get(windowId))) throw new Error('This app window has closed. Choose another window.')
    const source = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1440, height: 1000 } })).find(item => Number(item.id.split(':')[1]) === windowId)
    if (!source || source.thumbnail.isEmpty()) throw new Error('Window capture is unavailable. Check Screen Recording permission.')
    return (await this.cropToContent(source.thumbnail, windowId)).toPNG()
  }
  private async cropToContent(image: NativeImage, windowId: number): Promise<NativeImage> {
    try {
      const { width, height } = image.getSize()
      if (width < 4 || height < 4) return image
      const bitmap = image.toBitmap()
      const scale = this.bitmapScale(bitmap.length, width, height)
      if (!scale) return image
      const scanWidth = Math.min(256, width)
      const scan = scanWidth < width ? image.resize({ width: scanWidth, quality: 'good' }) : image
      const scanSize = scan.getSize()
      const scanPixels = scan.toBitmap()
      const scanScale = this.bitmapScale(scanPixels.length, scanSize.width, scanSize.height)
      if (!scanScale) return image
      const scanFrame = { width: scanSize.width * scanScale, height: scanSize.height * scanScale }
      const transparent = transparentInsets(scanPixels, scanFrame.width, scanFrame.height)
      const dark = darkInsets(scanPixels, scanFrame.width, scanFrame.height)
      if (!hasInsets(transparent) && !hasInsets(dark)) return image
      const bounds = (await this.windowMetadata()).find(item => item.windowId === windowId)
      const insets = contentInsets(scanFrame, bounds?.width && bounds.height ? { width: bounds.width, height: bounds.height } : undefined, transparent, dark)
      if (!hasInsets(insets)) return image
      const factor = (width * scale) / scanFrame.width
      const left = Math.round(insets.left * factor), top = Math.round(insets.top * factor)
      const cropWidth = width * scale - left - Math.round(insets.right * factor), cropHeight = height * scale - top - Math.round(insets.bottom * factor)
      if (cropWidth < 2 || cropHeight < 2) return image
      const stride = width * scale * 4, bytes = Buffer.allocUnsafe(cropWidth * cropHeight * 4)
      for (let row = 0; row < cropHeight; row++) bitmap.copy(bytes, row * cropWidth * 4, (top + row) * stride + left * 4, (top + row) * stride + left * 4 + cropWidth * 4)
      return nativeImage.createFromBitmap(bytes, { width: cropWidth, height: cropHeight, scaleFactor: scale })
    } catch { return image }
  }
  private bitmapScale(length: number, width: number, height: number): number | undefined {
    if (!width || !height) return undefined
    const scale = Math.max(1, Math.round(Math.sqrt(length / 4 / (width * height))))
    return scale * scale * 4 * width * height === length ? scale : undefined
  }
  async settings(kind: string): Promise<void> {
    if (!['screen','accessibility'].includes(kind)) throw new Error('Invalid permission')
    if (process.platform !== 'darwin') return
    // Asking macOS is what puts this app in the list that pane shows; without it there is nothing to switch on.
    if (kind === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true)
    else if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => undefined)
    await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${kind === 'screen' ? 'Privacy_ScreenCapture' : 'Privacy_Accessibility'}`)
  }
  /**
   * macOS keys each privacy grant to the app's code signature. A grant made for an
   * earlier build (an older name, or a differently signed copy) still shows as on in
   * System Settings but no longer applies, so the toggle seems not to stick. Clearing
   * this app's own entries and asking again creates fresh ones for the installed build.
   */
  async repair(): Promise<void> {
    if (process.platform !== 'darwin') return
    const id = app.isPackaged ? 'dev.sarin.swarm' : 'com.github.Electron'
    const { execFile } = await import('node:child_process')
    for (const service of ['ScreenCapture', 'Accessibility']) await new Promise<void>(resolve => execFile('/usr/bin/tccutil', ['reset', service, id], () => resolve()))
    this.sourceCache.clear(); this.metadataCache = undefined
    systemPreferences.isTrustedAccessibilityClient(true)
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => undefined)
    await this.settings('screen')
  }
  dispose(): void {
    // Closing its input lets the helper put every mirrored window back before it exits by itself.
    const child = this.child
    if (child) { this.child = undefined; child.stdin.end(); setTimeout(() => child.kill(), 2000).unref?.() }
    this.stop('Native app control stopped.'); this.selected = undefined; this.allowed.clear(); this.owners.clear(); this.manualButtons.clear(); this.held.clear(); this.metadataCache = undefined; this.sourceCache.clear() }
}
