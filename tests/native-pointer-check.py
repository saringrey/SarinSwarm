"""Run with python3 tests/native-pointer-check.py after the native build (macOS, Accessibility required)."""
import json, os, plistlib, select, shutil, signal, subprocess, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROBE = r'''
import AppKit
let log = CommandLine.arguments[1]
let app = NSApplication.shared
app.setActivationPolicy(.regular)
func append(_ value:[String:Any]) {
 let data = try! JSONSerialization.data(withJSONObject:value) + Data([10])
 let file = FileHandle(forWritingAtPath:log)!
 file.seekToEndOfFile();file.write(data);try! file.close()
}
final class MenuTarget:NSObject {
 @objc func recordShortcut() {
  let value = "\(app.keyWindow?.windowNumber ?? 0),\(NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0)\n"
  let path=log+".menu"
  if !FileManager.default.fileExists(atPath:path) {FileManager.default.createFile(atPath:path,contents:nil)}
  let file=FileHandle(forWritingAtPath:path)!;file.seekToEndOfFile();file.write(Data(value.utf8));try! file.close()
 }
}
let menuTarget=MenuTarget(),bar=NSMenu(),root=NSMenuItem(title:"Fixture",action:nil,keyEquivalent:""),submenu=NSMenu(title:"Fixture")
let command=NSMenuItem(title:"Record shortcut",action:#selector(MenuTarget.recordShortcut),keyEquivalent:"y")
command.target=menuTarget;submenu.addItem(command);root.submenu=submenu;bar.addItem(root);app.mainMenu=bar
final class ProbeView:NSView {
 override var acceptsFirstResponder:Bool {true}
 override func draw(_ dirtyRect:NSRect) {
  NSColor.darkGray.setFill();bounds.fill()
  guard let window else {return}
  for (x,y,color) in [(0.15,0.2,NSColor.red),(0.5,0.5,NSColor.green),(0.85,0.8,NSColor.blue)] {
   color.setFill();NSRect(x:x*window.frame.width-7,y:(1-y)*window.frame.height-7,width:14,height:14).fill()
  }
 }
 func record(_ event:NSEvent) {
  guard let window else {return}
  let point=convert(event.locationInWindow,from:nil)
  let clicks=event.type == .scrollWheel || event.type == .keyDown || event.type == .keyUp ? 0:event.clickCount
  let frontWindows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] ?? []
  let frontOwner = frontWindows.first(where:{($0[kCGWindowLayer as String] as? Int) == 0})?[kCGWindowOwnerPID as String] as? Int ?? 0
  append(["kind":"hit","window":window.windowNumber,"type":event.type.rawValue,"source":event.cgEvent?.getIntegerValueField(.eventSourceUnixProcessID) ?? 0,
   "foreground":NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0,"frontOwner":frontOwner,
   "x":point.x,"y":window.frame.height-point.y,"width":window.frame.width,"height":window.frame.height,
   "button":event.buttonNumber,"clicks":clicks,"text":event.type == .keyDown || event.type == .keyUp ? event.characters ?? "":""])
 }
 override func mouseDown(with event:NSEvent) {window?.makeFirstResponder(self);record(event)}
 override func mouseUp(with event:NSEvent) {record(event)}
 override func mouseDragged(with event:NSEvent) {record(event)}
 override func rightMouseDown(with event:NSEvent) {record(event)}
 override func rightMouseUp(with event:NSEvent) {record(event)}
 override func rightMouseDragged(with event:NSEvent) {record(event)}
 override func otherMouseDown(with event:NSEvent) {record(event)}
 override func otherMouseUp(with event:NSEvent) {record(event)}
 override func otherMouseDragged(with event:NSEvent) {record(event)}
 override func scrollWheel(with event:NSEvent) {record(event)}
 override func keyDown(with event:NSEvent) {record(event)}
 override func keyUp(with event:NSEvent) {record(event)}
}
var windows:[NSWindow]=[]
for index in 0..<Int(CommandLine.arguments[2])! {
 let window=NSWindow(contentRect:NSRect(x:240+index*40,y:180+index*40,width:640,height:480),styleMask:[.titled,.resizable],backing:.buffered,defer:false)
 window.isReleasedWhenClosed = false
 window.animationBehavior = .none
 window.title="SWARM-POINTER-PROBE-\(index)"
 window.contentView=ProbeView(frame:NSRect(x:0,y:0,width:640,height:480))
 window.makeFirstResponder(window.contentView)
 window.makeKeyAndOrderFront(nil)
 windows.append(window)
}
let monitor=NSEvent.addLocalMonitorForEvents(matching:[.leftMouseDown,.leftMouseUp,.mouseMoved,.leftMouseDragged,.rightMouseDown,.rightMouseUp,.rightMouseDragged,.otherMouseDown,.otherMouseUp,.otherMouseDragged,.scrollWheel,.keyDown,.keyUp]) { event in
 append(["resolved":event.window?.windowNumber ?? -1,"active":app.isActive,"key":app.keyWindow?.windowNumber ?? 0,"main":app.mainWindow?.windowNumber ?? 0,"foreground":NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0,"kind":"received","window":event.windowNumber,"type":event.type.rawValue,"source":event.cgEvent?.getIntegerValueField(.eventSourceUnixProcessID) ?? 0,"x":event.locationInWindow.x,"y":event.locationInWindow.y]);return event
}
let timer=Timer.scheduledTimer(withTimeInterval:0.02,repeats:true) {_ in
 if FileManager.default.fileExists(atPath:log+".overlap") {
  try? FileManager.default.removeItem(atPath:log+".overlap")
  windows[1].setFrame(windows[0].frame,display:true)
 }
 if FileManager.default.fileExists(atPath:log+".close") {
  try? FileManager.default.removeItem(atPath:log+".close")
  windows.removeFirst().close()
 }
 let value:[String:Any]=["pid":ProcessInfo.processInfo.processIdentifier,"foreground":NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0,
  "ids":windows.map {$0.windowNumber},"key":app.keyWindow?.windowNumber ?? 0,"main":app.mainWindow?.windowNumber ?? 0,"active":app.isActive]
 try! JSONSerialization.data(withJSONObject:value).write(to:URL(fileURLWithPath:log+".state"),options:.atomic)
}
app.run()
'''
with tempfile.TemporaryDirectory(prefix='swarm-pointer-') as folder:
    folder=Path(folder);source=folder/'Probe.swift';source.write_text(PROBE)
    subprocess.run(['swiftc',str(source),'-o',str(folder/'probe')],check=True)
    logs=[folder/'selected.jsonl',folder/'other-process.jsonl']
    for log in logs:log.touch()
    probes=[];apps=[]
    for index,(log,count) in enumerate(zip(logs,[2,1])):
        contents=folder/f'Probe{index}.app'/'Contents';binary=contents/'MacOS'/'probe';binary.parent.mkdir(parents=True)
        shutil.copy2(folder/'probe',binary)
        (contents/'Info.plist').write_bytes(plistlib.dumps({'CFBundleExecutable':'probe','CFBundleIdentifier':f'dev.sarin.pointer-probe-{index}','CFBundleName':f'Swarm Pointer Probe {index}','CFBundlePackageType':'APPL'}))
        apps.append(contents.parent)
        # LaunchServices supplies activation context; background self-activation may be ignored.
        probes.append(subprocess.Popen(['/usr/bin/open','-n','-W',str(apps[-1]),'--args',str(log),str(count)],stdout=subprocess.DEVNULL))
    trace_log=folder/'routing.jsonl'
    trace_file=trace_log.open('w')
    helper=subprocess.Popen([str(ROOT/'build/native/swarm-control')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=trace_file,text=True,env={**os.environ,'SWARM_NATIVE_DEBUG':'1'})
    def request(value,expect_error=False):
        helper.stdin.write(json.dumps(value)+'\n');helper.stdin.flush()
        assert select.select([helper.stdout],[],[],5)[0],f'Helper timed out: {value}'
        result=json.loads(helper.stdout.readline());assert ('error' in result)==expect_error,(value,result)
        return result['error'] if expect_error else result['result']
    def state(log):return json.loads(Path(str(log)+'.state').read_text())
    # Physical mouse movement must not be mistaken for helper-dispatched input.
    def events(log):return [value for line in log.read_text().splitlines() if (value:=json.loads(line))['source']==helper.pid]
    def wait_for(check):
        deadline=time.monotonic()+3
        while time.monotonic()<deadline:
            value=check()
            if value:return value
            time.sleep(.02)
        raise AssertionError('Timed out waiting for probe: '+str([(state(log) if Path(str(log)+'.state').exists() else None,events(log)[-5:]) for log in logs]))
    # Background delivery primes AppKit inside the receiver. WindowServer
    # foreground (and the foreground app staying active) is the user-focus invariant.
    def activate(log):
        subprocess.run(['/usr/bin/open','-a',str(apps[logs.index(log)])],check=True)
        pid=state(log)['pid']
        wait_for(lambda:all(state(item)['foreground']==pid and (item!=log or state(item)['active']) for item in logs))
    def input_to(window,**value):return request({'mode':'input','windowId':window,'expectedPid':owners[window],**value})
    def click(window,x=.5,y=.5,button=0):
        for phase in ['down','up']:input_to(window,kind='pointer',phase=phase,button=button,x=x,y=y)
    def only_target(window,offsets):
        time.sleep(.05)
        for log,offset in zip(logs,offsets):
            received=events(log)[offset:]
            assert all(value['window']==window for value in received),('input escaped selected window',received)
    try:
        wait_for(lambda:all(Path(str(log)+'.state').exists() for log in logs))
        window,sibling=state(logs[0])['ids'];other=state(logs[1])['ids'][0]
        owners={window:state(logs[0])['pid'],sibling:state(logs[0])['pid'],other:state(logs[1])['pid']}
        assert request({'mode':'permissions'})['accessibility'],'Accessibility is required'
        activate(logs[0])
        for width,height in [(640,480),(860,620)]:
            request({'mode':'resize','windowId':window,'expectedPid':owners[window],'width':width,'height':height})
            time.sleep(.3)
            for x,y in [(.05,.08),(.95,.08),(.05,.92),(.95,.92),(.5,.5),(.15,.2),(.85,.8)]:
                for button in [0,1,2]:
                    offsets=[len(events(log)) for log in logs]
                    click(window,x,y,button)
                    values=wait_for(lambda:[value for value in events(logs[0])[offsets[0]:] if value['kind']=='hit' and value['type']=={0:2,1:26,2:4}[button]])
                    value=values[-1]
                    assert abs(value['x']-x*value['width'])<2 and abs(value['y']-y*value['height'])<2,('titled view hit offset',value,{'x':x,'y':y})
                    assert value['button']=={0:0,1:2,2:1}[button],value
                    assert value['clicks']==1,value
                    only_target(window,offsets)
                offsets=[len(events(log)) for log in logs]
                input_to(window,kind='scroll',x=x,y=y,deltaY=40,deltaX=10)
                values=wait_for(lambda:[value for value in events(logs[0])[offsets[0]:] if value['kind']=='hit' and value['type']==22])
                value=values[-1]
                assert abs(value['x']-x*value['width'])<2 and abs(value['y']-y*value['height'])<2,value
                only_target(window,offsets)
        activate(logs[0])
        for button,types in [(0,[1,6,2]),(1,[25,27,26]),(2,[3,7,4])]:
            offsets=[len(events(log)) for log in logs]
            for phase,x,y in [('down',.2,.3),('move',.8,.7),('up',.8,.7)]:
                input_to(window,kind='pointer',phase=phase,button=button,x=x,y=y)
            values=wait_for(lambda:values if len(values:=[value for value in events(logs[0])[offsets[0]:] if value['kind']=='hit' and value['type'] in types])>=3 else None)
            assert [value['type'] for value in values]==types,values
            assert all(value['button']=={0:0,1:2,2:1}[button] for value in values),values
            value=values[1]
            assert abs(value['x']-.8*value['width'])<2 and abs(value['y']-.7*value['height'])<2,('drag endpoint',value)
            only_target(window,offsets)
        for button,types in [(0,[1,2]),(1,[25,26]),(2,[3,4])]:
            offsets=[len(events(log)) for log in logs]
            click(window,.33,.44,button);click(window,.33,.44,button)
            values=wait_for(lambda:values if len(values:=[value for value in events(logs[0])[offsets[0]:] if value['kind']=='hit' and value['type'] in types])>=4 else None)
            assert [value['type'] for value in values]==types*2,values
            assert [value['clicks'] for value in values]==[1,1,2,2],('double-click counts',values)
            only_target(window,offsets)
        # A sibling click must not reset the selected window's double-click history.
        for target,count in [(window,1),(sibling,1),(window,2)]:
            offsets=[len(events(log)) for log in logs]
            click(target,.41,.46)
            values=wait_for(lambda:values if len(values:=[value for value in events(logs[0])[offsets[0]:] if value['kind']=='hit' and value['type'] in [1,2]])>=2 else None)
            assert [(value['window'],value['clicks']) for value in values]==[(target,count)]*2,('interleaved click counts',values)
            assert len(events(logs[1]))==offsets[1],'Interleaved clicks escaped the selected process'
        # Siblings at identical bounds must still receive their own clicks and keys.
        Path(str(logs[0])+'.overlap').touch()
        def overlapping():
            frames={value['windowId']:tuple(value[key] for key in ['x','y','width','height']) for value in request({'mode':'windows'})}
            return frames.get(window)==frames.get(sibling)
        wait_for(overlapping)
        for target in [window,sibling,window]:
            offsets=[len(events(log)) for log in logs]
            click(target)
            input_to(target,kind='text',text='o')
            wait_for(lambda:any(value['kind']=='hit' and value['type']==10 and value['text']=='o' for value in events(logs[0])[offsets[0]:]))
            only_target(target,offsets)
        # Deliberately switch between same-process siblings and a separate app.
        for target,log in [(sibling,logs[0]),(other,logs[1]),(window,logs[0])]:
            offsets=[len(events(item)) for item in logs]
            click(target)
            input_to(target,kind='text',text='q')
            input_to(target,kind='key',key='ArrowLeft',modifiers=[])
            input_to(target,kind='scroll',x=.5,y=.5,deltaY=40,deltaX=0)
            wait_for(lambda:any(value['kind']=='hit' and value['type']==10 and value['text']=='q' for value in events(log)[offsets[logs.index(log)]:]))
            only_target(target,offsets)
        activate(logs[0])
        wait_for(lambda:state(logs[0])['key']==window and state(logs[0])['main']==window)
        before=[state(log) for log in logs]
        for target in [sibling,other]:
            request({'mode':'resize','windowId':target,'expectedPid':owners[target],'width':650,'height':490})
            input_to(target,kind='pointer',phase='move',button=-1,x=.5,y=.5)
        time.sleep(.15)
        after=[state(log) for log in logs]
        assert [(s['key'],s['main'],s['active'],s['foreground']) for s in before]==[(s['key'],s['main'],s['active'],s['foreground']) for s in after],('hover/resize stole selected window',before,after)
        # Manual input preserves the current foreground app; returnPid is a focus guard, not permission to steal focus.
        for foreground in logs:
            activate(foreground)
            offsets=[len(events(log)) for log in logs]
            for phase in ['down','up']:
                input_to(other,kind='pointer',phase=phase,button=0,x=.5,y=.5,returnPid=state(logs[0])['pid'])
            wait_for(lambda:any(value['kind']=='hit' and value['type']==2 for value in events(logs[1])[offsets[1]:]))
            wait_for(lambda:all(state(log)['foreground']==state(foreground)['pid'] and (log!=foreground or state(log)['active']) for log in logs))
            only_target(other,offsets)
        activate(logs[1])
        offsets=[len(events(log)) for log in logs]
        request({'mode':'input','windowId':window,'expectedPid':owners[window],'kind':'text','text':'must not arrive','returnPid':owners[window]},expect_error=True)
        time.sleep(.1)
        assert [len(events(log)) for log in logs]==offsets,'Rejected manual input reached a window'
        assert all(state(log)['foreground']==state(logs[1])['pid'] and (log!=logs[1] or state(log)['active']) for log in logs),'Rejected manual input stole focus'
        # A prepared window's identity must be checked before focus or input delivery.
        activate(logs[0])
        wait_for(lambda:state(logs[0])['key']==window and state(logs[0])['main']==window)
        before=[state(log) for log in logs];offsets=[len(events(log)) for log in logs]
        for target,wrong_pid in [(sibling,owners[other]),(other,owners[window])]:
            error=request({'mode':'input','windowId':target,'expectedPid':wrong_pid,'kind':'pointer','phase':'down','button':0,'x':.5,'y':.5,'returnPid':owners[window]},expect_error=True)
            assert 'belongs to a different app' in error,error
        time.sleep(.1)
        assert [len(events(log)) for log in logs]==offsets,'Mismatched window owner received input'
        assert [state(log) for log in logs]==before,('Mismatched window owner changed focus',before,[state(log) for log in logs])
        # Close the selected window while its sibling and the separate app remain available.
        Path(str(logs[0])+'.close').touch()
        wait_for(lambda:state(logs[0])['ids']==[sibling] and state(logs[0])['key']==sibling and state(logs[0])['main']==sibling)
        before=[state(log) for log in logs];offsets=[len(events(log)) for log in logs]
        error=request({'mode':'input','windowId':window,'expectedPid':owners[window],'kind':'text','text':'closed window must not arrive','returnPid':owners[window]},expect_error=True)
        assert 'has closed' in error,error
        time.sleep(.1)
        assert [len(events(log)) for log in logs]==offsets,'Closed window input escaped to a live window'
        assert [state(log) for log in logs]==before,('Closed window input changed focus',before,[state(log) for log in logs])
        traces=[json.loads(line) for line in trace_log.read_text().splitlines()]
        assert 0<len(traces)<=512,'Missing or unbounded routing diagnostics'
        for trace in traces:
            assert trace['event']=='native.input.posted' and trace['dispatch']==('SLEventPostToPid' if trace['kind'] in ['pointer','scroll'] else 'CGEvent.postToPid'),trace
            assert owners[trace['windowId']]==trace['pid'],trace
            assert not {'text','key','characters'} & trace.keys(),'Diagnostics exposed typed input'
            if trace['kind'] in ['pointer','scroll']:
                for axis in ['x','y']:
                    assert abs(trace['local'][axis]-(trace['global'][axis]-trace['bounds'][axis]))<.001,trace
        print('PASS: titled view clicks/scroll at 7 points and 2 sizes; left/middle/right drag and double-click counts; interleaved sibling click history; overlapping sibling/process isolation; hover/resize preserve selection; foreground preservation and stale manual input rejection; expected PID mismatch and closed window rejection; bounded routing diagnostics without typed text')
    finally:
        helper.terminate()
        for log in logs:
            if Path(str(log)+'.state').exists():
                try:os.kill(state(log)['pid'],signal.SIGTERM)
                except ProcessLookupError:pass
        helper.wait()
        trace_file.close()
        for probe in probes:probe.wait()
