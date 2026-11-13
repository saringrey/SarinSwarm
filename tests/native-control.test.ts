import { PassThrough } from 'node:stream'
import { describe, expect, it, vi, type Mock } from 'vitest'
const mocked = vi.hoisted(() => ({ spawn: undefined as undefined | ((...args: unknown[]) => unknown) }))
vi.mock('node:child_process',()=>({spawn:(...args:unknown[])=>mocked.spawn!(...args)}))
vi.mock('electron',()=>({app:{},desktopCapturer:{},shell:{},systemPreferences:{},nativeImage:{createFromBitmap:vi.fn((buffer:Buffer,options:unknown)=>({toPNG:()=>buffer,buffer,options}))}}))
import { desktopCapturer, nativeImage } from 'electron'
import { NativeControl, validateNativeInput } from '../src/main/native-control'

function internals(control: NativeControl): { allowed: Map<number,number>; request(request: object): Promise<unknown> } {
  return control as unknown as { allowed: Map<number,number>; request(request: object): Promise<unknown> }
}
function opaque(width: number, height: number, fill: number): Buffer {
  const bytes = Buffer.alloc(width * height * 4)
  for (let index = 0; index < bytes.length; index += 4) { bytes[index] = bytes[index + 1] = bytes[index + 2] = fill; bytes[index + 3] = 255 }
  return bytes
}
function source(id: string, thumbnail: object) { return { id, name: 'Untitled', appIcon: undefined, thumbnail } }
function setSources(getSources: Mock) { (desktopCapturer as unknown as { getSources: unknown }).getSources = getSources }

describe('native input boundary',() => {
  it('accepts normalized pointer, text and shortcut events',() => {
    expect(validateNativeInput({windowId:7,kind:'pointer',x:0.5,y:1,phase:'down'})).toMatchObject({x:0.5})
    expect(validateNativeInput({windowId:7,kind:'key',key:'a',modifiers:['meta']})).toMatchObject({key:'a'})
    expect(validateNativeInput({windowId:7,kind:'pointer',x:0.2,y:0.3,phase:'move',button:-1})).toMatchObject({button:-1})
    expect(validateNativeInput({windowId:7,kind:'pointer',x:0.2,y:0.3,phase:'down',button:1,modifiers:['shift']})).toMatchObject({button:1})
  })
  it('rejects invalid coordinates, oversized text, modifiers and scroll deltas',() => {
    for(const input of [null,{windowId:-1,kind:'text'}, {windowId:1,kind:'pointer',x:NaN,y:0,phase:'up'}, {windowId:1,kind:'pointer',x:2,y:0,phase:'down'}, {windowId:1,kind:'text',text:'a'.repeat(8193)}, {windowId:1,kind:'key',key:'a',modifiers:['inject']}, {windowId:1,kind:'scroll',deltaY:Infinity}]) expect(()=>validateNativeInput(input)).toThrow()
    for(const button of [-1,3,NaN,'left']) expect(()=>validateNativeInput({windowId:7,kind:'pointer',x:0.2,y:0.3,phase:'down',button})).toThrow()
  })
  it('scopes window sizing and validates native menu actions',async()=>{
    const control=new NativeControl()
    const inside=internals(control)
    inside.allowed.set(7,4242)
    const request=vi.spyOn(inside,'request').mockResolvedValue({ok:true})
    for(const size of [{windowId:8,width:640,height:480},{windowId:7,width:NaN,height:480},{windowId:7,width:640,height:127}]) await expect(control.resize(size)).rejects.toThrow()
    await control.resize({windowId:7,width:640,height:480,mode:'input'})
    expect(request).toHaveBeenCalledWith({windowId:7,width:640,height:480,mode:'resize',expectedPid:4242})
    expect(validateNativeInput({windowId:7,kind:'menu',path:[1,0,2],text:'Save'}).kind).toBe('menu')
    for(const path of [[],[-1],[0.5],Array(13).fill(0)]) expect(()=>validateNativeInput({windowId:7,kind:'menu',path,text:'Save'})).toThrow()
    await expect(control.menu(8)).rejects.toThrow()
  })
  it('tucks a window behind its pane and puts it back',async()=>{
    const control=new NativeControl()
    const inside=internals(control)
    inside.allowed.set(7,4242)
    const request=vi.spyOn(inside,'request').mockResolvedValue({ok:true})
    await control.resize({windowId:7,x:240,y:-120,width:640,height:480})
    expect(request).toHaveBeenLastCalledWith({windowId:7,x:240,y:-120,width:640,height:480,fit:true,mode:'resize',expectedPid:4242})
    await control.resize({windowId:7,x:240,y:120,width:640,height:480,fit:false})
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({fit:false}))
    for(const bad of [{x:1.5,y:0},{x:0},{x:Infinity,y:0},{x:0,y:200000},{x:0,y:0,fit:'yes'}]) await expect(control.resize({windowId:7,width:640,height:480,...bad})).rejects.toThrow()
    await control.restore(7)
    expect(request).toHaveBeenLastCalledWith({windowId:7,mode:'restore',expectedPid:4242})
    request.mockClear()
    await control.restore(8)
    expect(request).not.toHaveBeenCalled()
  })
  it('accepts a key position and rejects anything that is not one',()=>{
    expect(validateNativeInput({windowId:7,kind:'key',key:'}',code:'BracketRight',modifiers:['meta','shift']})).toMatchObject({code:'BracketRight'})
    expect(validateNativeInput({windowId:7,kind:'text',text:'é',code:''})).toMatchObject({text:'é'})
    for(const code of [7,'Key A','x'.repeat(31),'../etc']) expect(()=>validateNativeInput({windowId:7,kind:'key',key:'a',code})).toThrow()
  })
  it('keeps input and caret requests scoped to the selected window',async()=>{
    const control=new NativeControl()
    const inside=internals(control)
    inside.allowed.set(7,4242)
    const request=vi.spyOn(inside,'request').mockResolvedValue({ok:true})
    await control.input({windowId:7,kind:'text',text:'hello',mode:'windows',expectedPid:8888,returnPid:9999},1234)
    expect(request).toHaveBeenCalledWith({windowId:7,kind:'text',text:'hello',mode:'input',expectedPid:4242,returnPid:1234})
    await expect(control.caret(8)).rejects.toThrow('Select this window before reading its caret.')
    await expect(control.caret(1.5)).rejects.toThrow()
    await control.caret(7)
    expect(request).toHaveBeenCalledWith({windowId:7,mode:'caret',expectedPid:4242})
  })
  it('keeps one pointer move in flight and sends only the latest waiting one',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242)
    const replies: (() => void)[] = []
    const request=vi.spyOn(inside,'request').mockImplementation(()=>new Promise(resolve=>replies.push(()=>resolve({ok:true}))))
    const move=(x:number)=>control.input({windowId:7,kind:'pointer',phase:'move',x,y:0.5,button:-1},1234)
    const sent=[move(0.1),move(0.2),move(0.3),move(0.4)]
    expect(request).toHaveBeenCalledTimes(1)
    replies.shift()!()
    await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(2))
    expect(request).toHaveBeenLastCalledWith({windowId:7,kind:'pointer',phase:'move',x:0.4,y:0.5,button:-1,mode:'input',returnPid:1234,expectedPid:4242})
    replies.shift()!()
    await Promise.all(sent)
    expect(request).toHaveBeenCalledTimes(2)
  })
  it('adds up waiting scrolls and sends a waiting move before a release',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242)
    const replies: (() => void)[] = []
    const request=vi.spyOn(inside,'request').mockImplementation(()=>new Promise(resolve=>replies.push(()=>resolve({ok:true}))))
    const scroll=(deltaY:number)=>control.input({windowId:7,kind:'scroll',x:0.5,y:0.5,deltaY})
    const scrolls=[scroll(10),scroll(1500),scroll(900)]
    replies.shift()!()
    await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(2))
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({kind:'scroll',deltaY:2000,deltaX:0}))
    replies.shift()!(); await Promise.all(scrolls)
    const moves=[control.input({windowId:7,kind:'pointer',phase:'move',x:0.1,y:0.1,button:0}),control.input({windowId:7,kind:'pointer',phase:'move',x:0.9,y:0.9,button:0})]
    const up=control.input({windowId:7,kind:'pointer',phase:'up',x:0.9,y:0.9,button:0})
    expect(request.mock.calls.slice(2).map(([call])=>[(call as {phase:string}).phase,(call as {x:number}).x])).toEqual([['move',0.1],['move',0.9],['up',0.9]])
    while(replies.length)replies.shift()!()
    await Promise.all([...moves,up])
  })
  it('locks sibling windows by process and rejects manual or conflicting controls',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242);inside.allowed.set(8,4242);inside.allowed.set(9,4343)
    const request=vi.spyOn(inside,'request').mockResolvedValue({ok:true})
    expect(control.resource(7)).toBe(control.resource(8))
    await expect(control.input({windowId:7,kind:'text',text:'unclaimed'},undefined,'task-a')).rejects.toThrow('does not own')
    control.claim(7,'task-a')
    expect(()=>control.claim(8,'task-b')).toThrow('already controlled')
    await expect(control.input({windowId:8,kind:'text',text:'blocked'})).rejects.toThrow('An agent owns')
    await expect(control.menu(8)).rejects.toThrow('An agent owns')
    await expect(control.resize({windowId:8,width:640,height:480})).rejects.toThrow('An agent owns')
    expect(request).not.toHaveBeenCalled()
    await control.input({windowId:7,kind:'text',text:'owned'},undefined,'task-a')
    await control.input({windowId:9,kind:'text',text:'independent'})
    await control.release('task-b')
    await expect(control.input({windowId:7,kind:'text',text:'blocked'})).rejects.toThrow('An agent owns')
    await control.release('task-a')
    await control.input({windowId:8,kind:'text',text:'released'})
  })
  it('does not transfer ownership during a held manual drag or its release',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242);inside.allowed.set(8,4242)
    const request=vi.spyOn(inside,'request').mockResolvedValue({ok:true})
    await control.input({windowId:7,kind:'pointer',phase:'down',x:0.2,y:0.3})
    expect(()=>control.claim(8,'task-a')).toThrow('Finish the manual drag')
    let released!:()=>void
    request.mockImplementationOnce(()=>new Promise(resolve=>{released=()=>resolve({ok:true})}))
    const pending=control.input({windowId:7,kind:'pointer',phase:'up',x:0.2,y:0.3})
    expect(()=>control.claim(8,'task-a')).toThrow('Finish the manual drag')
    released();await pending;control.claim(8,'task-a')
    await control.release('task-a')
    request.mockRejectedValueOnce(new Error('stale window'))
    await expect(control.input({windowId:7,kind:'pointer',phase:'down',x:0.2,y:0.3})).rejects.toThrow('stale window')
    expect(()=>control.claim(8,'task-a')).toThrow('Finish the manual drag')
    await control.input({windowId:7,kind:'pointer',phase:'up',x:0.2,y:0.3})
    expect(()=>control.claim(8,'task-a')).not.toThrow()
  })
  it('releases an automated held pointer before allowing another owner',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242)
    const request=vi.spyOn(inside,'request').mockResolvedValue({ok:true})
    control.claim(7,'task-a')
    await control.input({windowId:7,kind:'pointer',phase:'down',button:0,x:0.2,y:0.3},undefined,'task-a')
    await control.input({windowId:7,kind:'pointer',phase:'move',button:0,x:0.8,y:0.7},undefined,'task-a')
    let released!:()=>void
    request.mockImplementationOnce(()=>new Promise(resolve=>{released=()=>resolve({ok:true})}))
    const pending=control.release('task-a')
    expect(()=>control.claim(7,'task-b')).toThrow('already controlled')
    expect(request).toHaveBeenLastCalledWith({windowId:7,kind:'pointer',phase:'up',button:0,x:0.8,y:0.7,mode:'input',expectedPid:4242,returnPid:undefined})
    released();await pending;control.claim(7,'task-b')
  })
  it('keeps ownership when pointer cleanup fails in a live window',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242)
    const request=vi.spyOn(inside,'request').mockResolvedValue({ok:true})
    control.claim(7,'task-a')
    await control.input({windowId:7,kind:'pointer',phase:'down',x:0.2,y:0.3},undefined,'task-a')
    request.mockRejectedValueOnce(new Error('Permission lost')).mockResolvedValueOnce([{windowId:7,pid:4242}])
    await expect(control.release('task-a')).rejects.toThrow('Permission lost')
    expect(()=>control.claim(7,'task-b')).toThrow('already controlled')
    request.mockRejectedValueOnce(new Error('Window closed')).mockResolvedValueOnce([])
    await control.release('task-a')
    expect(()=>control.claim(7,'task-b')).not.toThrow()
  })
  it('refuses screenshots from a reused or closed native window',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242)
    vi.spyOn(inside,'request').mockResolvedValue([{windowId:7,pid:4343}])
    const getSources=vi.fn();setSources(getSources)
    await expect(control.screenshot(7)).rejects.toThrow('window has closed')
    expect(getSources).not.toHaveBeenCalled()
  })
})

describe('native window capabilities',() => {
  it('grants control only through explicit selection, never enumeration or screenshots',async()=>{
    const control=new NativeControl(),inside=internals(control)
    vi.spyOn(inside,'request').mockResolvedValue([{windowId:7,pid:4242,appName:'TextEdit',title:'Untitled',width:800,height:600}])
    setSources(vi.fn(async()=>[source('window:7:0',{isEmpty:()=>false,toDataURL:()=>'',getSize:()=>({width:4,height:4}),toBitmap:()=>opaque(4,4,200),toPNG:()=>Buffer.from('png')})]))
    expect(await control.windows()).toHaveLength(1)
    expect(inside.allowed.size).toBe(0)
    await expect(control.input({windowId:7,kind:'text',text:'hi'})).rejects.toThrow('Select this window before controlling it.')
    await expect(control.screenshot(7)).rejects.toThrow('Select this window')
    expect(inside.allowed.size).toBe(0)
    await control.prepare('window:7:0')
    expect((await control.screenshot(7)).toString()).toBe('png')
  })
  it('crops screenshot borders that are proven against the window bounds',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242)
    const request=vi.spyOn(inside,'request').mockResolvedValue([{windowId:7,pid:4242,width:800,height:600}])
    const pixels=opaque(4,4,200)
    for(let index=0;index<16;index+=4) pixels[index+3]=0
    setSources(vi.fn(async()=>[source('window:7:0',{isEmpty:()=>false,getSize:()=>({width:4,height:4}),toBitmap:()=>pixels,toPNG:()=>Buffer.from('png')})]))
    const createFromBitmap=nativeImage.createFromBitmap as unknown as Mock
    createFromBitmap.mockClear()
    const png=await control.screenshot(7)
    expect(request).toHaveBeenCalledWith({mode:'windows'})
    const [bytes,options]=createFromBitmap.mock.calls[0] as [Buffer,{width:number;height:number;scaleFactor:number}]
    expect(options).toEqual({width:4,height:3,scaleFactor:1})
    expect(png.length).toBe(48)
    expect(bytes[0]).toBe(200);expect(bytes[3]).toBe(255)
  })
  it('keeps the full frame when a black border does not explain the aspect',async()=>{
    const control=new NativeControl(),inside=internals(control)
    inside.allowed.set(7,4242)
    vi.spyOn(inside,'request').mockResolvedValue([{windowId:7,pid:4242,width:800,height:800}])
    const pixels=opaque(4,4,200)
    for(let offset=48;offset<64;offset+=4) pixels[offset]=pixels[offset+1]=pixels[offset+2]=9
    setSources(vi.fn(async()=>[source('window:7:0',{isEmpty:()=>false,getSize:()=>({width:4,height:4}),toBitmap:()=>pixels,toPNG:()=>Buffer.from('png')})]))
    const createFromBitmap=nativeImage.createFromBitmap as unknown as Mock
    createFromBitmap.mockClear()
    expect((await control.screenshot(7)).toString()).toBe('png')
    expect(createFromBitmap).not.toHaveBeenCalled()
  })
  it('kills the helper and respawns it after a request timeout',async()=>{
    vi.useFakeTimers()
    const platform=Object.getOwnPropertyDescriptor(process,'platform')!
    Object.defineProperty(process,'platform',{value:'darwin'})
    try {
      const children:{kill:Mock;stdin:PassThrough}[]=[]
      mocked.spawn=()=>{ const child={stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill:vi.fn(),on:vi.fn()};children.push(child);return child }
      const control=new NativeControl()
      const failure=expect(control.icon('/Applications/TextEdit.app')).rejects.toThrow('timed out')
      await vi.advanceTimersByTimeAsync(10000)
      await failure
      expect(children).toHaveLength(1)
      expect(children[0].kill).toHaveBeenCalledTimes(1)
      void control.icon('/Applications/TextEdit.app').catch(()=>undefined)
      expect(children).toHaveLength(2)
      // Closing the helper's input lets it put docked windows back before it is stopped.
      control.dispose()
      expect(children[1].stdin.writableEnded).toBe(true)
      expect(children[1].kill).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(2000)
      expect(children[1].kill).toHaveBeenCalledTimes(1)
    } finally { Object.defineProperty(process,'platform',platform); vi.useRealTimers() }
  })
})

describe('window enumeration caching',() => {
  const metadata=[{windowId:7,pid:4242,appName:'TextEdit',title:'Untitled',width:800,height:600}]
  function cacheFixture() {
    const control=new NativeControl(),inside=internals(control)
    const request=vi.spyOn(inside,'request').mockResolvedValue(metadata)
    const getSources=vi.fn(async()=>[source('window:7:0',{isEmpty:()=>true,toDataURL:()=>''})])
    setSources(getSources)
    return { control, inside, request, getSources }
  }
  it('serves repeated window lists from a short-lived cache',async()=>{
    const { control, request, getSources } = cacheFixture()
    expect(await control.windows()).toHaveLength(1)
    expect(await control.windows()).toHaveLength(1)
    expect(request).toHaveBeenCalledTimes(1)
    expect(getSources).toHaveBeenCalledTimes(1)
  })
  it('lets prepare reuse a fresh enumeration instead of re-querying',async()=>{
    const { control, inside, request, getSources } = cacheFixture()
    await control.windows()
    await control.prepare('window:7:0')
    expect(request).toHaveBeenCalledTimes(1)
    expect(getSources).toHaveBeenCalledTimes(2)
    expect(inside.allowed.has(7)).toBe(true)
  })
  it('re-enumerates once the cache expires',async()=>{
    vi.useFakeTimers()
    try {
      const { control, request, getSources } = cacheFixture()
      vi.setSystemTime(1_000_000)
      await control.windows()
      vi.setSystemTime(1_000_000+1600)
      await control.windows()
      expect(request).toHaveBeenCalledTimes(2)
      expect(getSources).toHaveBeenCalledTimes(2)
    } finally { vi.useRealTimers() }
  })
  it('always captures a fresh source for the selected window',async()=>{
    const { control, getSources } = cacheFixture()
    await control.prepare('window:7:0')
    expect(getSources).toHaveBeenCalledTimes(1)
    await control.takeSource()
    expect(getSources).toHaveBeenCalledTimes(2)
    expect(await control.takeSource()).toBeUndefined()
    expect(getSources).toHaveBeenCalledTimes(2)
  })
  it('never replaces a prepared capability with another app process',async()=>{
    const {control,inside}=cacheFixture()
    inside.allowed.set(7,4343)
    await expect(control.prepare('window:7:0')).rejects.toThrow('window identity changed')
    expect(inside.allowed.get(7)).toBe(4343)
    expect(control.hasSelection()).toBe(false)
  })
})
