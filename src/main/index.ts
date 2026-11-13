import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, protocol, screen, session, systemPreferences } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PtyManager } from './pty-manager'
import { MediaStore } from './media-store'
import { ResourceMonitor } from './resource-monitor'
import { addProvider, envNames, listSavedProviders, providerEnv, removeProvider } from './providers'
import { CATALOG, scanAgents, scanProviders } from './provider-scan'
import { ScanCache, scanFolders } from './scan-cache'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { record } from './validation'
import { createProject, openProject } from './projects'
import { NativeApps } from './native-apps'
import { NativeControl, keepPointerOutOfCaptures } from './native-control'
import { Skills } from './skills'
import { usageSummary } from './usage'
import { Orchestrator } from './orchestrator'
import { listModels } from './models'
import {spotify} from './spotify'
import { ChangeReview } from './change-review'
import { diagnoseProviders, testProviderConnection } from './provider-diagnostics'
import { realpath, writeFile } from 'node:fs/promises'
import { WorkspaceMutations, overlappingProjects } from './workspace-mutations'
import { diagnosticSelection, connectionEnvironment } from './diagnostic-selection'
import { sampleResources } from './resource-sample'
import type { RuntimeResourceSample } from './runtime-controls'
import type { RunRequest, SwarmRun, ProviderScan } from '../shared/bridge'
import { adoptShellPath } from './shell-path'
import { createWorktree, repoStatus } from './git-worktree'
import { StatusSurface } from './status-surface'
import { validStatusReport } from '../shared/status'

protocol.registerSchemesAsPrivileged([{ scheme: 'swarm-media', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
const rendererFile = join(import.meta.dirname, '../renderer/index.html')
const developmentURL = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
let window: BrowserWindow | null = null
let presentation: 'launch' | 'workspace' = 'launch'
let workspaceBounds: Electron.Rectangle
let workspaceMaximized = false
let media: MediaStore
let nativeApps: NativeApps
let skills: Skills
const native = new NativeControl()
/** Just under opaque: about one step of an 8-bit alpha channel. See the 'native:mirroring' handler. */
const mirroringOpacity = Number(process.env.SWARM_MIRROR_OPACITY) || 0.996
// Provider and CLI discovery reads files and probes loopback servers; cache it until something it reads changes.
let scanWatching = false
const providerScan: ScanCache<ProviderScan> = new ScanCache(async () => {
  await adoptShellPath()
  if (!scanWatching) { scanWatching = true; providerScan.watch([homedir(), ...scanFolders(CATALOG.flatMap(entry => entry.files?.map(file => file.path()) ?? []))]) }
  const [providers, agents] = await Promise.all([scanProviders(), Promise.resolve(scanAgents())])
  return { providers: [...listSavedProviders(), ...providers], agents, scannedAt: Date.now() }
})
const statusSurface = new StatusSurface(() => window, command => { if (window && !window.webContents.isDestroyed()) window.webContents.send('tray:command', command) })
let orchestrator: Orchestrator
let changeReview: ChangeReview
let resourceSample: RuntimeResourceSample | null = null
const workspaceMutations = new WorkspaceMutations()
let quitting=false,drained=false
let closeRequestOpen=false,closeRequestQuits=false,allowWindowClose=false,quitApproved=false
const icons = new Map<string, Promise<string | undefined>>()
function icon(path: string): Promise<string | undefined> {
  if (!icons.has(path)) icons.set(path, native.icon(path).catch(() => undefined))
  return icons.get(path)!
}
const manager = new PtyManager((owner, channel, payload) => {
  const target = BrowserWindow.fromId(owner)
  if (target && !target.webContents.isDestroyed()) target.webContents.send(channel, payload)
})
const resourceMonitor = new ResourceMonitor(manager)
const resourceSubscriptions = new Map<number, () => void>()
function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): BrowserWindow {
  const target = BrowserWindow.fromWebContents(event.sender)
  const frame = event.senderFrame
  if (!target || target !== window || !frame || frame !== event.sender.mainFrame) throw new Error('Untrusted IPC sender')
  const url = new URL(frame.url)
  if (developmentURL ? url.origin !== new URL(developmentURL).origin : url.href.split('#')[0] !== pathToFileURL(rendererFile).href) throw new Error('Untrusted IPC origin')
  return target
}
function requestRendererClose(quit: boolean): void {
  if (!window || window.isDestroyed()) {
    if (quit) { quitApproved=true; app.quit() }
    return
  }
  if (closeRequestOpen) return
  closeRequestOpen=true;closeRequestQuits=quit
  window.webContents.send('window:close-request',{quit})
}
function installIPC(): void {
  // Saved keys are added only for enabled providers. Disabled key variables are
  // cleared even when inherited from the parent process.
  ipcMain.handle('pty:spawn', (event, request) => {
    const owner = trusted(event).id
    const input = record(request)
    return manager.spawn(owner, { ...input, env: { ...(typeof input.env === 'object' && input.env !== null ? input.env : {}), ...providerEnv(input.enabledProviderIds) } })
  })
  ipcMain.handle('pty:write', (event, request) => manager.write(trusted(event).id, request))
  ipcMain.handle('pty:resize', (event, request) => manager.resize(trusted(event).id, request))
  ipcMain.handle('pty:kill', (event, request) => manager.kill(trusted(event).id, request))
  // Resource monitoring: one subscription per window, dropped on unsubscribe or when the window goes away.
  ipcMain.handle('resource:subscribe', (event) => {
    const contents = trusted(event).webContents, id = contents.id
    if (!resourceSubscriptions.has(id)) {
      const unsubscribe = resourceMonitor.subscribe(snapshots => { if (!contents.isDestroyed()) contents.send('resource:update', snapshots) })
      resourceSubscriptions.set(id, unsubscribe)
      contents.once('destroyed', () => { resourceSubscriptions.get(id)?.(); resourceSubscriptions.delete(id) })
    }
    return { success: true }
  })
  ipcMain.handle('resource:unsubscribe', (event) => {
    const id = trusted(event).webContents.id
    resourceSubscriptions.get(id)?.(); resourceSubscriptions.delete(id)
    return { success: true }
  })
  ipcMain.handle('resource:getMetrics', (event, panelId: string) => {
    trusted(event)
    return typeof panelId === 'string' && panelId.length <= 200 ? resourceMonitor.getMetrics(panelId) : undefined
  })
  ipcMain.handle('spotify:control',(event,action)=>{trusted(event);return spotify(action)})
  ipcMain.handle('app:info', event => { trusted(event); return { home: app.getPath('home'), version: app.getVersion() } })
  ipcMain.handle('app:directory', async event => {
    const result = await dialog.showOpenDialog(trusted(event), { properties: ['openDirectory'], title: 'Choose swarm workspace' })
    return result.canceled ? null : result.filePaths[0]
  })
  // Goes through the normal quit flow, so running agents still get the keep/remove choice.
  ipcMain.on('app:relaunch', event => { trusted(event); app.relaunch(); app.quit() })
  // Saves what the window shows right now — layout, panes and statuses — as a PNG you choose where to put.
  ipcMain.handle('app:snapshot', async event => {
    const target = trusted(event)
    const image = await target.webContents.capturePage()
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const result = await dialog.showSaveDialog(target, { title: 'Save workspace snapshot', defaultPath: join(app.getPath('pictures'), `SarinSwarm ${stamp}.png`), filters: [{ name: 'PNG image', extensions: ['png'] }] })
    if (result.canceled || !result.filePath) return null
    await writeFile(result.filePath, image.toPNG())
    return result.filePath
  })
  ipcMain.on('app:status', (event, report) => { trusted(event); if (validStatusReport(report)) statusSurface.update(report) })
  ipcMain.handle('git:status', (event, cwd) => { trusted(event); if (typeof cwd !== 'string') throw new Error('Invalid project folder.'); return repoStatus(cwd) })
  ipcMain.handle('git:worktree', (event, request) => {
    trusted(event)
    const input = record(request)
    if (typeof input.cwd !== 'string' || typeof input.name !== 'string' || (input.existing !== undefined && typeof input.existing !== 'string')) throw new Error('Invalid worktree request.')
    return createWorktree(input.cwd, input.name, input.existing as string | undefined)
  })
  ipcMain.handle('app:project-open', (event, path) => { trusted(event); return openProject(path) })
  ipcMain.handle('app:project-create', (event, request) => { trusted(event); return createProject(request) })
  ipcMain.handle('apps:list', async event => { trusted(event); return Promise.all((await nativeApps.list()).map(async item => ({ ...item,icon:item.installed ? await icon(item.path) : undefined }))) })
  ipcMain.handle('apps:choose', async (event, replaceId) => {
    const result = await dialog.showOpenDialog(trusted(event), { title: 'Choose a macOS app', properties: ['openFile'], filters: [{ name: 'macOS apps', extensions: ['app'] }] })
    return result.canceled || !result.filePaths[0] ? null : nativeApps.add(result.filePaths[0], replaceId)
  })
  ipcMain.handle('apps:open', (event, id, background) => { trusted(event); return nativeApps.open(id,background) })
  ipcMain.handle('native:windows', event => { trusted(event); return native.windows() })
  ipcMain.handle('native:prepare', (event,id) => { trusted(event); return native.prepare(id) })
  ipcMain.handle('native:menu', (event,windowId) => { trusted(event); return native.menu(windowId,process.pid) })
  ipcMain.handle('native:caret', (event,windowId) => { trusted(event); return native.caret(windowId) })
  ipcMain.handle('native:resize', (event,request) => { trusted(event); return native.resize(request) })
  ipcMain.handle('native:restore', (event,windowId) => { trusted(event); return native.restore(windowId) })
  // macOS tells a window that is completely covered that nobody can see it, and apps built on
  // Chromium (most coding tools) then stop drawing: their mirror would freeze the moment Swarm
  // sits on top of them. A window that is even faintly see-through covers nothing as far as macOS
  // is concerned, so while an app is mirrored Swarm gives up a sliver of opacity no eye can see.
  ipcMain.handle('native:mirroring', (event,live) => { trusted(event); if (process.platform === 'darwin' && window && !window.isDestroyed()) window.setOpacity(live === true ? mirroringOpacity : 1) })
  ipcMain.handle('native:input', (event,request) => { trusted(event); return native.input(request,process.pid) })
  ipcMain.handle('native:permissions', event => { trusted(event); return native.permissions() })
  ipcMain.handle('native:settings', (event,kind) => { trusted(event); return native.settings(kind) })
  ipcMain.handle('native:repair', event => { trusted(event); return native.repair() })
  ipcMain.handle('app:relaunch', event => { trusted(event); app.relaunch(); app.exit(0) })
  ipcMain.handle('usage:summary', event => { trusted(event); return usageSummary() })
  ipcMain.handle('skills:list', (event,cwd) => { trusted(event); if (cwd !== undefined && (typeof cwd !== 'string' || cwd.length > 4096)) throw new Error('Invalid project path'); return skills.list(cwd) })
  ipcMain.handle('skills:add', async event => {
    const result = await dialog.showOpenDialog(trusted(event),{ title:'Choose a folder containing SKILL.md',properties:['openDirectory'] })
    return result.canceled ? null : skills.add(result.filePaths[0])
  })
  const findRun = async (id: unknown): Promise<SwarmRun> => {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid run id.')
    const run = orchestrator.current()?.id === id ? orchestrator.current() : (await orchestrator.history()).find(run => run.id === id)
    if (!run) throw new Error('Run is unavailable.')
    return run
  }
  ipcMain.handle('runtime:snapshot',async event => { trusted(event); resourceSample = await sampleResources(process.pid); return orchestrator.runtime() })
  ipcMain.handle('runtime:limits',(event,limits) => { trusted(event); return orchestrator.setLimits(limits) })
  ipcMain.handle('runs:recovery',event => { trusted(event); return orchestrator.recovery() })
  ipcMain.handle('runs:recover',(event,id,taskIds,replacements) => { trusted(event); return workspaceMutations.run(() => orchestrator.recover(id,taskIds,replacements)) })
  ipcMain.handle('runs:discard-recovery',(event,id) => { trusted(event); return orchestrator.discardRecovery(id) })
  ipcMain.handle('changes:capture',async (event,id) => {
    trusted(event); const run = await findRun(id)
    if (!run.cwd) throw new Error('This older run has no recorded project directory. New runs include project-scoped review.')
    return changeReview.capture(run.cwd,run)
  })
  ipcMain.handle('changes:apply',async (event,request) => {
    trusted(event); const input = record(request); const run = await findRun(input.runId)
    if (!run.cwd || input.cwd !== run.cwd) throw new Error('Review project does not match this run.')
    return workspaceMutations.run(async () => {
      const active = orchestrator.current()
      if (active?.cwd && ['planning','running','reviewing','paused','awaiting_approval'].includes(active.status) && overlappingProjects(await realpath(active.cwd),await realpath(run.cwd!))) throw new Error('Stop the active run before staging or rolling back changes in this project.')
      return changeReview.apply(request,run)
    })
  })
  ipcMain.handle('runs:current', event => { trusted(event); return orchestrator.current() })
  ipcMain.handle('runs:history', (event, page) => {
    trusted(event)
    const input = page === undefined ? {} : record(page)
    const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined
    return orchestrator.history({ limit: number(input.limit), offset: number(input.offset) })
  })
  ipcMain.handle('runs:get', async (event, id) => { trusted(event); if (typeof id !== 'string') throw new Error('Invalid run id.'); return (await orchestrator.history()).find(run => run.id === id) ?? null })
  ipcMain.handle('runs:start', async (event,request: RunRequest) => { trusted(event); return workspaceMutations.run(async () => { const cwd = await openProject(request?.cwd); return orchestrator.start({ ...request,cwd }) }) })
  ipcMain.handle('runs:steer', (event,id,prompt) => { trusted(event); orchestrator.steer(id,prompt) })
  ipcMain.handle('runs:cancel', (event,id) => { trusted(event); return orchestrator.cancel(id) })
  ipcMain.handle('runs:pause', (event,id,taskId) => { trusted(event); orchestrator.pause(id,taskId) })
  ipcMain.handle('runs:resume', (event,id,taskId) => { trusted(event); return workspaceMutations.run(() => orchestrator.resume(id,taskId)) })
  ipcMain.handle('runs:approve', (event,id) => { trusted(event); return workspaceMutations.run(() => orchestrator.approve(id)) })
  ipcMain.handle('runs:retry', (event,id,taskId) => { trusted(event); return workspaceMutations.run(() => orchestrator.retry(id,taskId)) })
  ipcMain.handle('runs:reassign', (event,id,taskId,targetId) => { trusted(event); return workspaceMutations.run(() => orchestrator.reassign(id,taskId,targetId)) })
  const diagnosticScan = async () => {
    await adoptShellPath()
    const [discovered,models] = await Promise.all([scanProviders(),listModels().catch(() => [])])
    return {scan:{providers:[...listSavedProviders(),...discovered],agents:scanAgents(),scannedAt:Date.now()},models}
  }
  ipcMain.handle('providers:diagnostics',async (event,selection) => { trusted(event); const selected = diagnosticSelection(selection); const {scan,models} = await diagnosticScan(); return diagnoseProviders(scan,models,selected) })
  ipcMain.handle('providers:test',async (event,request) => { trusted(event); const {scan} = await diagnosticScan(); const input = record(request); const providerId = typeof input.providerId === 'string' ? input.providerId : undefined; return testProviderConnection(request,scan,connectionEnvironment(providerId,scan.providers,process.env,ids => providerEnv(ids))) })
  ipcMain.handle('providers:models', (event,providerIds) => { trusted(event); return listModels(providerIds) })
  ipcMain.handle('providers:scan', (event, force) => {
    trusted(event)
    return providerScan.get(force === true)
  })
  ipcMain.handle('providers:add', (event, request) => { trusted(event); providerScan.invalidate(); return addProvider(request) })
  ipcMain.handle('providers:remove', (event, request) => { trusted(event); providerScan.invalidate(); removeProvider(record(request).id) })
  ipcMain.handle('providers:envNames', event => { trusted(event); return envNames() })
  for (const action of ['list', 'add', 'rename', 'remove'] as const) {
    ipcMain.handle(`media:${action}`, (event, payload) => { trusted(event); return action === 'list' ? media.list() : media[action](payload) })
  }
  for (const action of ['minimize', 'maximize', 'close'] as const) {
    ipcMain.on(`window:${action}`, event => {
      const target = trusted(event)
      if (action === 'maximize') target.isMaximized() ? target.unmaximize() : target.maximize()
      else target[action]()
    })
  }
  ipcMain.on('window:quit',event => { trusted(event); requestRendererClose(true) })
  ipcMain.handle('window:close-decision',(event,shouldClose) => {
    const target=trusted(event)
    if (typeof shouldClose !== 'boolean' || !closeRequestOpen) throw new Error('There is no pending close decision.')
    const quit=closeRequestQuits
    closeRequestOpen=false
    if (!shouldClose) return
    allowWindowClose=true
    if (quit) { quitApproved=true;app.quit() }
    else target.close()
  })
  ipcMain.handle('window:present',(event,mode,animate = false) => {
    const target = trusted(event)
    if (mode !== 'launch' && mode !== 'workspace') throw new Error('Invalid window presentation.')
    if (typeof animate !== 'boolean') throw new Error('Invalid window animation.')
    const animated = animate && !systemPreferences.getAnimationSettings().prefersReducedMotion
    if (mode === presentation) return
    if (!target.isFullScreen()) {
      if (mode === 'launch') {
        workspaceBounds = target.getNormalBounds(); workspaceMaximized = target.isMaximized()
        if (workspaceMaximized) target.unmaximize()
        target.setBounds(centeredBounds(1120,760,screen.getDisplayMatching(target.getBounds()).workArea),animated)
      } else {
        target.setBounds(workspaceBounds,animated)
        if (workspaceMaximized) target.maximize()
      }
    }
    presentation = mode
  })
}
function centeredBounds(width: number,height: number,area: Electron.Rectangle): Electron.Rectangle {
  width = Math.min(width,area.width); height = Math.min(height,area.height)
  return {width,height,x:Math.round(area.x+(area.width-width)/2),y:Math.round(area.y+(area.height-height)/2)}
}
// Frameless and corner-rounded, but fully opaque: the desktop is never visible
// through the shell. An earlier revision leaned on OS vibrancy plus a
// transparent window, which made text contrast depend on the user's wallpaper.
function createWindow(): void {
  const area = screen.getPrimaryDisplay().workArea
  presentation = 'launch'; workspaceMaximized = false
  workspaceBounds = centeredBounds(1480,960,area)
  window = new BrowserWindow({
    ...centeredBounds(1120,760,area), minWidth: Math.min(900,area.width), minHeight: Math.min(640,area.height),
    title: "SarinSwarm", backgroundColor: '#0b1718', frame: false, show: false,
    // Opaque, and deliberately so. A transparent window showed the desktop
    // through the gutter around a rounded shell, which read as frosted glass
    // and made contrast depend on whatever wallpaper the user happened to have.
    // Every surface is now a real, known colour, which is what lets
    // tests/contrast.test.ts do arithmetic instead of guessing.
    transparent: false, roundedCorners: true, hasShadow: false,
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, backgroundThrottling: false }
  })
  const owner = window.id
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  /* A dead renderer takes the whole cockpit with it: the window goes blank and
     the user is left with a shell that answers nothing. Chromium does crash a
     renderer occasionally — observed on this machine while the full-screen
     shader and video were both painting — so the window is reloaded instead of
     abandoned. Two attempts, not more: a reload that crashes again is a bug to
     report, and a third would just spin. `reason` is checked because a clean
     exit and an intentional kill are not crashes, and reloading those would
     resurrect a window the app is on its way to closing. */
  let recoveries = 0
  window.webContents.on('render-process-gone', (_event, details) => {
    manager.cleanup(owner)
    if (details.reason !== 'crashed' || recoveries >= 2 || window?.isDestroyed()) return
    recoveries++
    window?.reload()
  })
  window.webContents.on('did-start-loading', () => manager.cleanup(owner))
  window.once('ready-to-show', () => window?.show())
  window.on('close',event => {
    if (allowWindowClose) { allowWindowClose=false;return }
    event.preventDefault()
    requestRendererClose(false)
  })
  window.on('closed', () => {
    manager.cleanup(owner);window=null
    const run=orchestrator.current()
    // Keep the helper alive until cancellation releases any held native pointer.
    void Promise.resolve(run?orchestrator.cancel(run.id):undefined).catch(error=>dialog.showErrorBox('Swarm shutdown failed',String(error))).finally(()=>{if(!window)native.dispose()})
  })
  if (developmentURL) void window.loadURL(developmentURL)
  else void window.loadFile(rendererFile)
}
app.setName("SarinSwarm")
// Keep settings, projects and media from before the rename: reuse the old data folder until a new one exists.
{
  const legacy = join(app.getPath("appData"), "Sarin's Swarm"), current = app.getPath("userData")
  if (!existsSync(current) && existsSync(legacy)) app.setPath("userData", legacy)
}
// Windows only shows toasts for an app with an AppUserModelID; the installer's shortcut carries the same id.
if (process.platform === 'win32') app.setAppUserModelId('dev.sarin.swarm')
if (process.env.SWARM_TEST_USER_DATA) app.setPath('userData', process.env.SWARM_TEST_USER_DATA)
app.whenReady().then(async () => {
  void adoptShellPath()
  keepPointerOutOfCaptures()
  media = new MediaStore(join(app.getPath('userData'), 'media-cache'))
  nativeApps = new NativeApps({ userData: app.getPath('userData') })
  skills = new Skills(app.getPath('userData'))
  changeReview = new ChangeReview(join(app.getPath('userData'),'change-reviews'))
  orchestrator = new Orchestrator({ runtimeResources:() => resourceSample, beginReview:async (cwd,id) => { try {await changeReview.begin(cwd,id)} catch(error) {await changeReview.noteBaselineFailure(cwd,id,error)} }, userData:app.getPath('userData'), environment:providerEnv, skills:(ids,cwd) => skills.context(ids,cwd), screenshot:id => native.screenshot(id), resources:target => target.windowId!==undefined?[native.resource(target.windowId)]:[], claim:(id,owner) => native.claim(id,owner), release:owner => native.release(owner), input:(request,owner) => native.input(request,undefined,owner), emit:run => { if (window && !window.webContents.isDestroyed()) window.webContents.send('runs:change',run) } })
  await media.init()
  protocol.handle('swarm-media', async request => {
    try {
      const url = new URL(request.url)
      if (url.hostname !== 'asset' || request.method !== 'GET') return new Response(null, { status: 404 })
      const asset = await media.read(url.pathname.slice(1))
      return new Response(new Uint8Array(asset.bytes), { headers: { 'Content-Type': asset.mime, 'Content-Security-Policy': "default-src 'none'", 'X-Content-Type-Options': 'nosniff' } })
    } catch { return new Response(null, { status: 404 }) }
  })
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    let allowedOrigin = false
    try {
      const url = new URL(details.requestingUrl)
      allowedOrigin = contents === window?.webContents && (developmentURL ? url.origin === new URL(developmentURL).origin : url.href.split('#')[0] === pathToFileURL(rendererFile).href)
    } catch { /* Invalid requesting URLs are denied. */ }
    callback(allowedOrigin && ['media', 'display-capture'].includes(permission))
  })
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin) => contents === window?.webContents && ['media', 'display-capture'].includes(permission) && (developmentURL ? origin === new URL(developmentURL).origin : origin === 'file://'))
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      if (native.hasSelection() && !request.audioRequested) {
        const selected = await native.takeSource()
        callback(selected ? { video:selected } : {})
        return
      }
      const sources = await desktopCapturer.getSources({ types: ['screen'] })
      if (!window || !sources.length) { callback({}); return }
      const result = await dialog.showMessageBox(window, { type: 'question', title: 'Desktop audio capture', message: 'Choose a screen to share. Desktop audio availability depends on your OS and permissions.', buttons: [...sources.map(source => source.name), 'Cancel'], cancelId: sources.length })
      if (result.response >= sources.length) { callback({}); return }
      callback({ video: sources[result.response], audio: 'loopback' })
    } catch { callback({}) }
  })
  installIPC()
  createWindow()
  app.on('activate', () => { if (!window) createWindow() })
}).catch(error => { dialog.showErrorBox('Swarm startup failed', String(error)); app.quit() })
app.on('before-quit', event => {
  if(drained)return
  // Playwright's ElectronApplication.close() is teardown, not a user quit action.
  if(process.env.SWARM_TEST_USER_DATA){quitApproved=true;allowWindowClose=true}
  if(!process.env.SWARM_TEST_USER_DATA && !quitApproved && window && !window.isDestroyed()) {event.preventDefault();requestRendererClose(true);return}
  event.preventDefault()
  if(quitting)return
  quitting=true;manager.cleanup()
  void Promise.resolve(orchestrator?.dispose()).catch(error=>dialog.showErrorBox('Swarm shutdown failed',String(error))).finally(()=>{native.dispose();drained=true;app.quit()})
})
app.on('will-quit', () => { statusSurface.dispose(); providerScan.dispose() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
