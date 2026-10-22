import { describe, expect, it, vi } from 'vitest'
vi.mock('electron',()=>({app:{},desktopCapturer:{getSources:vi.fn()},shell:{},systemPreferences:{},nativeImage:{}}))
import { desktopCapturer } from 'electron'
import { NativeControl } from '../src/main/native-control'

describe('native resize calibration metadata',()=>{
  it('refreshes window bounds immediately after resize instead of reusing the enumeration cache',async()=>{
    const control=new NativeControl()
    const inside=control as unknown as {allowed:Map<number,number>;request(value:{mode:string}):Promise<unknown>}
    inside.allowed.set(7,4242)
    let width=640
    const request=vi.spyOn(inside,'request').mockImplementation(async value=>value.mode==='windows'?[{windowId:7,pid:4242,appName:'Receiver',title:'Receiver',width,height:480}]:{ok:true})
    vi.mocked(desktopCapturer.getSources).mockResolvedValue([{id:'window:7:0',name:'Receiver',appIcon:{isEmpty:()=>true,toDataURL:()=>''} as never,display_id:'',thumbnail:{isEmpty:()=>true} as never}])
    expect((await control.windows())[0].width).toBe(640)
    await control.resize({windowId:7,width:900,height:480})
    width=900
    expect((await control.windows())[0].width).toBe(900)
    expect(request.mock.calls.filter(([value])=>value.mode==='windows')).toHaveLength(2)
  })
})
