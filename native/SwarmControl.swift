import AppKit
import ApplicationServices

let debugInput = ProcessInfo.processInfo.environment["SWARM_NATIVE_DEBUG"] == "1"
var lastTrace = Date.distantPast
var traceCount = 0

// shortcut: window-local coordinates require a macOS SPI; upgrade if macOS removes it.
let setWindowLocation: (@convention(c) (CGEvent, CGPoint) -> Void)? = {
    guard let library = dlopen(nil,RTLD_LAZY), let symbol = dlsym(library,"CGEventSetWindowLocation") else { return nil }
    return unsafeBitCast(symbol,to:(@convention(c) (CGEvent,CGPoint) -> Void).self)
}()

// shortcut: exact AX window identity requires a macOS SPI; upgrade if macOS removes it.
let getWindowNumber: (@convention(c) (AXUIElement, UnsafeMutablePointer<CGWindowID>) -> AXError)? = {
    guard let library = dlopen(nil,RTLD_LAZY), let symbol = dlsym(library,"_AXUIElementGetWindow") else { return nil }
    return unsafeBitCast(symbol,to:(@convention(c) (AXUIElement,UnsafeMutablePointer<CGWindowID>) -> AXError).self)
}()

func targetPointer(_ event: CGEvent?, windowId: Int, origin: CGPoint, point: CGPoint) throws -> CGEvent {
    guard let event = event, let setWindowLocation = setWindowLocation else {
        throw NSError(domain:"Swarm",code:7,userInfo:[NSLocalizedDescriptionKey:"Window-local pointer input is unavailable on this macOS version."])
    }
    event.location = point
    setWindowLocation(event,CGPoint(x:point.x-origin.x,y:point.y-origin.y))
    // The WindowServer normally fills these before delivery. Direct process
    // delivery skips that step, including the window identity (Quartz field 51).
    event.setIntegerValueField(CGEventField(rawValue:51)!,value:Int64(windowId))
    event.setIntegerValueField(.mouseEventWindowUnderMousePointer,value:Int64(windowId))
    event.setIntegerValueField(.mouseEventWindowUnderMousePointerThatCanHandleThisEvent,value:Int64(windowId))
    return event
}

func windowEntry(_ item: [String: Any], details: Bool) -> [String: Any]? {
    guard let id = item[kCGWindowNumber as String] as? Int,
          let pid = item[kCGWindowOwnerPID as String] as? Int,
          let bounds = item[kCGWindowBounds as String] as? [String: Any],
          let frame = CGRect(dictionaryRepresentation: bounds as CFDictionary),
          frame.width > 100, frame.height > 80,
          (item[kCGWindowLayer as String] as? Int ?? 0) == 0 else { return nil }
    var entry: [String: Any] = ["windowId": id, "pid": pid, "x": Double(frame.minX), "y": Double(frame.minY),
                                "width": Double(frame.width), "height": Double(frame.height)]
    if details {
        let app = NSRunningApplication(processIdentifier: pid_t(pid))
        entry["title"] = item[kCGWindowName as String] as? String ?? ""
        entry["appName"] = app?.localizedName ?? item[kCGWindowOwnerName as String] as? String ?? "App"
        entry["appPath"] = app?.bundleURL?.path ?? ""
    }
    return entry
}

func windows() -> [[String: Any]] {
    let entries = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    return entries.compactMap { windowEntry($0, details: true) }
}

// Input arrives at pointer rate. Asking the WindowServer for one window is far cheaper than
// listing every window on the system (and every owning app) for each mouse move.
func lookupWindow(_ id: Int) -> [String: Any]? {
    let entries = CGWindowListCopyWindowInfo([.optionIncludingWindow], CGWindowID(id)) as? [[String: Any]] ?? []
    return entries.compactMap { windowEntry($0, details: false) }.first(where: { ($0["windowId"] as? Int) == id })
}

// The AX element for a window stays valid while the window exists, so it is looked up once and
// re-verified with one cheap call instead of walking the app's window list on every event.
var axWindows: [Int: AXUIElement] = [:]
func axWindow(_ application: AXUIElement, id: Int) -> AXUIElement? {
    guard let getWindowNumber = getWindowNumber else { return nil }
    if let cached = axWindows[id] {
        var number = CGWindowID()
        if getWindowNumber(cached, &number) == .success, number == CGWindowID(id) { return cached }
        axWindows[id] = nil
    }
    var rawWindows: CFTypeRef?
    guard AXUIElementCopyAttributeValue(application, kAXWindowsAttribute as CFString, &rawWindows) == .success,
          let candidates = rawWindows as? [AXUIElement] else { return nil }
    for candidate in candidates {
        var number = CGWindowID()
        if getWindowNumber(candidate, &number) == .success, number == CGWindowID(id) {
            if axWindows.count > 64 { axWindows.removeAll() }
            axWindows[id] = candidate
            return candidate
        }
    }
    return nil
}

// Makes the selected sibling the app's focused window, touching AX only when it is not already.
func focus(_ application: AXUIElement, _ selectedWindow: AXUIElement) -> Bool {
    var focused: CFTypeRef?
    if AXUIElementCopyAttributeValue(application, kAXFocusedWindowAttribute as CFString, &focused) == .success,
       let current = focused, CFEqual(current, selectedWindow) { return true }
    AXUIElementSetAttributeValue(application, kAXFocusedWindowAttribute as CFString, selectedWindow)
    AXUIElementSetAttributeValue(selectedWindow, kAXMainAttribute as CFString, kCFBooleanTrue)
    focused = nil
    return AXUIElementCopyAttributeValue(application, kAXFocusedWindowAttribute as CFString, &focused) == .success
        && focused.map { CFEqual($0, selectedWindow) } == true
}

let keys: [String: CGKeyCode] = ["Enter":36, "Tab":48, "Space":49, "Backspace":51, "Escape":53,
    "ArrowLeft":123, "ArrowRight":124, "ArrowDown":125, "ArrowUp":126, "Delete":117,
    "Home":115, "End":119, "PageUp":116, "PageDown":121,
    "1":18,"2":19,"3":20,"4":21,"6":22,"5":23,"9":25,"7":26,"8":28,"0":29,"=":24,"-":27,"[":33,"]":30,"\\":42,";":41,"\'":39,",":43,".":47,"/":44,"`":50,
    "a":0,"s":1,"d":2,"f":3,"h":4,"g":5,"z":6,"x":7,"c":8,"v":9,"b":11,"q":12,"w":13,"e":14,"r":15,"y":16,"t":17,"o":31,"u":32,"i":34,"p":35,"l":37,"j":38,"k":40,"n":45,"m":46]

// AppKit menu shortcuts in inactive apps do not consistently consume Quartz
// key equivalents. Invoke the application's actual menu action when available.
func pressShortcut(_ application: AXUIElement, key: String, modifiers: [String]) -> Bool {
    guard modifiers.contains("meta") else { return false }
    var bar: CFTypeRef?
    guard AXUIElementCopyAttributeValue(application, kAXMenuBarAttribute as CFString, &bar) == .success,
          let bar = bar else { return false }
    var stack: [AXUIElement] = [unsafeBitCast(bar, to: AXUIElement.self)]
    var remaining = 2000
    let mask = (modifiers.contains("shift") ? 1 : 0) | (modifiers.contains("alt") ? 2 : 0) | (modifiers.contains("ctrl") ? 4 : 0)
    while let element = stack.popLast(), remaining > 0 {
        remaining -= 1
        var character: CFTypeRef?, flags: CFTypeRef?, enabled: CFTypeRef?
        AXUIElementCopyAttributeValue(element, kAXMenuItemCmdCharAttribute as CFString, &character)
        AXUIElementCopyAttributeValue(element, kAXMenuItemCmdModifiersAttribute as CFString, &flags)
        AXUIElementCopyAttributeValue(element, kAXEnabledAttribute as CFString, &enabled)
        if let character = character as? String, character.lowercased() == key.lowercased(),
           (flags as? NSNumber)?.intValue ?? 0 == mask, (enabled as? Bool) != false,
           AXUIElementPerformAction(element, kAXPressAction as CFString) == .success { return true }
        var children: CFTypeRef?
        if AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &children) == .success,
           let children = children as? [AXUIElement] { stack.append(contentsOf: children) }
    }
    return false
}

// Flatten the native hierarchy into searchable commands, retaining AX child paths.
func menuItems(_ element: AXUIElement, path: [Int] = [], labels: [String] = [], budget: inout Int) -> [[String: Any]] {
    guard budget > 0, path.count <= 12 else { return [] }
    budget -= 1
    var rawTitle: CFTypeRef?, rawChildren: CFTypeRef?, enabled: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXTitleAttribute as CFString, &rawTitle)
    AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &rawChildren)
    AXUIElementCopyAttributeValue(element, kAXEnabledAttribute as CFString, &enabled)
    let title = rawTitle as? String ?? ""
    let names = title.isEmpty ? labels : labels + [title]
    let children = rawChildren as? [AXUIElement] ?? []
    if children.isEmpty {
        return title.isEmpty ? [] : [["path":path,"label":names.joined(separator:" › "),"title":title,"enabled":(enabled as? Bool) != false]]
    }
    return children.enumerated().flatMap { index, child in menuItems(child,path:path+[index],labels:names,budget:&budget) }
}

var clicks: [String:(point:CGPoint,time:Date,count:Int64,held:Bool)] = [:]

// Reports where the app thinks its text caret is, in global screen points, so
// tests can verify pointer mapping against ground truth instead of pixels.
func caret(pid: Int) throws -> [String: Any] {
    let application = AXUIElementCreateApplication(pid_t(pid))
    var focused: CFTypeRef?
    guard AXUIElementCopyAttributeValue(application, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
          let focused = focused else {
        throw NSError(domain: "Swarm", code: 8, userInfo: [NSLocalizedDescriptionKey: "The app does not report a focused element."])
    }
    var element: AXUIElement? = unsafeBitCast(focused, to: AXUIElement.self)
    var depth = 0
    while let candidate = element, depth < 3 {
        var range: CFTypeRef?
        if AXUIElementCopyAttributeValue(candidate, kAXSelectedTextRangeAttribute as CFString, &range) == .success, let range = range,
           CFGetTypeID(range) == AXValueGetTypeID() {
            var selected = CFRange()
            if AXValueGetValue(unsafeBitCast(range, to: AXValue.self), .cfRange, &selected) {
                var bounds: CFTypeRef?
                if AXUIElementCopyParameterizedAttributeValue(candidate, kAXBoundsForRangeParameterizedAttribute as CFString, range, &bounds) == .success,
                   let bounds = bounds, CFGetTypeID(bounds) == AXValueGetTypeID() {
                    var rect = CGRect.zero
                    if AXValueGetValue(unsafeBitCast(bounds, to: AXValue.self), .cgRect, &rect) {
                        return ["x": Double(rect.minX), "y": Double(rect.minY), "width": Double(rect.width), "height": Double(rect.height), "length": selected.length]
                    }
                }
            }
        }
        var parent: CFTypeRef?
        AXUIElementCopyAttributeValue(candidate, kAXParentAttribute as CFString, &parent)
        element = parent.map { unsafeBitCast($0, to: AXUIElement.self) }
        depth += 1
    }
    throw NSError(domain: "Swarm", code: 8, userInfo: [NSLocalizedDescriptionKey: "The focused document does not report a text caret."])
}

func handle(_ request: [String: Any]) throws -> Any {
    let mode = request["mode"] as? String ?? ""
    if mode == "icon", let path = request["path"] as? String {
        let icon = NSWorkspace.shared.icon(forFile: path)
        icon.size = NSSize(width: 64, height: 64)
        if let image = icon.cgImage(forProposedRect: nil, context: nil, hints: nil),
           let data = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) {
            return "data:image/png;base64," + data.base64EncodedString()
        }
        return ""
    }
    if mode == "permissions" { return ["accessibility": AXIsProcessTrusted()] }
    if mode == "windows" { return windows() }
    guard AXIsProcessTrusted() else { throw NSError(domain: "Swarm", code: 1, userInfo: [NSLocalizedDescriptionKey: "Enable Accessibility for Swarm to interact with mirrored apps."]) }
    guard let id = request["windowId"] as? Int, let window = lookupWindow(id), let pid = window["pid"] as? Int else {
        throw NSError(domain: "Swarm", code: 2, userInfo: [NSLocalizedDescriptionKey: "This window has closed. Choose another window."])
    }
    if let expectedPid = request["expectedPid"] as? Int, expectedPid != pid {
        throw NSError(domain: "Swarm", code: 2, userInfo: [NSLocalizedDescriptionKey: "This window belongs to a different app. Choose it again before controlling it."])
    }
    let command = request["kind"] as? String == "key" && (request["modifiers"] as? [String] ?? []).contains("meta")
    let kindStr = request["kind"] as? String ?? ""
    let phaseStr = request["phase"] as? String ?? ""
    let buttonInt = request["button"] as? Int ?? -1
    let click = kindStr == "pointer" && phaseStr == "down"
    // Hover and drag moves need no AX focus: the windowId fields scope them, and a drag's
    // window was focused by its mouse-down. Scrolls, keys and menus focus the selected
    // sibling so input never lands in the wrong window of the same app.
    let isMove = kindStr == "pointer" && phaseStr == "move"
    let isScroll = kindStr == "scroll"
    let focusWindow = click || isScroll || ["key", "text", "menu"].contains(kindStr) || mode == "menu"
    // AppKit rejects the first document click while inactive; return focus after delivery.
    // stdin blocks the main run loop; refresh AppKit's cached activation state, but not for
    // moves, which arrive every frame and never switch apps.
    if !isMove { RunLoop.current.run(until: Date().addingTimeInterval(0.001)) }
    let foreground = isMove ? nil : NSWorkspace.shared.frontmostApplication
    let returnPid = request["returnPid"] as? Int
    let returnApp = returnPid.flatMap { NSRunningApplication(processIdentifier: pid_t($0)) } ?? foreground
    if focusWindow, let returnPid = returnPid,
       foreground?.processIdentifier != pid_t(returnPid), foreground?.processIdentifier != pid_t(pid) {
        throw NSError(domain: "Swarm", code: 4, userInfo: [NSLocalizedDescriptionKey: "Return to Swarm before controlling this app."])
    }
    let activate = (click || command || mode == "menu" || request["kind"] as? String == "menu") && foreground?.processIdentifier != pid_t(pid)
    defer {
        if activate || (returnPid != nil && focusWindow) {
            RunLoop.current.run(until: Date().addingTimeInterval(0.001))
            // Preserve an intentional switch to another app while input was pending.
            if NSWorkspace.shared.frontmostApplication?.processIdentifier == pid_t(pid) { returnApp?.activate(options: []) }
        }
    }
    // Focus the selected sibling so input and menu actions reach this pane.
    let application = AXUIElementCreateApplication(pid_t(pid))
    let needsWindow = focusWindow || activate || mode == "resize" || mode == "caret"
    let selectedWindow: AXUIElement? = needsWindow ? axWindow(application, id: id) : nil
    if needsWindow && selectedWindow == nil {
        throw NSError(domain:"Swarm",code:2,userInfo:[NSLocalizedDescriptionKey:"This window has closed or no longer exposes its controls. Choose another window."])
    }
    if activate {
        NSRunningApplication(processIdentifier: pid_t(pid))?.activate(options: [])
        let deadline = Date().addingTimeInterval(1)
        while NSWorkspace.shared.frontmostApplication?.processIdentifier != pid_t(pid) && Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.005))
        }
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid_t(pid) else {
            throw NSError(domain: "Swarm", code: 4, userInfo: [NSLocalizedDescriptionKey: "The app could not receive this shortcut. Try again."])
        }
    }
    if focusWindow, let selectedWindow = selectedWindow, !focus(application, selectedWindow) {
        axWindows[id] = nil
        throw NSError(domain:"Swarm",code:4,userInfo:[NSLocalizedDescriptionKey:"This window could not receive keyboard focus. Select it again before controlling it."])
    }
    if mode == "caret" { return try caret(pid: pid) }
    if mode == "menu" || request["kind"] as? String == "menu" {
        var rawBar: CFTypeRef?
        guard AXUIElementCopyAttributeValue(application, kAXMenuBarAttribute as CFString, &rawBar) == .success, let rawBar = rawBar else {
            throw NSError(domain: "Swarm", code: 6, userInfo: [NSLocalizedDescriptionKey: "This app does not expose its menu commands."])
        }
        var element = unsafeBitCast(rawBar, to: AXUIElement.self)
        if mode == "menu" { var budget = 2000; return menuItems(element,budget:&budget) }
        guard let path = request["path"] as? [Int], !path.isEmpty, path.count <= 12 else {
            throw NSError(domain: "Swarm", code: 6, userInfo: [NSLocalizedDescriptionKey: "Invalid menu command."])
        }
        for index in path {
            var rawChildren: CFTypeRef?
            AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &rawChildren)
            guard let children = rawChildren as? [AXUIElement], children.indices.contains(index) else {
                throw NSError(domain: "Swarm", code: 6, userInfo: [NSLocalizedDescriptionKey: "The app menu changed. Reopen App menu."])
            }
            element = children[index]
        }
        var title: CFTypeRef?, enabled: CFTypeRef?
        AXUIElementCopyAttributeValue(element, kAXTitleAttribute as CFString, &title)
        AXUIElementCopyAttributeValue(element, kAXEnabledAttribute as CFString, &enabled)
        guard title as? String == request["text"] as? String, (enabled as? Bool) != false,
              AXUIElementPerformAction(element, kAXPressAction as CFString) == .success else {
            throw NSError(domain: "Swarm", code: 6, userInfo: [NSLocalizedDescriptionKey: "This menu command is unavailable. Reopen App menu."])
        }
        usleep(20000)
        return ["ok":true]
    }
    if mode == "resize" {
        guard let width = request["width"] as? Double, let height = request["height"] as? Double,
              width >= 128, width <= 8192, height >= 128, height <= 8192 else {
            throw NSError(domain: "Swarm", code: 5, userInfo: [NSLocalizedDescriptionKey: "This app does not expose a resizable window."])
        }
        var size = CGSize(width: width, height: height)
        // AppKit clamps growth at the screen edge; make room before resizing.
        let top = NSScreen.screens.first?.frame.maxY ?? 0
        let point = CGPoint(x: window["x"] as? Double ?? 0, y: window["y"] as? Double ?? 0)
        if let screen = NSScreen.screens.first(where: { screen in
            CGRect(x: screen.frame.minX,y: top-screen.frame.maxY,width:screen.frame.width,height:screen.frame.height).contains(point)
        }) {
            let frame = screen.visibleFrame
            let area = CGRect(x:frame.minX,y:top-frame.maxY,width:frame.width,height:frame.height)
            size.width = min(size.width,area.width);size.height = min(size.height,area.height)
            var origin = CGPoint(x:max(area.minX,min(point.x,area.maxX-size.width)),y:max(area.minY,min(point.y,area.maxY-size.height)))
            if origin != point, let position = AXValueCreate(.cgPoint,&origin) {
                AXUIElementSetAttributeValue(selectedWindow!,kAXPositionAttribute as CFString,position)
            }
        }
        guard let value = AXValueCreate(.cgSize, &size), AXUIElementSetAttributeValue(selectedWindow!, kAXSizeAttribute as CFString, value) == .success else {
            throw NSError(domain: "Swarm", code: 5, userInfo: [NSLocalizedDescriptionKey: "This app does not allow its window to be resized."])
        }
        return ["ok": true]
    }
    if request["kind"] as? String == "key", let key = request["key"] as? String,
       pressShortcut(application, key: key, modifiers: request["modifiers"] as? [String] ?? []) {
        usleep(20000)
        return ["ok": true]
    }
    let source = CGEventSource(stateID: .privateState)
    var flags: CGEventFlags = []
    for modifier in request["modifiers"] as? [String] ?? [] {
        if modifier == "meta" { flags.insert(.maskCommand) }
        if modifier == "ctrl" { flags.insert(.maskControl) }
        if modifier == "alt" { flags.insert(.maskAlternate) }
        if modifier == "shift" { flags.insert(.maskShift) }
    }
    let kind = request["kind"] as? String ?? ""
    let post: (CGEvent?) -> Void = { event in
        guard let event = event else { return }
        event.flags = flags
        event.postToPid(pid_t(pid))
        if debugInput && traceCount < 512 && Date().timeIntervalSince(lastTrace) >= 0.25 {
            lastTrace = Date()
            traceCount += 1
            let origin = CGPoint(x:window["x"] as? Double ?? 0,y:window["y"] as? Double ?? 0)
            var trace: [String:Any] = ["event":"native.input.posted","at":lastTrace.timeIntervalSince1970,"requestId":request["requestId"] as? Int ?? 0,"windowId":id,"pid":pid,"dispatch":"CGEvent.postToPid","kind":kind,"type":event.type.rawValue]
            if kind == "pointer" || kind == "scroll" {
                trace["bounds"] = ["x":origin.x,"y":origin.y,"width":window["width"] as? Double ?? 0,"height":window["height"] as? Double ?? 0]
                trace["global"] = ["x":event.location.x,"y":event.location.y]
                trace["local"] = ["x":event.location.x-origin.x,"y":event.location.y-origin.y]
            }
            if let data = try? JSONSerialization.data(withJSONObject:trace) { FileHandle.standardError.write(data+Data([10])) }
        }
    }
    if kind == "text" {
        let text = request["text"] as? String ?? ""
        let units = Array(text.utf16)
        for offset in stride(from: 0, to: units.count, by: 20) {
            let chunk = Array(units[offset..<min(offset + 20, units.count)])
            for down in [true, false] {
                let event = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down)
                chunk.withUnsafeBufferPointer { event?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: $0.baseAddress) }
                post(event)
            }
        }
    } else if kind == "key" {
        guard let key = keys[request["key"] as? String ?? ""] ?? keys[(request["key"] as? String ?? "").lowercased()] else { throw NSError(domain: "Swarm", code: 3, userInfo: [NSLocalizedDescriptionKey: "Unsupported shortcut key"]) }
        let name = request["key"] as? String ?? ""
        let characters: [String:String] = ["Enter":"\r","Tab":"\t","Backspace":"\u{8}","Escape":"\u{1B}","ArrowUp":"\u{F700}","ArrowDown":"\u{F701}","ArrowLeft":"\u{F702}","ArrowRight":"\u{F703}","Home":"\u{F729}","End":"\u{F72B}","PageUp":"\u{F72C}","PageDown":"\u{F72D}","Delete":"\u{F728}"]
        let unicode = Array((characters[name] ?? name).utf16)
        for down in [true,false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down)
            unicode.withUnsafeBufferPointer { event?.keyboardSetUnicodeString(stringLength: unicode.count, unicodeString: $0.baseAddress) }
            post(event)
        }
    } else if kind == "scroll" {
        let event = CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2,
                            wheel1: -Int32(request["deltaY"] as? Double ?? 0), wheel2: -Int32(request["deltaX"] as? Double ?? 0), wheel3: 0)
        let origin = CGPoint(x:window["x"] as? Double ?? 0,y:window["y"] as? Double ?? 0)
        let point = CGPoint(x:origin.x+(request["x"] as? Double ?? 0.5)*(window["width"] as? Double ?? 1),y:origin.y+(request["y"] as? Double ?? 0.5)*(window["height"] as? Double ?? 1))
        post(try targetPointer(event,windowId:id,origin:origin,point:point))
    } else if kind == "pointer" {
        let x = window["x"] as? Double ?? 0, y = window["y"] as? Double ?? 0
        let width = window["width"] as? Double ?? 1, height = window["height"] as? Double ?? 1
        let point = CGPoint(x: x + (request["x"] as? Double ?? 0) * width, y: y + (request["y"] as? Double ?? 0) * height)
        let right = (request["button"] as? Int ?? 0) == 2
        let middle = (request["button"] as? Int ?? 0) == 1
        let phase = request["phase"] as? String ?? "move"
        let clickKey = "\(id):\(request["button"] as? Int ?? 0)"
        let type: CGEventType = phase == "down" ? (middle ? .otherMouseDown : right ? .rightMouseDown : .leftMouseDown) : phase == "up" ? (middle ? .otherMouseUp : right ? .rightMouseUp : .leftMouseUp) : ((request["button"] as? Int ?? -1) >= 0 ? (middle ? .otherMouseDragged : right ? .rightMouseDragged : .leftMouseDragged) : .mouseMoved)
        if phase == "down" {
            let now = Date()
            let previous = clicks[clickKey]
            let count: Int64 = previous.map { now.timeIntervalSince($0.time) < NSEvent.doubleClickInterval && hypot(point.x-$0.point.x,point.y-$0.point.y) < 4 ? min(3,$0.count+1):1 } ?? 1
            clicks = clicks.filter { $0.value.held || now.timeIntervalSince($0.value.time) < NSEvent.doubleClickInterval }
            clicks[clickKey] = (point,now,count,true)
        }
        let event = try targetPointer(CGEvent(mouseEventSource:source,mouseType:type,mouseCursorPosition:point,mouseButton:middle ? .center:right ? .right:.left),windowId:id,origin:CGPoint(x:x,y:y),point:point)
        event.setIntegerValueField(.mouseEventClickState,value:clicks[clickKey]?.count ?? 1)
        if phase == "up", var click = clicks[clickKey] { click.held = false; clicks[clickKey] = click }
        post(event)
    }
    // Only an app switch needs the app to consume the event before focus returns to Swarm;
    // keys, text, scrolls and moves go straight back so the next event is not held up.
    if activate { usleep(20000) }
    return ["ok": true]
}

while let line = readLine() {
    do {
        let data = Data(line.utf8)
        let request = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        let id = request["requestId"] as? Int ?? 0
        do {
            let result = try handle(request)
            let response = try JSONSerialization.data(withJSONObject: ["requestId": id, "result": result], options: [.sortedKeys])
            print(String(decoding: response, as: UTF8.self))
        } catch {
            let response = try JSONSerialization.data(withJSONObject: ["requestId": id, "error": error.localizedDescription])
            print(String(decoding: response, as: UTF8.self))
        }
        fflush(stdout)
    } catch { }
}
