import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createProject, openProject, projectFolderName } from '../src/main/projects'
import { readProjects, saveProject, validAgents, type Project } from '../src/renderer/lib/projects'
import { normalizePreferences } from '../src/renderer/lib/preferences'

const cleanups: string[] = []
afterEach(async () => { vi.unstubAllGlobals(); await Promise.all(cleanups.splice(0).map(path => rm(path,{recursive:true,force:true}))) })
describe('project setup', () => {
  it('creates exactly one new directory without overwriting existing files', async () => {
    const root = await mkdtemp(join(tmpdir(),'swarm-project-')); cleanups.push(root)
    const path = await createProject({parent:root,name:'New project'})
    expect(await openProject(path)).toBe(path)
    await expect(createProject({parent:root,name:'New project'})).rejects.toThrow('already exists')
    await writeFile(join(root,'file.txt'),'keep')
    await expect(openProject(join(root,'file.txt'))).rejects.toThrow('directory')
    await expect(openProject('relative/path')).rejects.toThrow('absolute')
    await expect(openProject(join(root,'missing'))).rejects.toThrow()
  })
  it('rejects traversal and reserved folder names', () => {
    for (const name of ['', '..', '../outside', 'a/b', 'a\\b', 'CON', 'nul.txt', 'trailing.', 'x'.repeat(81), '\0bad']) expect(() => projectFolderName(name)).toThrow()
    expect(projectFolderName('  My project  ')).toBe('My project')
  })
  it('preserves every harness and brief up to 24 agents', () => {
    const agents = Array.from({length:24},(_,i) => ({preset:'custom' as const,custom:`echo agent-${i}`,task:`Task ${i}`}))
    expect(validAgents(agents)).toBe(true)
    expect(validAgents([...agents,agents[0]])).toBe(false)
    expect(validAgents([{preset:'custom',custom:'',task:''}])).toBe(false)
    expect(validAgents([{preset:'zsh',custom:'',task:'one\rtwo'}])).toBe(false)
    const values = new Map<string,string>()
    vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)})
    expect(readProjects().completed).toBe(false)
    const project: Project = {name:'test',path:'/tmp/test',agents,updatedAt:1}
    saveProject(project); saveProject({...project,updatedAt:2})
    expect(readProjects()).toMatchObject({completed:true,current:{agents},recent:[{updatedAt:2}]})
    values.set('swarm.v1.projects',JSON.stringify({completed:true,current:{...project,agents:[]}}))
    expect(readProjects()).toMatchObject({completed:true,current:{agents:[]}})
  })
  it('does not mark setup complete when storage fails', () => {
    vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>{throw new Error('Quota exceeded')}})
    expect(() => saveProject({name:'test',path:'/tmp/test',agents:[{preset:'zsh',task:'',custom:''}],updatedAt:1})).toThrow('Quota exceeded')
    expect(readProjects().completed).toBe(false)
  })
  it('keeps all known projects and updates an existing project once', () => {
    const values = new Map<string,string>()
    vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)})
    for (let i=0;i<20;i++) saveProject({name:`Project ${i}`,path:`/tmp/project-${i}`,agents:[{preset:'zsh',task:'',custom:''}],updatedAt:i})
    saveProject({...readProjects().recent.at(-1)!,updatedAt:30})
    expect(readProjects().recent).toHaveLength(20)
    expect(readProjects().recent[0]).toMatchObject({path:'/tmp/project-0',updatedAt:30})
  })
})
describe('persisted preferences', () => {
  it('bounds corrupt and extreme values without losing valid preferences', () => {
    expect(normalizePreferences({fontSize:999,scrollback:-1,defaultCount:100,radius:NaN,cursorStyle:'bad',defaultHarness:'unknown'})).toMatchObject({fontSize:24,scrollback:100,defaultCount:24,radius:6,cursorStyle:'bar',defaultHarness:'zsh'})
    expect(normalizePreferences({fontFamily:'menlo',cursorStyle:'block',startup:'setup',reducedMotion:true,defaultCommand:'one\rtwo'})).toMatchObject({fontFamily:'menlo',cursorStyle:'block',startup:'setup',reducedMotion:true,defaultCommand:''})
  })
  it('moves untouched legacy metrics to the compact defaults, once', () => {
    // Values still standing on their pre-compact defaults were never chosen, so they follow the new defaults forward...
    expect(normalizePreferences({uiScale:1.1,interfaceFontSize:14,density:'comfortable',borderContrast:0.12,radius:8})).toMatchObject({uiScale:0.95,interfaceFontSize:13,density:'compact',borderContrast:0.08,radius:6,metricsVersion:1})
    // ...deliberate tweaks survive...
    expect(normalizePreferences({uiScale:1.25,radius:12})).toMatchObject({uiScale:1.25,radius:12})
    // ...and a stamped payload is taken at face value, even at an old default.
    expect(normalizePreferences({uiScale:1.1,density:'comfortable',metricsVersion:1})).toMatchObject({uiScale:1.1,density:'comfortable'})
  })
  it('validates global appearance colors and bounds visual effect controls', () => {
    expect(normalizePreferences({accentColor:'#35AAFF',shaderStyle:'grain',shaderIntensity:4,shaderSpeed:-1,ditherStrength:0.5,animationSpeed:0.75})).toMatchObject({accentColor:'#35aaff',shaderStyle:'grain',shaderIntensity:1,shaderSpeed:0,ditherStrength:0.3,animationSpeed:0.75})
    expect(normalizePreferences({accentColor:'javascript:alert(1)',shaderColor:'invalid',shaderStyle:'unknown'})).toMatchObject({accentColor:'#4f9567',shaderColor:'#77b68f',shaderStyle:'spectral'})
  })
})
