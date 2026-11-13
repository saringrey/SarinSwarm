import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,readFile,writeFile,mkdir,rm,realpath,copyFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {spawn,execFileSync} from 'node:child_process'

test('current workspace isolates native receivers and verifies capture and playback progression',async()=>{
  test.skip(process.platform!=='darwin','macOS window capture')
  test.setTimeout(150000)
  const folder=await realpath(await mkdtemp(tmpdir()+'/swarm-pointer-capture-')),bundle=folder+'/Pointer Fixture.app',log=folder+'/events.jsonl',otherBundle=folder+'/Other Pointer Fixture.app',otherLog=folder+'/other-events.jsonl'
  let swift=(await readFile('tests/native-pointer-check.py','utf8')).match(/PROBE = r'''([\s\S]*?)'''/)![1]
  swift=swift.replace('import AppKit','import AppKit\nimport AVFoundation')
    .replace('let log = CommandLine.arguments[1]', 'let log = CommandLine.arguments[1]\nlet player = try! AVAudioPlayer(contentsOf: URL(fileURLWithPath: CommandLine.arguments[3]))\nplayer.numberOfLoops = -1; player.volume = 0.005; player.prepareToPlay(); player.play()')
    .replace('NSColor.darkGray.setFill();bounds.fill()', 'NSColor.darkGray.setFill();bounds.fill()\n  NSColor(calibratedWhite: 0.2 + 0.5 * (0.5 + 0.5 * sin(Date().timeIntervalSince1970 * 3)), alpha: 1).setFill();NSRect(x:10,y:10,width:30,height:30).fill()')
    .replace('let value:[String:Any]=[', 'windows.forEach {$0.contentView?.needsDisplay = true}\n let value:[String:Any]=["audioPlaying":player.isPlaying,"audioTime":player.currentTime,"audioDuration":player.duration,')
  execFileSync('python3',['-c', 'import wave,math,struct,sys; w=wave.open(sys.argv[1],"wb"); w.setparams((1,2,16000,16000*8,"NONE","not compressed")); w.writeframes(b"".join(struct.pack("<h",int(500*math.sin(i*2*math.pi*440/16000))) for i in range(16000*8))); w.close()',folder+'/tone.wav'])
  await mkdir(bundle+'/Contents/MacOS',{recursive:true})
  await writeFile(folder+'/Probe.swift',swift)
  await writeFile(log,'')
  await writeFile(bundle+'/Contents/Info.plist',`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleExecutable</key><string>probe</string><key>CFBundleIdentifier</key><string>dev.sarin.pointer-capture-fixture</string><key>CFBundleName</key><string>Pointer Fixture</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`)
  execFileSync('swiftc',[folder+'/Probe.swift','-o',bundle+'/Contents/MacOS/probe'])
  await mkdir(otherBundle+'/Contents/MacOS',{recursive:true})
  await copyFile(bundle+'/Contents/MacOS/probe',otherBundle+'/Contents/MacOS/probe')
  await writeFile(otherLog,'')
  await writeFile(otherBundle+'/Contents/Info.plist',(await readFile(bundle+'/Contents/Info.plist','utf8')).replaceAll('dev.sarin.pointer-capture-fixture','dev.sarin.pointer-capture-other').replaceAll('Pointer Fixture','Other Pointer Fixture'))
  const probe=spawn('/usr/bin/open',['-n','-W',bundle,'--args',log,'1',folder+'/tone.wav'],{stdio:'ignore'})
  const otherProbe=spawn('/usr/bin/open',['-n','-W',otherBundle,'--args',otherLog,'1',folder+'/tone.wav'],{stdio:'ignore'})
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:folder+'/home'};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch({...(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[]} : {args:['out/main/index.js']}),env}),page=await app.firstWindow()
  const diagnostics:string[]=[]
  app.process().stderr?.on('data',data=>diagnostics.push(String(data)))
  await app.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows())window.webContents.on('render-process-gone',(_event,details)=>process.stderr.write('NATIVE_RENDERER_GONE '+JSON.stringify(details)+'\n'))})
  page.on('crash',()=>diagnostics.push('Renderer page crashed'))
  page.on('close',()=>diagnostics.push('Renderer page closed'))
  page.on('pageerror',error=>diagnostics.push(error.stack??error.message))
  page.on('console',message=>{if(message.type()==='error'||message.text().startsWith('native.mapping'))diagnostics.push(message.text())})
  const events=async(path=log)=> (await readFile(path,'utf8')).split('\n').filter(Boolean).map(line=>JSON.parse(line) as {kind:string;type:number;x:number;y:number;width:number;height:number;source:number;window:number;text:string;foreground:number;frontOwner:number})
  const focusSwarm=async()=>{await app.evaluate(({BrowserWindow,app})=>{BrowserWindow.getAllWindows()[0].show();app.focus({steal:true});BrowserWindow.getAllWindows()[0].focus()});await expect.poll(async()=>JSON.parse(await readFile(otherLog+'.state','utf8')).foreground).toBe(app.process().pid)}
  try {
    await expect.poll(async()=>readFile(log+'.state','utf8').then(JSON.parse).catch(()=>null)).not.toBeNull()
    await expect.poll(async()=>readFile(otherLog+'.state','utf8').then(JSON.parse).catch(()=>null)).not.toBeNull()
    const otherBefore=(await events(otherLog)).length
    const permissions=await page.evaluate(()=>window.swarm!.native.permissions())
    expect(permissions.accessibility,'Accessibility permission required for real window input').toBe(true)
    await app.evaluate(({ipcMain},paths)=>{
      const fixture={id:'pointer-fixture',name:'Pointer Fixture',path:paths[0],installed:true,source:'installed'}
      const other={id:'other-pointer-fixture',name:'Other Pointer Fixture',path:paths[1],installed:true,source:'installed'}
      for(const channel of ['apps:list','apps:open'])ipcMain.removeHandler(channel)
      ipcMain.handle('apps:list',()=>[fixture,other])
      ipcMain.handle('apps:open',(_event,id)=>id==='other-pointer-fixture'?other:fixture)
    },[bundle,otherBundle])
    await page.evaluate(()=>localStorage.setItem('swarm.native.debug','1'))
    await focusSwarm()
    await page.getByRole('button',{name:'Skip',exact:true}).click()
    await page.keyboard.press('Meta+Shift+k')
    await page.getByRole('button',{name:'Pointer Fixture',exact:true}).click()
    const pane=page.getByRole('region',{name:'Pointer Fixture mirrored window',exact:true}),video=pane.locator('video')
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
        await focusSwarm()
        await page.mouse.click(point.x,point.y)
        await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2)).toHaveLength(1)
        const hit=(await events()).slice(offset).find(value=>value.kind==='hit' && value.type===2)!
        for(const delivered of (await events()).slice(offset).filter(value=>value.kind==='hit')) {
          expect(delivered.frontOwner,'the native window must not rise above Swarm during a click').toBe(app.process().pid)
        }
        const expected=[{x:.15,y:.2},{x:.5,y:.5},{x:.85,y:.8}][index]
        expect(Math.abs(hit.x-expected.x*hit.width),`target ${index} horizontal offset at ${size.width}x${size.height}`).toBeLessThan(3)
        expect(Math.abs(hit.y-expected.y*hit.height),`target ${index} vertical offset at ${size.width}x${size.height}`).toBeLessThan(3)
      }
      const offset=(await events()).length
      await focusSwarm()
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
    // Reproduce the observed Chromium capture loss while the renderer still owns a held drag.
    const targetSurface=pane.getByLabel('Interact with Pointer Fixture',{exact:true})
    await targetSurface.evaluate(element=>element.addEventListener('pointerdown',event=>{(element as HTMLElement).dataset.pointerId=String((event as PointerEvent).pointerId)},{once:true}))
    const captureRect=await video.boundingBox(),captureOffset=(await events()).length
    await page.mouse.move(captureRect!.x+captureRect!.width/2,captureRect!.y+captureRect!.height/2)
    await page.mouse.down()
    await expect.poll(async()=>(await events()).slice(captureOffset).filter(value=>value.kind==='hit'&&value.type===1)).toHaveLength(1)
    await targetSurface.evaluate(element=>element.releasePointerCapture(Number((element as HTMLElement).dataset.pointerId)))
    await page.mouse.move(captureRect!.x+captureRect!.width/2+2,captureRect!.y+captureRect!.height/2+2)
    await page.waitForTimeout(100)
    expect((await events()).slice(captureOffset).filter(value=>value.kind==='hit'&&value.type===2),'capture loss must not synthesize mouse-up').toHaveLength(0)
    await page.mouse.up()
    await expect.poll(async()=>(await events()).slice(captureOffset).filter(value=>value.kind==='hit'&&value.type===2)).toHaveLength(1)
    // A release must complete even if the displayed video loses its geometry mid-drag.
    await focusSwarm()
    const dragRect=await video.boundingBox(),dragOffset=(await events()).length
    await page.mouse.move(dragRect!.x+dragRect!.width/2,dragRect!.y+dragRect!.height/2)
    await page.mouse.down()
    await expect.poll(async()=>(await events()).slice(dragOffset).filter(value=>value.kind==='hit'&&value.type===1)).toHaveLength(1)
    await video.evaluate(element=>{element.style.width='0px';element.style.height='0px'})
    await page.mouse.up()
    await video.evaluate(element=>{element.style.width='100%';element.style.height='100%'})
    await expect.poll(async()=>(await events()).slice(dragOffset).filter(value=>value.kind==='hit'&&value.type===2)).toHaveLength(1)
    // Pointer capture must also deliver a release outside the pane and window.
    const outsideOffset=(await events()).length
    await page.mouse.move(dragRect!.x+dragRect!.width/2,dragRect!.y+dragRect!.height/2)
    await page.mouse.down()
    await expect.poll(async()=>(await events()).slice(outsideOffset).filter(value=>value.kind==='hit'&&value.type===1)).toHaveLength(1)
    await page.mouse.move(-20,-20,{steps:4})
    await page.mouse.up()
    await expect.poll(async()=>(await events()).slice(outsideOffset).filter(value=>value.kind==='received'&&value.type===2)).toHaveLength(1)
    const interaction=pane.getByLabel('Interact with Pointer Fixture', {exact:true})
    await focusSwarm()
    await interaction.focus()
    await page.keyboard.type('native-receiver-marker')
    await expect.poll(async()=>(await events()).filter(value=>value.kind==='hit' && value.type===10).map(value=>value.text).join('')).toContain('native-receiver-marker')
    const receiverBeforeMenu=JSON.parse(await readFile(log+'.state','utf8'))
    await page.keyboard.press('Meta+y')
    const menuActions=()=>readFile(log+'.menu','utf8').then(text=>text.trim().split('\n')).catch(()=>[])
    await expect.poll(menuActions).toEqual([`${receiverBeforeMenu.ids[0]},${app.process().pid}`])
    await page.evaluate(async windowId=>{
      const command=(await window.swarm!.native.menu(windowId)).find(item=>item.title==='Record shortcut')!
      await window.swarm!.native.input({windowId,kind:'menu',path:command.path,text:command.title})
    },receiverBeforeMenu.ids[0])
    await expect.poll(menuActions).toEqual(Array(2).fill(`${receiverBeforeMenu.ids[0]},${app.process().pid}`))
    const rect=await video.boundingBox()
    await page.mouse.move(rect!.x+rect!.width/2,rect!.y+rect!.height/2)
    await page.mouse.wheel(10,40)
    await expect.poll(async()=>(await events()).filter(value=>value.kind==='hit' && value.type===22).length).toBeGreaterThan(0)
    const frame=()=>video.evaluate(element=>{const v=element as HTMLVideoElement,c=document.createElement('canvas');c.width=40;c.height=40;const x=c.getContext('2d')!;x.drawImage(v,0,0,40,40);return [...x.getImageData(0,0,40,40).data].filter((_,i)=>i%4!==3).reduce((sum,v)=>sum+v,0)})
    const initial=await frame()
    await expect.poll(frame).not.toBe(initial)
    const stateBefore=JSON.parse(await readFile(log+'.state','utf8'))
    expect(stateBefore.audioPlaying).toBe(true)
    await page.waitForTimeout(600)
    const stateAfter=JSON.parse(await readFile(log+'.state','utf8'))
    expect(stateAfter.audioPlaying).toBe(true)
    expect((stateAfter.audioTime-stateBefore.audioTime+stateAfter.audioDuration)%stateAfter.audioDuration).toBeGreaterThan(.3)
    expect(stateAfter.foreground).toBe(app.process().pid)
    const helperPid=(await events()).find(value=>value.kind==='hit'&&value.type===2)!.source
    expect(helperPid).toBeGreaterThan(0)
    for(const event of (await events()).filter(value=>value.kind==='hit'&&value.source===helperPid)) {
      expect(event.foreground,'input must leave the user focused on Swarm').toBe(app.process().pid)
      expect(event.frontOwner,'clicks, drags, typing and scroll must stay behind Swarm').toBe(app.process().pid)
    }
    expect((await events(otherLog)).slice(otherBefore).filter(value=>value.source===helperPid)).toHaveLength(0)
    await page.keyboard.press('Meta+Shift+k')
    await page.getByRole('button',{name:'Other Pointer Fixture',exact:true}).click()
    const otherPane=page.getByRole('region',{name:'Other Pointer Fixture mirrored window',exact:true})
    await expect(otherPane.getByRole('img',{name:'Live',exact:true})).toBeVisible({timeout:15000})
    const firstOffset=(await events()).length
    const secondRect=await otherPane.locator('video').boundingBox()
    await focusSwarm()
    await page.mouse.click(secondRect!.x+secondRect!.width/2,secondRect!.y+secondRect!.height/2)
    await page.keyboard.type('other-receiver-marker')
    await expect.poll(async()=>(await events(otherLog)).filter(value=>value.kind==='hit' && value.type===10).map(value=>value.text).join('')).toContain('other-receiver-marker')
    expect((await events()).slice(firstOffset).filter(value=>value.source===helperPid)).toHaveLength(0)
    // Pause the real video renderer to prove missing-frame status and explicit reconnect recovery.
    await otherPane.locator('video').evaluate(element=>(element as HTMLVideoElement).pause())
    await expect(otherPane.getByRole('img',{name:'Stalled',exact:true})).toBeVisible({timeout:10000})
    await otherPane.getByRole('button',{name:'Reconnect mirror',exact:true}).click()
    await expect(otherPane.getByRole('img',{name:'Live',exact:true})).toBeVisible({timeout:15000})
    const receiver=JSON.parse(await readFile(log+'.state','utf8'))
    const staleOffset=(await events(otherLog)).length
    await writeFile(log+'.close','')
    await expect.poll(async()=>JSON.parse(await readFile(log+'.state','utf8')).ids).toHaveLength(0)
    await app.evaluate(({BrowserWindow,app})=>{app.focus({steal:true});BrowserWindow.getAllWindows()[0].focus()})
    await expect.poll(async()=>JSON.parse(await readFile(otherLog+'.state','utf8')).foreground).toBe(app.process().pid)
    await expect.poll(async()=>page.evaluate(async id=>(await window.swarm!.native.windows()).some(window=>window.windowId===id),receiver.ids[0])).toBe(false)
    const rejection=await page.evaluate(async id=>{try{await window.swarm!.native.input({windowId:id,kind:'text',text:'must-not-arrive'});return ''}catch(error){return String(error)}},receiver.ids[0])
    expect(rejection).toContain('closed')
    expect((await events(otherLog)).slice(staleOffset).filter(value=>value.source===helperPid)).toHaveLength(0)
  } finally {
    await test.info().attach('native-diagnostics',{body:diagnostics.join('\n'),contentType:'text/plain'})
    await test.info().attach('other-native-pointer-events',{body:await readFile(otherLog),contentType:'application/x-ndjson'})
    await test.info().attach('native-pointer-events',{body:await readFile(log),contentType:'application/x-ndjson'})
    if(!page.isClosed()) await page.screenshot({path:folder+'/failure.png'}).catch(()=>undefined)
    await app.close()
    const exited=new Promise(resolve=>probe.once('exit',resolve))
    const otherState=await readFile(otherLog+'.state','utf8').then(JSON.parse).catch(()=>null)
    if(otherState) {try {process.kill(otherState.pid)}catch(error) {if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error}}
    if(otherProbe.exitCode===null)await new Promise(resolve=>otherProbe.once('exit',resolve))
    const state=await readFile(log+'.state','utf8').then(JSON.parse).catch(()=>null)
    if(state) {try {process.kill(state.pid)}catch(error) {if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error}}
    if(probe.exitCode===null)await exited
    await rm(folder,{recursive:true,force:true})
  }
})
