import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('app launch creates a live pane, chooses among windows, and cancels a late launch',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-app-launch-')
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch({args:['out/main/index.js'],env}),page=await app.firstWindow()
  try {
    // Exercise the real renderer/preload boundary without requiring TCC grants.
    await app.evaluate(({ipcMain})=>{
      const app={id:'fixture',name:'Pane Fixture',path:'/Applications/Pane Fixture.app',installed:true,source:'installed'}
      const first={id:'window:7:0',windowId:7,pid:123,title:'First window',appName:app.name,appPath:app.path}
      const state={windows:[first],opens:[] as boolean[],prepared:[] as string[],hold:false,release:()=>{},finished:0}
      ;(globalThis as any).launchFixture=state
      for(const channel of ['apps:list','apps:open','native:windows','native:prepare']) ipcMain.removeHandler(channel)
      ipcMain.handle('apps:list',()=>[app])
      ipcMain.handle('apps:open',async(_event,id,background)=>{
        if(id !== app.id) throw new Error('Unknown fixture app')
        state.opens.push(background)
        if(state.hold) await new Promise<void>(resolve=>{state.release=resolve})
        state.finished++;return app
      })
      ipcMain.handle('native:windows',()=>state.windows)
      ipcMain.handle('native:prepare',(_event,id)=>{state.prepared.push(id);throw new Error('Fixture stream offline')})
    })
    await page.getByRole('button',{name:'Skip'}).click()
    async function launch() {
      await page.keyboard.press('Meta+Shift+k')
      await page.getByRole('button',{name:/Pane Fixture/}).click()
    }
    const pane=page.getByRole('region',{name:'Pane Fixture mirrored window'})
    await launch()
    await expect(pane).toBeVisible()
    await expect(page.getByRole('dialog',{name:'Open macOS app'})).toHaveCount(0)
    await expect(pane.getByRole('alert')).toContainText('Fixture stream offline')
    expect(await app.evaluate(()=>(globalThis as any).launchFixture.opens)).toEqual([true])
    expect(await app.evaluate(()=>(globalThis as any).launchFixture.prepared)).toEqual(['window:7:0'])
    await pane.getByRole('button',{name:'Close Pane Fixture mirror'}).click()
    await app.evaluate(()=>{
      const state=(globalThis as any).launchFixture
      state.windows.push({...state.windows[0],id:'window:8:0',windowId:8,title:'Second window'})
    })
    await launch()
    const launcher=page.getByRole('dialog',{name:'Open macOS app'})
    await expect(launcher.getByRole('button',{name:'Mirror Pane Fixture: Second window'})).toBeVisible()
    await expect(pane).toHaveCount(0)
    await launcher.getByRole('button',{name:'Mirror Pane Fixture: Second window'}).click()
    await expect(pane.getByRole('alert')).toContainText('Fixture stream offline')
    expect(await app.evaluate(()=>(globalThis as any).launchFixture.prepared)).toEqual(['window:7:0','window:8:0'])
    await pane.getByRole('button',{name:'Close Pane Fixture mirror'}).click()
    await app.evaluate(()=>{const state=(globalThis as any).launchFixture;state.windows=state.windows.slice(0,1);state.hold=true})
    await launch()
    await expect.poll(()=>app.evaluate(()=>(globalThis as any).launchFixture.opens.length)).toBe(3)
    await launcher.getByRole('button',{name:'Close app launcher'}).click()
    await app.evaluate(()=>(globalThis as any).launchFixture.release())
    await expect.poll(()=>app.evaluate(()=>(globalThis as any).launchFixture.finished)).toBe(3)
    await expect(pane).toHaveCount(0)
    expect(await app.evaluate(()=>(globalThis as any).launchFixture.prepared)).toHaveLength(2)
  } finally {await app.close();await rm(home,{recursive:true,force:true})}
})

test('native input follows the clicked pane and ignores inactive hover, wheel, and keyboard',async()=>{
  const home=await mkdtemp(tmpdir()+'/swarm-native-input-')
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch({args:['out/main/index.js'],env}),page=await app.firstWindow()
  try {
    await app.evaluate(({ipcMain})=>{
      const apps=['First Fixture','Second Fixture'].map((name,i)=>({id:`fixture-${i}`,name,path:`/Applications/${name}.app`,installed:true,source:'installed'}))
      const windows=apps.map((app,i)=>({id:`window:${70+i}:0`,windowId:70+i,pid:123+i,title:app.name,appName:app.name,appPath:app.path,width:640,height:480}))
      const state={inputs:[] as Record<string,unknown>[]};(globalThis as any).inputFixture=state
      for(const channel of ['apps:list','apps:open','native:windows','native:prepare','native:permissions','native:resize','native:input']) ipcMain.removeHandler(channel)
      ipcMain.handle('apps:list',()=>apps)
      ipcMain.handle('apps:open',(_event,id)=>apps.find(app=>app.id===id))
      ipcMain.handle('native:windows',()=>windows)
      ipcMain.handle('native:prepare',()=>true)
      ipcMain.handle('native:permissions',()=>({accessibility:true,screen:'granted'}))
      ipcMain.handle('native:resize',()=>true)
      ipcMain.handle('native:input',(_event,input)=>{state.inputs.push(input);return true})
    })
    // Real video frames exercise pointer mapping without capturing user windows.
    await page.evaluate(()=>{
      navigator.mediaDevices.getDisplayMedia=async()=>{
        const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480
        const context=canvas.getContext('2d')!
        context.fillStyle='white';context.fillRect(0,0,640,480)
        const stream=canvas.captureStream(30),track=stream.getVideoTracks()[0]
        const timer=setInterval(()=>context.fillRect(0,0,640,480),30)
        track.addEventListener('ended',()=>clearInterval(timer))
        return stream
      }
    })
    await page.getByRole('button',{name:'Skip'}).click()
    for(const name of ['First Fixture','Second Fixture']) {
      await page.keyboard.press('Meta+Shift+k')
      await page.getByRole('button',{name:new RegExp(name)}).click()
      await expect(page.getByRole('region',{name:`${name} mirrored window`}).getByRole('img',{name:'Live',exact:true})).toBeVisible()
    }
    const first=page.getByLabel('Interact with First Fixture',{exact:true}),second=page.getByLabel('Interact with Second Fixture',{exact:true})
    const inputs=()=>app.evaluate(()=>(globalThis as any).inputFixture.inputs as {kind:string;windowId:number;phase?:string;text?:string}[])
    const clear=()=>app.evaluate(()=>{(globalThis as any).inputFixture.inputs=[]})
    await second.click()
    await expect.poll(async()=>(await inputs()).filter(input=>input.kind==='pointer' && input.phase==='down').at(-1)?.windowId).toBe(71)
    await clear()
    await first.hover()
    await page.mouse.wheel(0,40)
    await first.dispatchEvent('keydown',{key:'x',bubbles:true})
    await first.evaluate(element=>{const clipboardData=new DataTransfer();clipboardData.setData('text','inactive');element.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true}))})
    await page.waitForTimeout(100)
    expect(await inputs()).toEqual([])
    await first.click()
    await page.keyboard.type('a')
    await expect.poll(async()=>(await inputs()).find(input=>input.kind==='text')?.text).toBe('a')
    expect((await inputs()).every(input=>input.windowId===70)).toBe(true)
    await page.keyboard.press('Escape')
    await expect.poll(async()=>(await inputs()).some(input=>input.kind==='key' && (input as {key?:string}).key==='Escape')).toBe(true)
    await page.keyboard.type('c')
    await expect.poll(async()=>(await inputs()).filter(input=>input.kind==='text').at(-1)?.text).toBe('c')
    await clear()
    await second.hover()
    await page.mouse.wheel(0,40)
    await page.waitForTimeout(100)
    expect(await inputs()).toEqual([])
    await second.click()
    await page.keyboard.type('b')
    await expect.poll(async()=>(await inputs()).find(input=>input.kind==='text')?.text).toBe('b')
    expect((await inputs()).every(input=>input.windowId===71)).toBe(true)
  } finally {await app.close();await rm(home,{recursive:true,force:true})}
})
