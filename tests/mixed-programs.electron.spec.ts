import {test,expect,_electron as electron} from '@playwright/test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

test('ZCode, Freebuff and two shells work together with sharp live capture and pane replacement',async()=>{
  test.skip(process.platform !== 'darwin','macOS native programs')
  const home=await mkdtemp(tmpdir()+'/swarm-mixed-')
  const env: Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string,string]=>entry[1]!==undefined)),SWARM_TEST_USER_DATA:home};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch(process.env.SWARM_PACKAGED_EXECUTABLE ? {executablePath:process.env.SWARM_PACKAGED_EXECUTABLE,args:[],env}:{args:['out/main/index.js'],env}),page=await app.firstWindow()
  const errors: string[]=[];page.on('pageerror',error=>errors.push(error.message))
  const original=await page.evaluate(()=>window.swarm!.native.windows())
  try {
    const permissions=await page.evaluate(()=>window.swarm!.native.permissions())
    test.skip(permissions.screen !== 'granted' || !permissions.accessibility,'Screen Recording and Accessibility are required.')
    const apps=await page.evaluate(()=>window.swarm!.apps.list())
    const programs=['zcode','freebuff'].map(name=>apps.find(app=>app.name.toLowerCase()===name && app.installed))
    expect(programs.every(Boolean),'ZCode and Freebuff are installed').toBe(true)
    const setup=page.getByRole('dialog',{name:"Sarin's Swarm setup"})
    await setup.getByRole('textbox',{name:'Project directory',exact:true}).fill(home)
    await setup.getByRole('button',{name:'Continue',exact:true}).click()
    await setup.getByRole('button',{name:'Continue',exact:true}).click()
    await setup.getByRole('button',{name:'4 panes',exact:true}).click()
    for(let i=0;i<4;i++) {
      await setup.getByRole('button',{name:`Pane ${i+1} program`,exact:true}).click()
      if(i<2) {
        await page.getByPlaceholder('Search apps, shells and agents').filter({visible:true}).fill(programs[i]!.name)
        await page.getByRole('option').filter({hasText:'Launch and control inside Swarm'}).click()
      } else await page.getByRole('option',{name:/^Local shell/}).click()
    }
    await setup.getByRole('button',{name:'START SWARM',exact:true}).click()
    await expect(setup).toHaveCount(0)
    await expect(page.getByRole('button',{name:'START SWARM',exact:true})).toHaveCount(0)
    for(const program of programs) {
      const launch=page.getByRole('region',{name:program!.name+' launch',exact:true})
      if(await launch.isVisible()) {
        const choices=launch.getByRole('button',{name:/^Use /})
        await expect.poll(async()=>await choices.count()>0 || !await launch.isVisible(),{timeout:20000}).toBe(true)
        if(await choices.count()) await choices.first().click()
      }
    }
    const native=page.getByRole('region',{name:/ mirrored window$/})
    await expect(native).toHaveCount(2)
    await expect(page.getByRole('region',{name:/^Agent \d+ terminal$/})).toHaveCount(2)
    const videos=native.locator('video')
    await expect.poll(()=>videos.evaluateAll(nodes=>nodes.every(node=>(node as HTMLVideoElement).videoWidth>100)),{timeout:20000}).toBe(true)
    await expect(page.getByRole('button',{name:/^Agent [34] restart$/})).toHaveCount(2)
    const snapshot=()=>videos.evaluateAll(nodes=>nodes.map(node=>{const video=node as HTMLVideoElement,quality=video.getVideoPlaybackQuality();return {width:video.videoWidth,height:video.videoHeight,time:video.currentTime,frames:quality.totalVideoFrames,dropped:quality.droppedVideoFrames,settings:(video.srcObject as MediaStream).getVideoTracks()[0].getSettings()}}))
    const startup=await snapshot()
    // Measure playback after capture resizing and shell startup have settled.
    await expect.poll(async()=>{const next=await snapshot();return next.every((item,i)=>item.frames>startup[i].frames+60)}).toBe(true)
    const before=await snapshot()
    await expect.poll(async()=>{const next=await snapshot();return next.every((item,i)=>item.time>before[i].time+1 && item.frames>before[i].frames)}).toBe(true)
    const after=await snapshot()
    for(const [i,capture] of after.entries()) {expect([30,60]).toContain(capture.settings.frameRate);expect(capture.dropped-before[i].dropped).toBe(0)}
    console.log('Mixed native playback:',after.map((item,i)=>({resolution:[item.width,item.height],fps:item.settings.frameRate,frames:item.frames-before[i].frames,dropped:item.dropped-before[i].dropped})))
    const selectedWindow=(await page.evaluate(()=>window.swarm!.native.windows())).find(window=>window.id === before[0].settings.deviceId)!
    await page.getByRole('button',{name:'Add agent',exact:true}).click()
    await page.getByRole('menuitem',{name:'Mac Apps',exact:true}).click()
    let picker=page.getByRole('dialog',{name:'Open macOS app'})
    await picker.getByRole('radio',{name:'Windows',exact:true}).click()
    await picker.getByRole('button',{name:`Mirror ${selectedWindow.appName}: ${selectedWindow.title}`,exact:true}).click()
    await expect(native).toHaveCount(2)
    expect((await snapshot()).map(item=>item.settings.deviceId)).toEqual(before.map(item=>item.settings.deviceId))
    await expect(page.getByRole('button',{name:'Add agent',exact:true})).toBeVisible()
    await page.screenshot({path:'docs/mixed-programs.png'})
    const pane=native.first(),oldBox=(await pane.boundingBox())!
    await pane.getByRole('button',{name:/ pane options$/}).click()
    await page.getByRole('menuitem',{name:'Change program',exact:true}).click()
    const launcher=page.getByRole('dialog',{name:'Open macOS app'})
    await launcher.getByRole('radio',{name:'Agents',exact:true}).click()
    await launcher.getByRole('button',{name:'Add Local shell',exact:true}).click()
    await expect(native).toHaveCount(1)
    await expect(page.getByRole('region',{name:/^Agent \d+ terminal$/})).toHaveCount(3)
    const replaced=page.getByRole('region',{name:'Agent 1 terminal'})
    const newBox=(await replaced.boundingBox())!
    expect(Math.abs(newBox.width-oldBox.width)).toBeLessThan(3)
    expect(Math.abs(newBox.height-oldBox.height)).toBeLessThan(3)
    await expect(page.getByRole('button',{name:/^Agent [34] restart$/})).toHaveCount(2)
    const project=await page.evaluate(()=>JSON.parse(localStorage.getItem('swarm.v1.projects')!).current)
    expect(project.agents.slice(0,2).map((agent:any)=>agent.app.name)).toEqual(programs.map(app=>app!.name))
    expect(errors).toEqual([])
  } catch (failure) {
    console.log('Native capture failure:',await page.locator('video').evaluateAll(nodes=>nodes.map(node=>{
      const video=node as HTMLVideoElement,box=video.getBoundingClientRect()
      return {pane:video.closest('[aria-label]')?.getAttribute('aria-label'),width:video.videoWidth,height:video.videoHeight,readyState:video.readyState,paused:video.paused,error:video.error?.message,box:{width:box.width,height:box.height},tracks:(video.srcObject as MediaStream|null)?.getVideoTracks().map(track=>({enabled:track.enabled,muted:track.muted,state:track.readyState,settings:track.getSettings()}))}
    })).catch(()=>undefined))
    console.log('Native pane alerts:',await page.locator('[aria-label$=" mirrored window"] [role="alert"]').allTextContents().catch(()=>[]))
    await page.screenshot({path:'/tmp/sarin-mixed-failure.png'}).catch(()=>undefined)
    throw failure
  } finally {
    const captured: number[] = await page.locator('video').evaluateAll(nodes => nodes.map(node => Number(((node as HTMLVideoElement).srcObject as MediaStream | null)?.getVideoTracks()[0]?.getSettings().deviceId?.split(':')[1]))).catch(() => [])
    for(const originalWindow of original) if(captured.includes(originalWindow.windowId) && originalWindow.width && originalWindow.height) await page.evaluate(size=>window.swarm!.native.resize(size),{windowId:originalWindow.windowId,width:Math.round(originalWindow.width!),height:Math.round(originalWindow.height!)}).catch(()=>undefined)
    await app.close();await rm(home,{recursive:true,force:true})
  }
})
