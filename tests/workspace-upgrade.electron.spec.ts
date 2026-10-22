import { test, expect, _electron as electron } from '@playwright/test'
import {mkdtemp,mkdir,rm,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import { aspectClose } from '../src/shared/pointer-mapping'
test('visual launcher, settings sections, and header snapping preserve a running PTY',async () => {
  const home = await mkdtemp(tmpdir()+'/swarm-upgrade-')
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string] => entry[1] !== undefined)),SWARM_TEST_USER_DATA:home};delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env})
  const page = await app.firstWindow()
  const errors: string[]=[];page.on('pageerror',error=>errors.push(error.message))
  try {
    const setup=page.getByRole('dialog',{name:"Sarin's Swarm setup"})
    await setup.getByRole('button',{name:'Set up later'}).click()
    if(await page.getByRole('button',{name:'Expand sidebar',exact:true}).isVisible()) await page.getByRole('button',{name:'Expand sidebar',exact:true}).click()
    await page.getByRole('button',{name:'Toggle info sidebar',exact:true}).click()
    const rail=page.getByRole('navigation',{name:'Agents'}),projects=rail.getByRole('button',{name:'Projects',exact:true})
    await expect(projects).toHaveAttribute('aria-expanded','false')
    await projects.click()
    await expect(rail.getByRole('button',{name:'Open or create project',exact:true})).toBeVisible()
    await projects.click()
    await page.getByRole('button',{name:'Add agent',exact:true}).click()
    await page.getByRole('menuitem',{name:'Mac Apps',exact:true}).click()
    const launchpad=page.getByRole('dialog',{name:'Open macOS app'})
    await expect(launchpad.getByRole('button',{name:'Add app',exact:true})).toBeVisible()
    await launchpad.getByRole('radio',{name:'Agents',exact:true}).click()
    await launchpad.getByRole('button',{name:'Add Local shell',exact:true}).click()
    await page.getByRole('button',{name:'Agent 1 launch',exact:true}).click()
    await expect(page.getByRole('button',{name:'Agent 1 restart',exact:true})).toBeVisible()
    const sessionPromise=page.evaluate(()=>new Promise<string>(resolve=>{const off=window.swarm!.pty.onData(event=>{off();resolve(event.id)})}))
    await page.getByRole('textbox',{name:'Terminal input'}).press('Enter')
    const sessionId=await sessionPromise
    // The initial shell prompt is already emitted; identify it by triggering output.
    expect(sessionId).toBeTruthy()
    await page.getByRole('button',{name:'Add agent',exact:true}).click()
    await page.getByRole('menuitem',{name:'Local shell',exact:true}).click()
    await rail.getByRole('button',{name:/^02\s+Local shell/}).click()
    const tower=page.getByRole('complementary',{name:'Swarm control tower'})
    await expect(tower.getByRole('region',{name:'Selected agent context'})).toContainText('Agent 2')
    await rail.getByRole('button',{name:/^Agents\s+2$/}).click()
    await expect(rail.getByRole('textbox',{name:'Filter agents'})).toHaveCount(0)
    await rail.getByRole('button',{name:/^Agents\s+2$/}).click()
    const terminal=page.getByRole('region',{name:'Agent 1 terminal'})
    const inputHeight=await terminal.locator('.xterm').evaluate(node=>node.clientHeight)
    await terminal.getByRole('button',{name:'Agent 1 hide controls',exact:true}).click()
    await expect(terminal.getByRole('button',{name:'Agent 1 restart',exact:true})).toHaveCount(0)
    await expect(page.getByRole('button',{name:'Agent 2 launch',exact:true})).toBeVisible()
    await expect.poll(()=>terminal.locator('.xterm').evaluate(node=>node.clientHeight)).toBeGreaterThan(inputHeight)
    const collapsedOutput=page.evaluate(id=>new Promise<string>(resolve=>{let text='';const off=window.swarm!.pty.onData(event=>{if(event.id===id)text+=event.data});setTimeout(()=>{off();resolve(text)},1000)}),sessionId)
    await terminal.getByRole('textbox',{name:'Terminal input'}).fill("printf 'COLLAPSED-PTY-ALIVE\\n'")
    await terminal.getByRole('textbox',{name:'Terminal input'}).press('Enter')
    expect(await collapsedOutput).toContain('COLLAPSED-PTY-ALIVE')
    await terminal.getByRole('button',{name:'Agent 1 show controls',exact:true}).click()
    await rail.getByRole('button',{name:'Expand Spectrum',exact:true}).click()
    await expect(page.getByRole('navigation',{name:'Agents'}).getByRole('region',{name:'Spectrum',exact:true})).toBeVisible()
    await expect(tower.getByRole('button',{name:/^Agents ·/})).toHaveAttribute('aria-expanded','true')
    await expect(tower.getByRole('region',{name:'Agents'})).toContainText('Local shell')
    await rail.getByRole('button',{name:'Settings',exact:true}).click()
    const settings=page.getByRole('dialog',{name:'Settings'})
    for(const section of ['Layout Defaults','Appearance','Account','Connections','Skills','Automation']) await expect(settings.locator('button,a').filter({hasText:new RegExp(`^${section}$`)})).toBeVisible()
    await settings.getByRole('button',{name:'Close settings'}).click()
    await expect(page.locator('.dv-tabs-and-actions-container').filter({visible:true})).toHaveCount(0)
    const header=page.locator('[data-pane-drag]').first(),box=await header.boundingBox()
    await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.down();await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2+20)
    const chooser=page.getByRole('dialog',{name:'Rework layout'})
    await expect(chooser).toBeVisible()
    await page.screenshot({path:'docs/rework-layout.png'})
    const rows=await chooser.getByRole('button',{name:'Rows',exact:true}).boundingBox()
    await page.mouse.move(rows!.x+rows!.width/2,rows!.y+rows!.height/2);await page.mouse.up()
    await expect(chooser).toHaveCount(0)
    await expect(page.getByRole('button',{name:'Agent 1 restart',exact:true})).toBeVisible()
    const output=page.evaluate(id=>new Promise<string>(resolve=>{let text='';const off=window.swarm!.pty.onData(event=>{if(event.id===id)text+=event.data});setTimeout(()=>{off();resolve(text)},1500)}),sessionId)
    await terminal.getByRole('textbox',{name:'Terminal input'}).fill("printf 'SNAP-PTY-ALIVE\\n'")
    await terminal.getByRole('textbox',{name:'Terminal input'}).press('Enter')
    expect(await output).toContain('SNAP-PTY-ALIVE')
    const permissions=await page.evaluate(()=>window.swarm!.native.permissions())
    expect(typeof permissions.accessibility).toBe('boolean')
    expect(permissions.screen).toBeTruthy()
    await page.screenshot({path:'docs/workspace-upgrade.png'})
    await mkdir(home+'/second')
    await page.evaluate(home => {
      const agent={preset:'zsh',task:'',custom:''}
      const first={name:'First project',path:home,agents:[agent],updatedAt:1}
      const second={name:'Second project',path:home+'/second',agents:[agent,agent],updatedAt:2}
      localStorage.setItem('swarm.v1.projects',JSON.stringify({completed:true,current:first,recent:[first,second]}))
      localStorage.setItem('swarm.v1.preferences',JSON.stringify({startup:'project',startupVersion:1,navigation:'expanded',inspector:true,spectrumExpanded:true}))
    },home)
    await page.reload()
    await expect(projects).toHaveAttribute('aria-expanded','false')
    await projects.click()
    await rail.getByRole('button',{name:'Second project',exact:true}).click()
    await expect(page.getByRole('region',{name:/^Agent \d+ terminal$/})).toHaveCount(2)
    await tower.getByRole('button',{name:'Workspace details',exact:true}).click()
    await expect(tower.getByRole('region',{name:'Workspace',exact:true})).toContainText('Second project')
    await page.getByRole('button',{name:'Agent 1 launch',exact:true}).click()
    await expect(page.getByRole('button',{name:'Agent 1 restart',exact:true})).toBeVisible()
    page.once('dialog',dialog=>void dialog.dismiss())
    await rail.getByRole('button',{name:'First project',exact:true}).click()
    await expect(page.getByRole('button',{name:'Agent 1 restart',exact:true})).toBeVisible()
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.projects')!).current.name)).toBe('Second project')
    page.once('dialog',dialog=>void dialog.accept())
    await rail.getByRole('button',{name:'First project',exact:true}).click()
    await expect(page.getByRole('region',{name:/^Agent \d+ terminal$/})).toHaveCount(1)
    await expect(page.getByRole('button',{name:'Agent 1 launch',exact:true})).toBeVisible()
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1100,800))
    await expect(page.getByRole('complementary',{name:'Swarm control tower'})).toHaveCount(0)
    const width=(await page.locator('#swarm-workspace').boundingBox())!.width
    await page.getByRole('button',{name:'Toggle info sidebar',exact:true}).click()
    await expect(page.getByRole('complementary',{name:'Swarm control tower'})).toBeVisible()
    expect((await page.locator('#swarm-workspace').boundingBox())!.width).toBe(width)
    expect(errors).toEqual([])
  } finally {await app.close();await rm(home,{recursive:true,force:true})}
})

test('a native app streams real frames and accepts mouse, text, and save shortcuts',async () => {
  test.skip(process.platform !== 'darwin','macOS native capture')
  const home=await mkdtemp(tmpdir()+'/swarm-live-test-')
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string] => entry[1] !== undefined)),SWARM_TEST_USER_DATA:home};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env}),page=await app.firstWindow()
  const title=`SWARM-LIVE-${Date.now()}`,file=home+'/'+title+'.txt'
  try {
    const permissions=await page.evaluate(()=>window.swarm!.native.permissions())
    test.skip(permissions.screen !== 'granted' || !permissions.accessibility,'Grant Screen Recording and Accessibility to test live control.')
    // One unbroken word stream: every wrapped row fills the width, so the
    // off-center geometry clicks below always land on real text.
    await writeFile(file,Array.from({length:4000},(_,index)=>`w${String(index+1).padStart(4,'0')}`).join(' '))
    await writeFile(home+'/SECOND-'+title+'.txt','Other document')
    execFileSync('open',['-n','-a','TextEdit',file,home+'/SECOND-'+title+'.txt'])
    await app.evaluate(({app,BrowserWindow})=>{app.focus({steal:true});BrowserWindow.getAllWindows()[0].focus()})
    await page.getByRole('button',{name:'Set up later'}).click()
    await page.keyboard.press('Meta+Shift+k')
    await page.getByRole('textbox',{name:'Find an app',exact:true}).fill('TextEdit')
    await page.getByRole('button',{name:'TextEdit',exact:true}).click()
    const choice=page.getByRole('button',{name:'Mirror TextEdit: '+title+'.txt',exact:true})
    await choice.waitFor({timeout:15000})
    await choice.click()
    const video=page.locator('video').first()
    // ScreenCaptureKit's first frame can outlast the generic five-second
    // assertion window on a newly rebuilt app. Keep the wait bounded and
    // report the real capture state if it never starts.
    await expect.poll(()=>video.evaluate(video=>(video as HTMLVideoElement).videoWidth),{timeout:15000}).toBeGreaterThan(100).catch(async error=>{
      console.log('Capture status:',await page.getByRole('alert').allTextContents())
      console.log('Video state:',await video.evaluate(video=>({error:(video as HTMLVideoElement).error?.message,ready:(video as HTMLVideoElement).readyState,stream:!!(video as HTMLVideoElement).srcObject})))
      throw error
    })
    const time=await video.evaluate(video=>(video as HTMLVideoElement).currentTime)
    await page.getByRole('button',{name:'TextEdit hide controls',exact:true}).click()
    await expect(page.getByRole('button',{name:'Reconnect mirror',exact:true})).toHaveCount(0)
    await expect.poll(()=>video.evaluate(video=>(video as HTMLVideoElement).currentTime)).toBeGreaterThan(time)
    await expect(page.getByText('Mouse · keyboard · paste',{exact:true})).toBeVisible()
    const input=page.getByLabel('Interact with TextEdit',{exact:true})
    await app.evaluate(({app,BrowserWindow})=>{app.focus({steal:true});BrowserWindow.getAllWindows()[0].focus()})
    await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isFocused())).toBe(true)
    // Off-center geometry: a click must land where the pointer shows. The
    // caret TextEdit reports through Accessibility is ground truth.
    const geometryWindow=(await page.evaluate(async title=>(await window.swarm!.native.windows()).find(item=>item.title === title+'.txt'),title))!
    await page.getByRole('button',{name:'TextEdit pane options',exact:true}).click()
    await page.getByRole('menuitem',{name:'Keep current window size',exact:true}).click()
    await page.evaluate(size=>window.swarm!.native.resize(size),{windowId:geometryWindow.windowId,width:800,height:600})
    const intrinsicsOf=()=>video.evaluate(node=>{const media=node as HTMLVideoElement;return `${media.videoWidth}x${media.videoHeight}`})
    const settled=await intrinsicsOf()
    await expect.poll(intrinsicsOf,{timeout:10000,intervals:[200]}).not.toBe(settled).catch(()=>undefined)
    let stable=0,previous=''
    await expect.poll(async()=>{const size=await intrinsicsOf();stable=size===previous?stable+1:0;previous=size;return stable},{timeout:15000,intervals:[200]}).toBeGreaterThanOrEqual(4)
    await page.waitForTimeout(500)
    const bounds=(await page.evaluate(async()=>window.swarm!.native.windows())).find(item=>item.windowId === geometryWindow.windowId)!
    const intrinsics=await video.evaluate(node=>{const media=node as HTMLVideoElement;return {width:media.videoWidth,height:media.videoHeight}})
    const box=(await input.boundingBox())!
    const scale=Math.min(box.width/intrinsics.width,box.height/intrinsics.height)
    const frame={x:box.x+(box.width-intrinsics.width*scale)/2,y:box.y+(box.height-intrinsics.height*scale)/2,width:intrinsics.width*scale,height:intrinsics.height*scale}
    console.log('Native geometry frame:',{bounds:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height},intrinsics,box,frame})
    expect(aspectClose(intrinsics.width/intrinsics.height,bounds.width!/bounds.height!),`frame ${intrinsics.width}×${intrinsics.height} vs window bounds ${bounds.width}×${bounds.height}`).toBe(true)
    for(const [fx,fy] of [[0.5,0.5],[0.25,0.25],[0.75,0.25],[0.25,0.75],[0.75,0.75]] as const) {
      await page.mouse.click(frame.x+fx*frame.width,frame.y+fy*frame.height)
      // Swift treats clicks within 4pt/0.4s as one gesture; the 500ms pause and
      // far-apart points keep every probe a single click that places a caret.
      await page.waitForTimeout(500)
      const caret=await page.evaluate(id=>window.swarm!.native.caret(id).catch(()=>null),geometryWindow.windowId)
      expect(caret,'caret probe').not.toBeNull()
      const expected={x:bounds.x!+fx*bounds.width!,y:bounds.y!+fy*bounds.height!}
      console.log('Native geometry probe:',{fx,fy,caret,expected})
      expect(Math.abs(caret!.x-expected.x)).toBeLessThanOrEqual(8)
      // TextEdit reports glyph bounds above the insertion line; the native event probe checks exact coordinates separately.
      expect(caret!.y).toBeGreaterThanOrEqual(expected.y-caret!.height*2-6)
      expect(caret!.y).toBeLessThanOrEqual(expected.y+6)
    }
    await page.getByRole('button',{name:'TextEdit pane options',exact:true}).click()
    await page.getByRole('menuitem',{name:'Resize app to pane',exact:true}).click()
    await input.click();await input.press('Meta+a')
    // Esc is the way out of keyboard control; the surface keeps focus, so a
    // cockpit chord afterwards proves the mirror no longer swallows it.
    await input.press('Escape')
    await expect(page.getByText('Live view · input paused',{exact:true})).toBeVisible()
    await page.keyboard.press('Meta+/')
    await expect(page.getByRole('dialog',{name:'Keyboard shortcuts'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog',{name:'Keyboard shortcuts'})).toHaveCount(0)
    // Resume control from the pane menu so the typing below still lands.
    await page.getByRole('button',{name:'TextEdit pane options',exact:true}).click()
    await page.getByRole('menuitem',{name:'Enable input',exact:true}).click()
    await expect(page.getByText('Mouse · keyboard · paste',{exact:true})).toBeVisible()
    await input.click();await input.press('Meta+a')
    for(const letter of 'LIVE MIRROR VERIFIED') await input.press(letter === ' ' ? 'Space':letter)
    await page.getByRole('button',{name:'TextEdit app menu',exact:true}).click()
    const menu=page.getByRole('dialog',{name:'TextEdit app menu'})
    await menu.getByRole('textbox',{name:'Find app command'}).fill('Save')
    await menu.getByRole('button',{name:'File › Save',exact:true}).click()
    await expect.poll(()=>readFile(file,'utf8')).toBe('LIVE MIRROR VERIFIED').catch(async error=>{
      console.log('Native input alerts:',await page.getByRole('alert').allTextContents())
      console.log('Other document:',await readFile(home+'/SECOND-'+title+'.txt','utf8'))
      console.log('Native test window:',(await page.evaluate(()=>window.swarm!.native.windows())).filter(item=>item.title.includes(title)).map(({id,title,appName})=>({id,title,appName})))
      await page.screenshot({path:'docs/native-input-diagnostic.png'})
      throw error
    })
    expect(await readFile(home+'/SECOND-'+title+'.txt','utf8')).toBe('Other document')
    await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isFocused())).toBe(true)
    const ownedWindows=await page.evaluate(async title=>(await window.swarm!.native.windows()).filter(item=>item.title.includes(title)),title)
    for(const document of ['SECOND-'+title+'.txt',title+'.txt']) {
      await page.getByRole('button',{name:'TextEdit pane options',exact:true}).click()
      await page.getByRole('menuitem',{name:'Choose window',exact:true}).click()
      await page.getByRole('dialog',{name:'TextEdit windows'}).getByRole('button',{name:'Use '+document,exact:true}).click()
      const selected=ownedWindows.find(window=>window.title === document)!
      await expect.poll(()=>video.evaluate(node=>((node as HTMLVideoElement).srcObject as MediaStream)?.getVideoTracks()[0]?.getSettings().deviceId),{timeout:15000}).toBe(selected.id)
    }
    const native=await page.evaluate(async title=>(await window.swarm!.native.windows()).find(item=>item.title === title+'.txt'),title)
    const size=await input.evaluate(node=>({width:node.clientWidth,height:node.clientHeight}))
    await expect.poll(async()=>page.evaluate(async title=>(await window.swarm!.native.windows()).find(item=>item.title === title+'.txt')?.width,title)).toBeCloseTo(size.width,0)
    await expect.poll(async()=>page.evaluate(async title=>(await window.swarm!.native.windows()).find(item=>item.title === title+'.txt')?.height,title)).toBeCloseTo(size.height,0)
    const capture=await video.evaluate(node=>{const media=node as HTMLVideoElement;return {width:media.videoWidth,height:media.videoHeight,settings:(media.srcObject as MediaStream).getVideoTracks()[0].getSettings()}})
    expect(capture.width).toBe(Math.round(size.width * ((capture.settings as MediaTrackSettings & {screenPixelRatio?:number}).screenPixelRatio ?? 1)))
    // Mirrors watch at 30 fps and rise to 60 while input control is active.
    expect([30,60]).toContain(capture.settings.frameRate)
    const previousWidth=native!.width!
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1000,720))
    await expect.poll(async()=>page.evaluate(async title=>(await window.swarm!.native.windows()).find(item=>item.title === title+'.txt')?.width,title)).toBeLessThan(previousWidth)
    await expect.poll(()=>video.evaluate(node=>(node as HTMLVideoElement).videoWidth)).toBeLessThan(capture.width)
    console.log('Native capture:',capture)
    await page.screenshot({path:'docs/native-mirror.png'})
    await input.press('Meta+w')
  } finally {
    const owned=await page.evaluate(async title=>(await window.swarm!.native.windows()).filter(item=>item.title === title+'.txt' || item.title === 'SECOND-'+title+'.txt'),title).catch(()=>[])
    for(const item of owned) await page.evaluate(id=>window.swarm!.native.input({windowId:id,kind:'key',key:'w',modifiers:['meta']}),item.windowId).catch(()=>undefined)
    await app.close();await rm(home,{recursive:true,force:true})
  }
})
