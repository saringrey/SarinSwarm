# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: native-reliability-current.electron.spec.ts >> current workspace isolates native receivers and verifies capture and playback progression
- Location: tests/native-reliability-current.electron.spec.ts:6:1

# Error details

```
Error: target 2 horizontal offset at 1200x800

expect(received).toBeLessThan(expected)

Expected: < 3
Received:   25.569750976562545
```

# Test source

```ts
  1   | import {test,expect,_electron as electron} from '@playwright/test'
  2   | import {mkdtemp,readFile,writeFile,mkdir,rm,realpath,copyFile} from 'node:fs/promises'
  3   | import {tmpdir} from 'node:os'
  4   | import {spawn,execFileSync} from 'node:child_process'
  5   | 
  6   | test('current workspace isolates native receivers and verifies capture and playback progression',async()=>{
  7   |   test.skip(process.platform!=='darwin','macOS window capture')
  8   |   test.setTimeout(150000)
  9   |   const folder=await realpath(await mkdtemp(tmpdir()+'/swarm-pointer-capture-')),bundle=folder+'/Pointer Fixture.app',log=folder+'/events.jsonl',otherBundle=folder+'/Other Pointer Fixture.app',otherLog=folder+'/other-events.jsonl'
  10  |   let swift=(await readFile('tests/native-pointer-check.py','utf8')).match(/PROBE = r'''([\s\S]*?)'''/)![1]
  11  |   swift=swift.replace('import AppKit','import AppKit\nimport AVFoundation')
  12  |     .replace('let log = CommandLine.arguments[1]', 'let log = CommandLine.arguments[1]\nlet player = try! AVAudioPlayer(contentsOf: URL(fileURLWithPath: CommandLine.arguments[3]))\nplayer.numberOfLoops = -1; player.volume = 0.005; player.prepareToPlay(); player.play()')
  13  |     .replace('NSColor.darkGray.setFill();bounds.fill()', 'NSColor.darkGray.setFill();bounds.fill()\n  NSColor(calibratedWhite: 0.2 + 0.5 * (0.5 + 0.5 * sin(Date().timeIntervalSince1970 * 3)), alpha: 1).setFill();NSRect(x:10,y:10,width:30,height:30).fill()')
  14  |     .replace('let value:[String:Any]=[', 'windows.forEach {$0.contentView?.needsDisplay = true}\n let value:[String:Any]=["audioPlaying":player.isPlaying,"audioTime":player.currentTime,"audioDuration":player.duration,')
  15  |   execFileSync('python3',['-c', 'import wave,math,struct,sys; w=wave.open(sys.argv[1],"wb"); w.setparams((1,2,16000,16000*8,"NONE","not compressed")); w.writeframes(b"".join(struct.pack("<h",int(500*math.sin(i*2*math.pi*440/16000))) for i in range(16000*8))); w.close()',folder+'/tone.wav'])
  16  |   await mkdir(bundle+'/Contents/MacOS',{recursive:true})
  17  |   await writeFile(folder+'/Probe.swift',swift)
  18  |   await writeFile(log,'')
  19  |   await writeFile(bundle+'/Contents/Info.plist',`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleExecutable</key><string>probe</string><key>CFBundleIdentifier</key><string>dev.sarin.pointer-capture-fixture</string><key>CFBundleName</key><string>Pointer Fixture</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`)
  20  |   execFileSync('swiftc',[folder+'/Probe.swift','-o',bundle+'/Contents/MacOS/probe'])
  21  |   await mkdir(otherBundle+'/Contents/MacOS',{recursive:true})
  22  |   await copyFile(bundle+'/Contents/MacOS/probe',otherBundle+'/Contents/MacOS/probe')
  23  |   await writeFile(otherLog,'')
  24  |   await writeFile(otherBundle+'/Contents/Info.plist',(await readFile(bundle+'/Contents/Info.plist','utf8')).replaceAll('dev.sarin.pointer-capture-fixture','dev.sarin.pointer-capture-other').replaceAll('Pointer Fixture','Other Pointer Fixture'))
  25  |   const probe=spawn('/usr/bin/open',['-n','-W',bundle,'--args',log,'1',folder+'/tone.wav'],{stdio:'ignore'})
  26  |   const otherProbe=spawn('/usr/bin/open',['-n','-W',otherBundle,'--args',otherLog,'1',folder+'/tone.wav'],{stdio:'ignore'})
  27  |   const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:folder+'/home'};delete env.ELECTRON_RUN_AS_NODE
  28  |   const app=await electron.launch({...(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[]} : {args:['out/main/index.js']}),env}),page=await app.firstWindow()
  29  |   const diagnostics:string[]=[]
  30  |   app.process().stderr?.on('data',data=>diagnostics.push(String(data)))
  31  |   await app.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows())window.webContents.on('render-process-gone',(_event,details)=>process.stderr.write('NATIVE_RENDERER_GONE '+JSON.stringify(details)+'\n'))})
  32  |   page.on('crash',()=>diagnostics.push('Renderer page crashed'))
  33  |   page.on('close',()=>diagnostics.push('Renderer page closed'))
  34  |   page.on('pageerror',error=>diagnostics.push(error.stack??error.message))
  35  |   page.on('console',message=>{if(message.type()==='error')diagnostics.push(message.text())})
  36  |   const events=async(path=log)=> (await readFile(path,'utf8')).split('\n').filter(Boolean).map(line=>JSON.parse(line) as {kind:string;type:number;x:number;y:number;width:number;height:number;source:number;window:number;text:string})
  37  |   const focusSwarm=async()=>{await app.evaluate(({BrowserWindow,app})=>{BrowserWindow.getAllWindows()[0].show();app.focus({steal:true});BrowserWindow.getAllWindows()[0].focus()});await expect.poll(async()=>JSON.parse(await readFile(otherLog+'.state','utf8')).foreground).toBe(app.process().pid)}
  38  |   try {
  39  |     await expect.poll(async()=>readFile(log+'.state','utf8').then(JSON.parse).catch(()=>null)).not.toBeNull()
  40  |     await expect.poll(async()=>readFile(otherLog+'.state','utf8').then(JSON.parse).catch(()=>null)).not.toBeNull()
  41  |     const otherBefore=(await events(otherLog)).length
  42  |     const permissions=await page.evaluate(()=>window.swarm!.native.permissions())
  43  |     expect(permissions.accessibility,'Accessibility permission required for real window input').toBe(true)
  44  |     await app.evaluate(({ipcMain},paths)=>{
  45  |       const fixture={id:'pointer-fixture',name:'Pointer Fixture',path:paths[0],installed:true,source:'installed'}
  46  |       const other={id:'other-pointer-fixture',name:'Other Pointer Fixture',path:paths[1],installed:true,source:'installed'}
  47  |       for(const channel of ['apps:list','apps:open'])ipcMain.removeHandler(channel)
  48  |       ipcMain.handle('apps:list',()=>[fixture,other])
  49  |       ipcMain.handle('apps:open',(_event,id)=>id==='other-pointer-fixture'?other:fixture)
  50  |     },[bundle,otherBundle])
  51  |     await focusSwarm()
  52  |     await page.getByRole('button',{name:'Close launchpad',exact:true}).click()
  53  |     await page.keyboard.press('Meta+Shift+k')
  54  |     await page.getByRole('button',{name:'Pointer Fixture',exact:true}).click()
  55  |     const pane=page.getByRole('region',{name:'Pointer Fixture mirrored window',exact:true}),video=pane.locator('video')
  56  |     await expect(pane.getByRole('img',{name:'Live',exact:true})).toBeVisible({timeout:15000})
  57  |     for(const size of [{width:1200,height:800},{width:900,height:1000}]) {
  58  |       await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(size.width,size.height),size)
  59  |       // Locate the actual colored targets in captured pixels, including any title bar and capture padding.
  60  |       const markers=async()=>video.evaluate(element=>{
  61  |         const video=element as HTMLVideoElement,canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight
  62  |         if(!canvas.width || !canvas.height)return []
  63  |         const context=canvas.getContext('2d')!;context.drawImage(video,0,0)
  64  |         const pixels=context.getImageData(0,0,canvas.width,canvas.height).data
  65  |         const sums=[{x:0,y:0,n:0},{x:0,y:0,n:0},{x:0,y:0,n:0}]
  66  |         for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++) {
  67  |           const i=(y*canvas.width+x)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2]
  68  |           const channel=r>220 && g<40 && b<40 ? 0:g>220 && r<40 && b<40 ? 1:b>220 && r<40 && g<40 ? 2:-1
  69  |           if(channel>=0) {const sum=sums[channel];sum.x+=x;sum.y+=y;sum.n++}
  70  |         }
  71  |         if(sums.some(sum=>sum.n<16))return []
  72  |         const rect=video.getBoundingClientRect(),scale=Math.min(rect.width/canvas.width,rect.height/canvas.height)
  73  |         return sums.map(sum=>({x:rect.x+(rect.width-canvas.width*scale)/2+(sum.x/sum.n+.5)*scale,y:rect.y+(rect.height-canvas.height*scale)/2+(sum.y/sum.n+.5)*scale}))
  74  |       })
  75  |       await expect.poll(markers).toHaveLength(3)
  76  |       // Allow the app resize and two rendered frames to settle before sampling centers.
  77  |       await page.waitForTimeout(800)
  78  |       const points=await markers()
  79  |       for(const [index,point] of points.entries()) {
  80  |         const offset=(await events()).length
  81  |         await focusSwarm()
  82  |         await page.mouse.click(point.x,point.y)
  83  |         await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2)).toHaveLength(1)
  84  |         const hit=(await events()).slice(offset).find(value=>value.kind==='hit' && value.type===2)!
  85  |         const expected=[{x:.15,y:.2},{x:.5,y:.5},{x:.85,y:.8}][index]
> 86  |         expect(Math.abs(hit.x-expected.x*hit.width),`target ${index} horizontal offset at ${size.width}x${size.height}`).toBeLessThan(3)
      |                                                                                                                          ^ Error: target 2 horizontal offset at 1200x800
  87  |         expect(Math.abs(hit.y-expected.y*hit.height),`target ${index} vertical offset at ${size.width}x${size.height}`).toBeLessThan(3)
  88  |       }
  89  |       const offset=(await events()).length
  90  |       await focusSwarm()
  91  |       await page.mouse.move(points[0].x,points[0].y)
  92  |       await page.mouse.down()
  93  |       await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===1)).toHaveLength(1)
  94  |       expect((await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2),'native activation must not release the captured drag').toHaveLength(0)
  95  |       await page.mouse.move(points[2].x,points[2].y,{steps:8})
  96  |       await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===6).length).toBeGreaterThan(0)
  97  |       expect((await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2),'mouse-up must wait for renderer release').toHaveLength(0)
  98  |       await page.mouse.up()
  99  |       await expect.poll(async()=>(await events()).slice(offset).filter(value=>value.kind==='hit' && value.type===2)).toHaveLength(1)
  100 |       const drag=(await events()).slice(offset).filter(value=>value.kind==='hit' && [1,6,2].includes(value.type))
  101 |       expect(drag[0].type).toBe(1);expect(drag.at(-1)!.type).toBe(2)
  102 |       for(const hit of [drag.filter(value=>value.type===6).at(-1)!,drag.at(-1)!]) {
  103 |         expect(Math.abs(hit.x-.85*hit.width),`drag horizontal endpoint ${JSON.stringify(drag)}`).toBeLessThan(3)
  104 |         expect(Math.abs(hit.y-.8*hit.height),`drag vertical endpoint ${JSON.stringify(drag)}`).toBeLessThan(3)
  105 |       }
  106 |     }
  107 |     // Reproduce the observed Chromium capture loss while the renderer still owns a held drag.
  108 |     const targetSurface=pane.getByLabel('Interact with Pointer Fixture',{exact:true})
  109 |     await targetSurface.evaluate(element=>element.addEventListener('pointerdown',event=>{(element as HTMLElement).dataset.pointerId=String((event as PointerEvent).pointerId)},{once:true}))
  110 |     const captureRect=await video.boundingBox(),captureOffset=(await events()).length
  111 |     await page.mouse.move(captureRect!.x+captureRect!.width/2,captureRect!.y+captureRect!.height/2)
  112 |     await page.mouse.down()
  113 |     await expect.poll(async()=>(await events()).slice(captureOffset).filter(value=>value.kind==='hit'&&value.type===1)).toHaveLength(1)
  114 |     await targetSurface.evaluate(element=>element.releasePointerCapture(Number((element as HTMLElement).dataset.pointerId)))
  115 |     await page.mouse.move(captureRect!.x+captureRect!.width/2+2,captureRect!.y+captureRect!.height/2+2)
  116 |     await page.waitForTimeout(100)
  117 |     expect((await events()).slice(captureOffset).filter(value=>value.kind==='hit'&&value.type===2),'capture loss must not synthesize mouse-up').toHaveLength(0)
  118 |     await page.mouse.up()
  119 |     await expect.poll(async()=>(await events()).slice(captureOffset).filter(value=>value.kind==='hit'&&value.type===2)).toHaveLength(1)
  120 |     // A release must complete even if the displayed video loses its geometry mid-drag.
  121 |     await focusSwarm()
  122 |     const dragRect=await video.boundingBox(),dragOffset=(await events()).length
  123 |     await page.mouse.move(dragRect!.x+dragRect!.width/2,dragRect!.y+dragRect!.height/2)
  124 |     await page.mouse.down()
  125 |     await expect.poll(async()=>(await events()).slice(dragOffset).filter(value=>value.kind==='hit'&&value.type===1)).toHaveLength(1)
  126 |     await video.evaluate(element=>{element.style.width='0px';element.style.height='0px'})
  127 |     await page.mouse.up()
  128 |     await video.evaluate(element=>{element.style.width='100%';element.style.height='100%'})
  129 |     await expect.poll(async()=>(await events()).slice(dragOffset).filter(value=>value.kind==='hit'&&value.type===2)).toHaveLength(1)
  130 |     // Pointer capture must also deliver a release outside the pane and window.
  131 |     const outsideOffset=(await events()).length
  132 |     await page.mouse.move(dragRect!.x+dragRect!.width/2,dragRect!.y+dragRect!.height/2)
  133 |     await page.mouse.down()
  134 |     await expect.poll(async()=>(await events()).slice(outsideOffset).filter(value=>value.kind==='hit'&&value.type===1)).toHaveLength(1)
  135 |     await page.mouse.move(-20,-20,{steps:4})
  136 |     await page.mouse.up()
  137 |     await expect.poll(async()=>(await events()).slice(outsideOffset).filter(value=>value.kind==='received'&&value.type===2)).toHaveLength(1)
  138 |     const interaction=pane.getByLabel('Interact with Pointer Fixture', {exact:true})
  139 |     await focusSwarm()
  140 |     await interaction.focus()
  141 |     await page.keyboard.type('native-receiver-marker')
  142 |     await expect.poll(async()=>(await events()).filter(value=>value.kind==='hit' && value.type===10).map(value=>value.text).join('')).toContain('native-receiver-marker')
  143 |     const rect=await video.boundingBox()
  144 |     await page.mouse.move(rect!.x+rect!.width/2,rect!.y+rect!.height/2)
  145 |     await page.mouse.wheel(10,40)
  146 |     await expect.poll(async()=>(await events()).filter(value=>value.kind==='hit' && value.type===22).length).toBeGreaterThan(0)
  147 |     const frame=()=>video.evaluate(element=>{const v=element as HTMLVideoElement,c=document.createElement('canvas');c.width=40;c.height=40;const x=c.getContext('2d')!;x.drawImage(v,0,0,40,40);return [...x.getImageData(0,0,40,40).data].filter((_,i)=>i%4!==3).reduce((sum,v)=>sum+v,0)})
  148 |     const initial=await frame()
  149 |     await expect.poll(frame).not.toBe(initial)
  150 |     const stateBefore=JSON.parse(await readFile(log+'.state','utf8'))
  151 |     expect(stateBefore.audioPlaying).toBe(true)
  152 |     await page.waitForTimeout(600)
  153 |     const stateAfter=JSON.parse(await readFile(log+'.state','utf8'))
  154 |     expect(stateAfter.audioPlaying).toBe(true)
  155 |     expect((stateAfter.audioTime-stateBefore.audioTime+stateAfter.audioDuration)%stateAfter.audioDuration).toBeGreaterThan(.3)
  156 |     expect(stateAfter.foreground).toBe(app.process().pid)
  157 |     const helperPid=(await events()).find(value=>value.kind==='hit'&&value.type===2)!.source
  158 |     expect(helperPid).toBeGreaterThan(0)
  159 |     expect((await events(otherLog)).slice(otherBefore).filter(value=>value.source===helperPid)).toHaveLength(0)
  160 |     await page.keyboard.press('Meta+Shift+k')
  161 |     await page.getByRole('button',{name:'Other Pointer Fixture',exact:true}).click()
  162 |     const otherPane=page.getByRole('region',{name:'Other Pointer Fixture mirrored window',exact:true})
  163 |     await expect(otherPane.getByRole('img',{name:'Live',exact:true})).toBeVisible({timeout:15000})
  164 |     const firstOffset=(await events()).length
  165 |     const secondRect=await otherPane.locator('video').boundingBox()
  166 |     await focusSwarm()
  167 |     await page.mouse.click(secondRect!.x+secondRect!.width/2,secondRect!.y+secondRect!.height/2)
  168 |     await page.keyboard.type('other-receiver-marker')
  169 |     await expect.poll(async()=>(await events(otherLog)).filter(value=>value.kind==='hit' && value.type===10).map(value=>value.text).join('')).toContain('other-receiver-marker')
  170 |     expect((await events()).slice(firstOffset).filter(value=>value.source===helperPid)).toHaveLength(0)
  171 |     // Pause the real video renderer to prove missing-frame status and explicit reconnect recovery.
  172 |     await otherPane.locator('video').evaluate(element=>(element as HTMLVideoElement).pause())
  173 |     await expect(otherPane.getByRole('img',{name:'Stalled',exact:true})).toBeVisible({timeout:10000})
  174 |     await otherPane.getByRole('button',{name:'Reconnect mirror',exact:true}).click()
  175 |     await expect(otherPane.getByRole('img',{name:'Live',exact:true})).toBeVisible({timeout:15000})
  176 |     const receiver=JSON.parse(await readFile(log+'.state','utf8'))
  177 |     const staleOffset=(await events(otherLog)).length
  178 |     await writeFile(log+'.close','')
  179 |     await expect.poll(async()=>JSON.parse(await readFile(log+'.state','utf8')).ids).toHaveLength(0)
  180 |     await app.evaluate(({BrowserWindow,app})=>{app.focus({steal:true});BrowserWindow.getAllWindows()[0].focus()})
  181 |     await expect.poll(async()=>JSON.parse(await readFile(otherLog+'.state','utf8')).foreground).toBe(app.process().pid)
  182 |     await expect.poll(async()=>page.evaluate(async id=>(await window.swarm!.native.windows()).some(window=>window.windowId===id),receiver.ids[0])).toBe(false)
  183 |     const rejection=await page.evaluate(async id=>{try{await window.swarm!.native.input({windowId:id,kind:'text',text:'must-not-arrive'});return ''}catch(error){return String(error)}},receiver.ids[0])
  184 |     expect(rejection).toContain('closed')
  185 |     expect((await events(otherLog)).slice(staleOffset).filter(value=>value.source===helperPid)).toHaveLength(0)
  186 |   } finally {
```