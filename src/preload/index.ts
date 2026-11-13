import { contextBridge, ipcRenderer } from 'electron'
import type { PtyData, PtyExit, SwarmBridge } from '../shared/bridge'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, handler)
  return () => { ipcRenderer.removeListener(channel, handler) }
}
const bridge: SwarmBridge = {
  platform: process.platform,
  spotify:{control:action=>ipcRenderer.invoke('spotify:control',action)},
  pty: {
    spawn: request => ipcRenderer.invoke('pty:spawn', request),
    write: request => ipcRenderer.invoke('pty:write', request),
    resize: request => ipcRenderer.invoke('pty:resize', request),
    kill: request => ipcRenderer.invoke('pty:kill', request),
    onData: callback => subscribe<PtyData>('pty:data', callback),
    onExit: callback => subscribe<PtyExit>('pty:exit', callback)
  },
  app: { info: () => ipcRenderer.invoke('app:info'), chooseDirectory: () => ipcRenderer.invoke('app:directory'), openProject: path => ipcRenderer.invoke('app:project-open', path), createProject: request => ipcRenderer.invoke('app:project-create', request), relaunch: () => ipcRenderer.send('app:relaunch'), reportStatus: report => ipcRenderer.send('app:status', report), snapshot: () => ipcRenderer.invoke('app:snapshot'), onTrayCommand: callback => subscribe('tray:command', callback) },
  apps: { list: () => ipcRenderer.invoke('apps:list'), choose: replaceId => ipcRenderer.invoke('apps:choose', replaceId), open: (id,background) => ipcRenderer.invoke('apps:open', id,background) },
  native: { windows:() => ipcRenderer.invoke('native:windows'), prepare:id => ipcRenderer.invoke('native:prepare',id), input:request => ipcRenderer.invoke('native:input',request), resize:request => ipcRenderer.invoke('native:resize',request), restore:windowId => ipcRenderer.invoke('native:restore',windowId), mirroring:live => ipcRenderer.invoke('native:mirroring',live), menu:windowId => ipcRenderer.invoke('native:menu',windowId), caret:windowId => ipcRenderer.invoke('native:caret',windowId), permissions:() => ipcRenderer.invoke('native:permissions'), settings:kind => ipcRenderer.invoke('native:settings',kind), repair:() => ipcRenderer.invoke('native:repair'), relaunch:() => ipcRenderer.invoke('app:relaunch') },
  git: { worktree: request => ipcRenderer.invoke('git:worktree', request), status: cwd => ipcRenderer.invoke('git:status', cwd) },
  usage: { summary:() => ipcRenderer.invoke('usage:summary') },
  skills: { list:cwd => ipcRenderer.invoke('skills:list',cwd), add:() => ipcRenderer.invoke('skills:add') },
  runtime: { snapshot: () => ipcRenderer.invoke('runtime:snapshot'), setLimits: limits => ipcRenderer.invoke('runtime:limits',limits) },
  changes: { capture: runId => ipcRenderer.invoke('changes:capture',runId), apply: request => ipcRenderer.invoke('changes:apply',request) },
  runs: { recovery: () => ipcRenderer.invoke('runs:recovery'), recover: (id,taskIds,replacements) => ipcRenderer.invoke('runs:recover',id,taskIds,replacements), discardRecovery: id => ipcRenderer.invoke('runs:discard-recovery',id), current:() => ipcRenderer.invoke('runs:current'), history:page => ipcRenderer.invoke('runs:history',page), get:id => ipcRenderer.invoke('runs:get',id), start:request => ipcRenderer.invoke('runs:start',request), steer:(id,prompt) => ipcRenderer.invoke('runs:steer',id,prompt), cancel:id => ipcRenderer.invoke('runs:cancel',id), pause:(id,taskId) => ipcRenderer.invoke('runs:pause',id,taskId), resume:(id,taskId) => ipcRenderer.invoke('runs:resume',id,taskId), approve:id => ipcRenderer.invoke('runs:approve',id), retry:(id,taskId) => ipcRenderer.invoke('runs:retry',id,taskId), reassign:(id,taskId,targetId) => ipcRenderer.invoke('runs:reassign',id,taskId,targetId), onChange:callback => subscribe('runs:change',callback) },
  providers: {
    diagnostics: selection => ipcRenderer.invoke('providers:diagnostics',selection),
    testConnection: request => ipcRenderer.invoke('providers:test',request),
    scan: force => ipcRenderer.invoke('providers:scan', force === true),
    add: request => ipcRenderer.invoke('providers:add', request),
    remove: request => ipcRenderer.invoke('providers:remove', request),
    envNames: () => ipcRenderer.invoke('providers:envNames'),
    models: providerIds => ipcRenderer.invoke('providers:models',providerIds)
  },
  media: {
    list: () => ipcRenderer.invoke('media:list'),
    add: request => ipcRenderer.invoke('media:add', request),
    rename: request => ipcRenderer.invoke('media:rename', request),
    remove: request => ipcRenderer.invoke('media:remove', request)
  },
  window: {
    present: (mode,animate) => ipcRenderer.invoke('window:present',mode,animate),
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    quit: () => ipcRenderer.send('window:quit'),
    onCloseRequest: callback => subscribe('window:close-request', callback),
    completeClose: shouldClose => ipcRenderer.invoke('window:close-decision', shouldClose)
  },
  resource: {
    subscribe: () => ipcRenderer.invoke('resource:subscribe'),
    unsubscribe: () => ipcRenderer.invoke('resource:unsubscribe'),
    onUpdate: callback => subscribe('resource:update', callback),
    getMetrics: panelId => ipcRenderer.invoke('resource:getMetrics', panelId)
  }
}
contextBridge.exposeInMainWorld('swarm', bridge)
