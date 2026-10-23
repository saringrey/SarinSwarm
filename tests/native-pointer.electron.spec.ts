import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,readFile,writeFile,mkdir,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {spawn,execFileSync} from 'node:child_process'

test('captured titled-window targets receive clicks and complete drags after resizing',async()=>{
  test.skip(process.platform!=='darwin','macOS window capture')
  test.setTimeout(90000)
  const folder=await realpath(await mkdtemp(tmpdir()+'/swarm-pointer-capture-')),bundle=folder+'/Pointer Fixture.app',log=folder+'/events.jsonl'
  const swift=(await readFile('tests/native-pointer-check.py','utf8')).match(/PROBE = r'''([\s\S]*?)'''/)![1]
  await mkdir(bundle+'/Contents/MacOS',{recursive:true})
  await writeFile(folder+'/Probe.swift',swift)
  await writeFile(log,'')
  await writeFile(bundle+'/Contents/Info.plist',`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleExecutable</key><string>probe</string><key>CFBundleIdentifier</key><string>dev.sarin.pointer-capture-fixture</string><key>CFBundleName</key><string>Pointer Fixture</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`)
  execFileSync('swiftc',[folder+'/Probe.swift','-o',bundle+'/Contents/MacOS/probe'])
  const probe=spawn('/usr/bin/open',['-n','-W',bundle,'--args',log,'1'],{stdio:'ignore'})
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:folder+'/home'};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch({args:['out/main/index.js'],env}),page=await app.firstWindow()
  const events=async()=> (await readFile(log,'utf8')).split('\n').filter(Boolean).map(line=>JSON.parse(line) as {kind:string;type:number;x:number;y:number;width:number;height:number})
  try {
    await expect.poll(async()=>readFile(log+'.state','utf8').then(JSON.parse).catch(()=>null)).not.toBeNull()
    const permissions=await page.evaluate(()=>window.swarm!.native.permissions())
    expect(permissions.accessibility,'Accessibility permission required for real window input').toBe(true)
    await app.evaluate(({ipcMain},path)=>{
      const fixture={id:'pointer-fixture',name:'Pointer Fixture',path,installed:true,source:'installed'}
      for(const channel of ['apps:list','apps:open'])ipcMain.removeHandler(channel)
      ipcMain.handle('apps:list',()=>[fixture])
      ipcMain.handle('apps:open',()=>fixture)
    },bundle)
    await page.getByRole('button',{name:'Skip to Workspace'}).click()
    await page.keyboard.press('Meta+Shift+k')
    await page.getByRole('button',{name:'Pointer Fixture',exact:true}).click()
    const pane=page.getByRole('region',{name:/ mirrored window$/}),video=pane.locator('video')
    await expect(pane.getByRole('img',{name:'Live',exact:true})).toBeVisible({timeout:15000})
    for(const size of [{width:1200,height:800},{width:900,height:1000}]) {
      await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size.width,size.height),size)
      // Locate the actual colored targets in captured pixels, including any title bar and capture padding.
      const markers=async()=>video.evaluate(element=>{
        const video=element as HTMLVideoElement,canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight
        if(!canvas.width || !canvas.height)return []
        const context=canvas.getContext('2d')!;context.drawImage(video,0,0)
        const pixels=context.getImageData(0,0,canvas.width,canvas.height).data
        const sums=[{x:0,y:0,n:0},{x:0,y:0,n:0},{x:0,y:0,n:0}]
        for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++) {
          const i=(y*canvas.width+x)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2]
          const channel=r>220 && g<40 && b<40 ? 0:g>220 && r<40 && b<40 ? 1:b>220 && r<40 && g<40 ? 2:-1
          if(channel>=0) {const sum=sums[channel];sum.x+=x;sum.y+=y;sum.n++}
        }
        if(sums.some(sum=>sum.n<16))return []
        const rect=video.getBoundingClientRect(),scale=Math.min(rect.width/canvas.width,rect.height/canvas.height)
        return sums.map(sum=>({x:rect.x+(rect.width-canvas.width*scale)/2+(sum.x/sum.n+.5)*scale,y:rect.y+(rect.height-canvas.height*scale)/2+(sum.y/sum.n+.5)*scale}))
      })
      await expect.poll(markers).toHaveLength(3)
      // Allow the app resize and two rendered frames to settle before sampling centers.
      await page.waitForTimeout(800)
      const points=await markers()
      for(const [index,point] of points.entries()) {
        const offset=(await events()).length
        await page.mouse.click(point.x,point.y)
        await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2)).toHaveLength(1)
        const hit=(await events()).slice(offset).find(value=>value.kind==='hit' && value.type===2)!
        const expected=[{x:.15,y:.2},{x:.5,y:.5},{x:.85,y:.8}][index]
        expect(Math.abs(hit.x-expected.x*hit.width),`target ${index} horizontal offset at ${size.width}x${size.height}`).toBeLessThan(3)
        expect(Math.abs(hit.y-expected.y*hit.height),`target ${index} vertical offset at ${size.width}x${size.height}`).toBeLessThan(3)
      }
      const offset=(await events()).length
      await page.mouse.move(points[0].x,points[0].y)
      await page.mouse.down()
      await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===1)).toHaveLength(1)
      expect((await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2),'native activation must not release the captured drag').toHaveLength(0)
      await page.mouse.move(points[2].x,points[2].y,{steps:8})
      await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===6).length).toBeGreaterThan(0)
      expect((await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2),'mouse-up must wait for renderer release').toHaveLength(0)
      await page.mouse.up()
      await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2)).toHaveLength(1)
      const drag=(await events()).slice(offset).filter(value=>value.kind==='hit' && [1,6,2].includes(value.type))
      expect(drag[0].type).toBe(1);expect(drag.at(-1)!.type).toBe(2)
      for(const hit of [drag.filter(value=>value.type===6).at(-1)!,drag.at(-1)!]) {
        expect(Math.abs(hit.x-.85*hit.width),`drag horizontal endpoint ${JSON.stringify(drag)}`).toBeLessThan(3)
        expect(Math.abs(hit.y-.8*hit.height),`drag vertical endpoint ${JSON.stringify(drag)}`).toBeLessThan(3)
      }
    }
  } finally {
    await test.info().attach('native-pointer-events',{body:await readFile(log),contentType:'application/x-ndjson'})
    await app.close()
    const exited=new Promise(resolve=>probe.once('exit',resolve))
    const state=await readFile(log+'.state','utf8').then(JSON.parse).catch(()=>null)
    if(state) {try {process.kill(state.pid)}catch(error) {if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error}}
    if(probe.exitCode===null)await exited
    await rm(folder,{recursive:true,force:true})
  }
})
