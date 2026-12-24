import { useSyncExternalStore } from 'react'
import { readSetting, saveSetting } from './storage'
import type { NativeAppRecord, NativeWindow, SwarmRun } from '../../shared/bridge'
import { mergeRunHistory } from './run-history'
import { isEffortChoice, type EffortChoice } from '../../shared/orchestrator-options'
export interface AutomationPreferences { coordinator: string; model: string; effort: EffortChoice; concurrency: number; retries: number; timeoutMinutes: number; skillIds: string[]; customArgs: string; displayName: string }
const defaults: AutomationPreferences = { coordinator:'codex',model:'',effort:'auto',concurrency:4,retries:1,timeoutMinutes:20,skillIds:[],customArgs:'',displayName:'' }
function normalize(raw: Partial<AutomationPreferences>): AutomationPreferences {
  const integer = (value: unknown,fallback: number,min: number,max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max,Math.max(min,Math.round(value))):fallback
  return {coordinator:['codex','claude','gemini','qwen','opencode'].includes(raw.coordinator ?? '') ? raw.coordinator!:defaults.coordinator,model:typeof raw.model === 'string' ? raw.model.slice(0,200):'',effort:isEffortChoice(raw.effort) ? raw.effort:defaults.effort,concurrency:integer(raw.concurrency,4,1,8),retries:integer(raw.retries,1,0,2),timeoutMinutes:integer(raw.timeoutMinutes,20,1,120),skillIds:Array.isArray(raw.skillIds) ? [...new Set(raw.skillIds.filter(id => typeof id === 'string'))].slice(0,8):[],customArgs:typeof raw.customArgs === 'string' ? raw.customArgs.slice(0,8192):'',displayName:typeof raw.displayName === 'string' ? raw.displayName.slice(0,100):''}
}
let preferences = normalize(readSetting<Partial<AutomationPreferences>>('automation',{}) ?? {})
const preferenceListeners = new Set<() => void>()
export function getAutomation(): AutomationPreferences { return preferences }
export function setAutomation(patch: Partial<AutomationPreferences>): void { const next = normalize({ ...preferences,...patch }); saveSetting('automation',next); preferences = next; preferenceListeners.forEach(fn => fn()) }
export function useAutomation(): AutomationPreferences { return useSyncExternalStore(fn => { preferenceListeners.add(fn); return () => { preferenceListeners.delete(fn) } },getAutomation) }
let run: SwarmRun | null = null
let history: SwarmRun[] = []
let historyError = ''
let selection: {runId: string;taskId?: string} | null = null
const listeners = new Set<() => void>()
let connection: (() => void) | undefined
export function connectRuns(): () => void {
  connection?.()
  let active = true, observed = false
  const notify = () => listeners.forEach(fn => fn())
  const publish = (next: SwarmRun | null) => { if (!active) return; run = next; if (next) history = mergeRunHistory(history,[next]); notify() }
  const unsubscribe = window.swarm?.runs.onChange(next => { observed = true; publish(next) })
  const stop = () => { active = false; unsubscribe?.() }
  connection = stop
  void window.swarm?.runs.current().then(next => { if (!observed) publish(next) }).catch(error => {if (active) {historyError = `Could not load the current run: ${String(error)}`;notify()}})
  // The newest runs are enough to start; older ones are fetched when something asks for them.
  void window.swarm?.runs.history({ limit: 25 }).then(saved => { if (active) {history = mergeRunHistory(saved,history);historyError = '';notify()} }).catch(error => {if (active) {historyError = `Could not load run history: ${String(error)}`;notify()}})
  return () => { stop(); if (connection === stop) connection = undefined }
}
export function useRun(): SwarmRun | null { return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } },() => run) }
export function getRun(id: string): SwarmRun | undefined { return history.find(item => item.id === id) }
/** Loads one run that is older than the first page of history, if it is not already here. */
export async function ensureRun(id: string): Promise<void> {
  if (history.some(item => item.id === id) || !window.swarm) return
  const found = await window.swarm.runs.get(id)
  if (found) { history = mergeRunHistory(history,[found]); listeners.forEach(fn => fn()) }
}
export function useRunHistory(): SwarmRun[] { return useSyncExternalStore(fn => {listeners.add(fn);return () => {listeners.delete(fn)}},() => history) }
export function useHistoryError(): string { return useSyncExternalStore(fn => {listeners.add(fn);return () => {listeners.delete(fn)}},() => historyError) }
export function selectRunTask(runId: string, taskId?: string): void { selection = {runId,taskId};listeners.forEach(fn => fn()) }
export function clearRunSelection(): void { if (selection) {selection = null;listeners.forEach(fn => fn())} }
export function useRunSelection(): typeof selection { return useSyncExternalStore(fn => {listeners.add(fn);return () => {listeners.delete(fn)}},() => selection) }
let windows: NativeWindow[] = []
const windowListeners = new Set<() => void>()
// The main process keeps covered apps drawing only while something is mirrored; tell it when that changes.
function announce(before: number): void { if ((before > 0) !== (windows.length > 0)) void globalThis.window?.swarm?.native.mirroring(windows.length > 0).catch(() => undefined) }
export const mirroredWindows = {
  add(window: NativeWindow): void { const before = windows.length; windows = [...windows.filter(item => item.windowId !== window.windowId),window]; windowListeners.forEach(fn => fn()); announce(before) },
  remove(id: number): void { const before = windows.length; windows = windows.filter(item => item.windowId !== id); windowListeners.forEach(fn => fn()); announce(before) }
}
export function useMirroredWindows(): NativeWindow[] { return useSyncExternalStore(fn => { windowListeners.add(fn); return () => { windowListeners.delete(fn) } },() => windows) }
/** Chromium's display request handler consumes one selected source; serialize selection and acquisition. */
let captureQueue: Promise<unknown> = Promise.resolve()
/**
 * A mirror is captured at 60 fps only while it is being used (the pointer is over it, or keys are
 * going to it), at 30 while it is the selected pane, and at 15 otherwise. Each captured frame is
 * copied and composited at full Retina size, so an animating window that nobody is touching was
 * the most expensive thing a mirror did. Capture never exceeds the pane's pixels.
 */
export const captureCaps = { width: 2560, height: 1600, restingFps: 15, watchingFps: 30, interactingFps: 60 }
/** The capture rate for a mirror in this state. */
export function captureRate(state: { input: boolean; selected: boolean; engaged: boolean; resting: boolean }): number {
  if (state.input && state.selected && state.engaged) return captureCaps.interactingFps
  return state.selected && !state.resting ? captureCaps.watchingFps : captureCaps.restingFps
}
/** Aspect-preserving fit inside the capture budget — capping one axis alone would squash the mirror. */
function fitWithin(width: number, height: number, maxWidth: number, maxHeight: number): { width: number; height: number } {
  const scale = Math.min(1,maxWidth / width,maxHeight / height)
  return { width: Math.max(2,Math.round(width * scale)), height: Math.max(2,Math.round(height * scale)) }
}
export interface CaptureOptions { width?: number; height?: number; frameRate?: number }
/** Capture size and rate for a pane of this many device pixels, inside the capture budget. */
export function captureConstraints(paneWidth = 0, paneHeight = 0, fps?: number): MediaTrackConstraints {
  const width = Math.round(paneWidth), height = Math.round(paneHeight)
  const size = width >= 128 && height >= 128 ? fitWithin(width,height,captureCaps.width,captureCaps.height) : undefined
  const frameRate = fps === captureCaps.interactingFps || fps === captureCaps.restingFps ? fps : captureCaps.watchingFps
  return { ...(size ? { width:{ideal:size.width},height:{ideal:size.height} } : {}),frameRate:{ideal:frameRate,max:frameRate} }
}
export function captureWindow(id: string, options: CaptureOptions = {}): Promise<MediaStream> {
  const constraints = captureConstraints(options.width,options.height,options.frameRate)
  const result = captureQueue.catch(() => undefined).then(async () => { await window.swarm!.native.prepare(id); return navigator.mediaDevices.getDisplayMedia({ video:{ ...constraints,cursor:false } as MediaTrackConstraints,audio:false }) })
  captureQueue = result
  return result
}

/** Shared launch polling; each pane keeps its own app/window choice. */
export async function appWindows(app: Pick<NativeAppRecord,'path'>, active: () => boolean): Promise<NativeWindow[]> {
  for (let attempt=0;attempt<20 && active();attempt++) {
    const list = await window.swarm!.native.windows()
    if (!active()) return []
    const matches = list.filter(item => item.appPath === app.path)
    if (matches.length) return matches
    await new Promise(resolve => setTimeout(resolve,500))
  }
  return []
}
