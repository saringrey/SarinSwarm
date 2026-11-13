import AppKit
import ApplicationServices
import Carbon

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

// Background pointer routing is not exposed by public AppKit. Resolve the SPI
// at runtime so an OS change produces an error, never a crash or a raised app.
private let skyLight = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight",RTLD_LAZY)
private let postWindowEvent = skyLight.flatMap {dlsym($0,"SLEventPostToPid")}.map {
    unsafeBitCast($0,to:(@convention(c) (pid_t,CGEvent)->Void).self)
}
private let setWindowEventField = skyLight.flatMap {dlsym($0,"SLEventSetIntegerValueField")}.map {
    unsafeBitCast($0,to:(@convention(c) (CGEvent,UInt32,Int64)->Void).self)
}
private let postWindowFocus = skyLight.flatMap {dlsym($0,"SLPSPostEventRecordTo")}.map {
    unsafeBitCast($0,to:(@convention(c) (UnsafeRawPointer,UnsafeRawPointer)->Int32).self)
}
private let identifyProcess = dlopen(nil,RTLD_LAZY).flatMap {dlsym($0,"GetProcessForPID")}.map {
    unsafeBitCast($0,to:(@convention(c) (pid_t,UnsafeMutableRawPointer)->Int32).self)
}
func tuning(_ name: String, _ fallback: Double) -> Double { ProcessInfo.processInfo.environment[name].flatMap(Double.init) ?? fallback }
// How long the app gets to act on the focus record, and on the introductory click, before the real press follows.
let primeWait = useconds_t(tuning("SWARM_PRIME_WAIT_MS", 50) * 1000), primeSettle = useconds_t(tuning("SWARM_PRIME_SETTLE_MS", 20) * 1000)
// A window stays introduced for a moment: the second press of a double-click must not pay for it again.
let primeKeep = tuning("SWARM_PRIME_KEEP_MS", 700) / 1000
var primedAt: [Int: Date] = [:]
func primeWindow(pid:pid_t,id:Int) throws {
    var serial = ProcessSerialNumber()
    guard let identify = identifyProcess, let postFocus = postWindowFocus,
          withUnsafeMutablePointer(to:&serial,{identify(pid,UnsafeMutableRawPointer($0))}) == 0 else {
        throw NSError(domain:"Swarm",code:7,userInfo:[NSLocalizedDescriptionKey:"Background window focus is unavailable on this macOS version."])
    }
    // WindowServer's 248-byte focus record names the window inside its app;
    // it does not make that process the user's frontmost application.
    var record = Data(repeating:0,count:248)
    record[4]=248; record[8]=13; record[0x8a]=1
    var number=UInt32(id).littleEndian
    withUnsafeBytes(of:&number) {record.replaceSubrange(0x3c..<0x40,with:$0)}
    let result = withUnsafePointer(to:&serial) {psn in record.withUnsafeBytes {postFocus(UnsafeRawPointer(psn),$0.baseAddress!)} }
    guard result == 0 else {
        throw NSError(domain:"Swarm",code:4,userInfo:[NSLocalizedDescriptionKey:"This window could not receive background focus. Select it again before controlling it."])
    }
    usleep(primeWait)
}

func targetPointer(_ event: CGEvent?, windowId: Int, origin: CGPoint, point: CGPoint) throws -> CGEvent {
    guard let event = event, let setWindowLocation = setWindowLocation,
          let setWindowEventField = setWindowEventField, postWindowEvent != nil else {
        throw NSError(domain:"Swarm",code:7,userInfo:[NSLocalizedDescriptionKey:"Window-local pointer input is unavailable on this macOS version."])
    }
    event.location = point
    event.setIntegerValueField(.mouseEventSubtype,value:3)
    event.setIntegerValueField(.mouseEventNumber,value:event.type == .mouseMoved ? 2:3)
    setWindowLocation(event,CGPoint(x:point.x-origin.x,y:point.y-origin.y))
    // The WindowServer normally fills these before delivery. Direct process
    // delivery skips that step, including the window identity (Quartz field 51).
    setWindowEventField(event,51,Int64(windowId))
    setWindowEventField(event,58,Int64(windowId))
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

// Where each mirrored window was before it was tucked behind its pane, so it can go back there
// when the pane closes or Swarm quits.
var originals: [Int: (pid: pid_t, frame: CGRect)] = [:]
func windowFrame(_ window: AXUIElement) -> CGRect? {
    var rawPosition: CFTypeRef?, rawSize: CFTypeRef?
    guard AXUIElementCopyAttributeValue(window, kAXPositionAttribute as CFString, &rawPosition) == .success,
          AXUIElementCopyAttributeValue(window, kAXSizeAttribute as CFString, &rawSize) == .success,
          let position = rawPosition, let size = rawSize,
          CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var origin = CGPoint.zero, extent = CGSize.zero
    guard AXValueGetValue(unsafeBitCast(position, to: AXValue.self), .cgPoint, &origin),
          AXValueGetValue(unsafeBitCast(size, to: AXValue.self), .cgSize, &extent) else { return nil }
    return CGRect(origin: origin, size: extent)
}
@discardableResult func setOrigin(_ window: AXUIElement, _ point: CGPoint) -> Bool {
    var origin = point
    guard let value = AXValueCreate(.cgPoint, &origin) else { return false }
    return AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, value) == .success
}
@discardableResult func setExtent(_ window: AXUIElement, _ extent: CGSize) -> Bool {
    var extent = extent
    guard let value = AXValueCreate(.cgSize, &extent) else { return false }
    return AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, value) == .success
}
func restore(_ id: Int) {
    guard let saved = originals.removeValue(forKey: id),
          let window = axWindow(AXUIElementCreateApplication(saved.pid), id: id) else { return }
    // Position first: AppKit limits a window's size to the screen it is on at the time.
    setOrigin(window, saved.frame.origin); setExtent(window, saved.frame.size); setOrigin(window, saved.frame.origin)
}

// Virtual key for each physical key position, named as the DOM names them (KeyboardEvent.code).
// Shortcuts are sent by position, so they match what a real keyboard produces on any layout.
let codes: [String: CGKeyCode] = ["KeyA":0,"KeyS":1,"KeyD":2,"KeyF":3,"KeyH":4,"KeyG":5,"KeyZ":6,"KeyX":7,"KeyC":8,"KeyV":9,"IntlBackslash":10,"KeyB":11,
    "KeyQ":12,"KeyW":13,"KeyE":14,"KeyR":15,"KeyY":16,"KeyT":17,"Digit1":18,"Digit2":19,"Digit3":20,"Digit4":21,"Digit6":22,"Digit5":23,
    "Equal":24,"Digit9":25,"Digit7":26,"Minus":27,"Digit8":28,"Digit0":29,"BracketRight":30,"KeyO":31,"KeyU":32,"BracketLeft":33,"KeyI":34,"KeyP":35,
    "Enter":36,"KeyL":37,"KeyJ":38,"Quote":39,"KeyK":40,"Semicolon":41,"Backslash":42,"Comma":43,"Slash":44,"KeyN":45,"KeyM":46,"Period":47,
    "Tab":48,"Space":49,"Backquote":50,"Backspace":51,"Escape":53,
    "NumpadDecimal":65,"NumpadMultiply":67,"NumpadAdd":69,"NumLock":71,"NumpadDivide":75,"NumpadEnter":76,"NumpadSubtract":78,"NumpadEqual":81,
    "Numpad0":82,"Numpad1":83,"Numpad2":84,"Numpad3":85,"Numpad4":86,"Numpad5":87,"Numpad6":88,"Numpad7":89,"Numpad8":91,"Numpad9":92,
    "F5":96,"F6":97,"F7":98,"F3":99,"F8":100,"F9":101,"F11":103,"F13":105,"F16":106,"F14":107,"F10":109,"F12":111,"F15":113,
    "Help":114,"Insert":114,"Home":115,"PageUp":116,"Delete":117,"F4":118,"End":119,"F2":120,"PageDown":121,"F1":122,
    "ArrowLeft":123,"ArrowRight":124,"ArrowDown":125,"ArrowUp":126]
// The same keys by the character or name they produce, for callers that only know that.
let keys: [String: CGKeyCode] = ["Enter":36, "Tab":48, "Space":49, " ":49, "Backspace":51, "Escape":53,
    "ArrowLeft":123, "ArrowRight":124, "ArrowDown":125, "ArrowUp":126, "Delete":117, "Clear":71, "Help":114, "Insert":114,
    "Home":115, "End":119, "PageUp":116, "PageDown":121,
    "F1":122,"F2":120,"F3":99,"F4":118,"F5":96,"F6":97,"F7":98,"F8":100,"F9":101,"F10":109,"F11":103,"F12":111,"F13":105,"F14":107,"F15":113,"F16":106,
    "1":18,"2":19,"3":20,"4":21,"6":22,"5":23,"9":25,"7":26,"8":28,"0":29,"=":24,"-":27,"[":33,"]":30,"\\":42,";":41,"\'":39,",":43,".":47,"/":44,"`":50,
    "!":18,"@":19,"#":20,"$":21,"^":22,"%":23,"(":25,"&":26,"*":28,")":29,"+":24,"_":27,"{":33,"}":30,"|":42,":":41,"\"":39,"<":43,">":47,"?":44,"~":50,
    "a":0,"s":1,"d":2,"f":3,"h":4,"g":5,"z":6,"x":7,"c":8,"v":9,"b":11,"q":12,"w":13,"e":14,"r":15,"y":16,"t":17,"o":31,"u":32,"i":34,"p":35,"l":37,"j":38,"k":40,"n":45,"m":46]
// What AppKit reports as the characters of a key that types nothing.
let keyCharacters: [String: String] = ["Enter":"\r","Tab":"\t","Backspace":"\u{7F}","Escape":"\u{1B}","ArrowUp":"\u{F700}","ArrowDown":"\u{F701}","ArrowLeft":"\u{F702}","ArrowRight":"\u{F703}",
    "F1":"\u{F704}","F2":"\u{F705}","F3":"\u{F706}","F4":"\u{F707}","F5":"\u{F708}","F6":"\u{F709}","F7":"\u{F70A}","F8":"\u{F70B}","F9":"\u{F70C}","F10":"\u{F70D}","F11":"\u{F70E}","F12":"\u{F70F}",
    "F13":"\u{F710}","F14":"\u{F711}","F15":"\u{F712}","F16":"\u{F713}","Insert":"\u{F727}","Help":"\u{F746}","Delete":"\u{F728}","Home":"\u{F729}","End":"\u{F72B}","PageUp":"\u{F72C}","PageDown":"\u{F72D}","Clear":"\u{F739}","Space":" "]
// Keys a real keyboard marks as function or keypad keys; apps read these flags to tell them apart.
let functionKeys: Set<CGKeyCode> = [96,97,98,99,100,101,103,105,106,107,109,111,113,114,115,116,117,118,119,120,121,122,123,124,125,126]
let keypadKeys: Set<CGKeyCode> = [65,67,69,71,75,76,78,81,82,83,84,85,86,87,88,89,91,92,123,124,125,126]
// The unshifted U.S. character at each position, to find a shortcut's menu item when Shift changed the character.
let baseCharacters: [CGKeyCode: String] = { var table: [CGKeyCode: String] = [:]; for (name, code) in keys where name.count == 1 && !"!@#$^%(&*)+_{}|:\"<>?~ ".contains(name) { table[code] = name }; return table }()

// AppKit menu shortcuts in inactive apps do not consistently consume Quartz
// key equivalents. Invoke the application's actual menu action when available.
func pressShortcut(_ application: AXUIElement, key: String, base: String?, modifiers: [String]) -> Bool {
    guard modifiers.contains("meta") else { return false }
    var bar: CFTypeRef?
    guard AXUIElementCopyAttributeValue(application, kAXMenuBarAttribute as CFString, &bar) == .success,
          let bar = bar else { return false }
    var stack: [AXUIElement] = [unsafeBitCast(bar, to: AXUIElement.self)]
    var remaining = 2000
    let mask = (modifiers.contains("shift") ? 1 : 0) | (modifiers.contains("alt") ? 2 : 0) | (modifiers.contains("ctrl") ? 4 : 0)
    // ⌘⇧] reaches us as "}". A menu may list that shortcut as "}" or as ⇧ with "]", so accept either spelling.
    var wanted: [(String, Int)] = [(key.lowercased(), mask)]
    if let base = base, base != key.lowercased() { wanted.append((base, mask)) }
    if mask & 1 == 1, key.lowercased() != base { wanted.append((key.lowercased(), mask & ~1)) }
    while let element = stack.popLast(), remaining > 0 {
        remaining -= 1
        var character: CFTypeRef?, flags: CFTypeRef?, enabled: CFTypeRef?
        AXUIElementCopyAttributeValue(element, kAXMenuItemCmdCharAttribute as CFString, &character)
        AXUIElementCopyAttributeValue(element, kAXMenuItemCmdModifiersAttribute as CFString, &flags)
        AXUIElementCopyAttributeValue(element, kAXEnabledAttribute as CFString, &enabled)
        if let character = character as? String, !character.isEmpty,
           wanted.contains(where: { $0.0 == character.lowercased() && $0.1 == ((flags as? NSNumber)?.intValue ?? 0) & 7 }), (enabled as? Bool) != false,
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
    let kindStr = request["kind"] as? String ?? ""
    let phaseStr = request["phase"] as? String ?? ""
    let click = kindStr == "pointer" && phaseStr == "down"
    // Hover and drag moves need no AX focus: the windowId fields scope them, and a drag's
    // window was focused by its mouse-down. Scrolls, keys and menus focus the selected
    // sibling so input never lands in the wrong window of the same app.
    let isMove = kindStr == "pointer" && phaseStr == "move"
    let isScroll = kindStr == "scroll"
    let focusWindow = click || isScroll || ["key", "text", "menu"].contains(kindStr) || mode == "menu"
    // Keep Swarm frontmost while the selected app consumes addressed input.
    // stdin blocks the main run loop; refresh AppKit's cached activation state, but not for
    // moves, which arrive every frame and never switch apps.
    if !isMove { RunLoop.current.run(until: Date().addingTimeInterval(0.001)) }
    let foreground = isMove ? nil : NSWorkspace.shared.frontmostApplication
    let returnPid = request["returnPid"] as? Int
    // Scrolling works over a window that is not in front, in macOS and so here; clicks and keys
    // only count while Swarm (or the app itself) is the app the user is in.
    if focusWindow, !isScroll, let returnPid = returnPid,
       foreground?.processIdentifier != pid_t(returnPid), foreground?.processIdentifier != pid_t(pid) {
        throw NSError(domain: "Swarm", code: 4, userInfo: [NSLocalizedDescriptionKey: "Return to Swarm before controlling this app."])
    }
    // Focus the selected sibling so input and menu actions reach this pane.
    let application = AXUIElementCreateApplication(pid_t(pid))
    let needsWindow = focusWindow || mode == "resize" || mode == "caret"
    if mode == "restore" { restore(id); return ["ok": true] }
    let selectedWindow: AXUIElement? = needsWindow ? axWindow(application, id: id) : nil
    if needsWindow && selectedWindow == nil {
        throw NSError(domain:"Swarm",code:2,userInfo:[NSLocalizedDescriptionKey:"This window has closed or no longer exposes its controls. Choose another window."])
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
        if originals[id] == nil, let current = windowFrame(selectedWindow!) {
            if originals.count > 64 { originals.removeAll() }
            originals[id] = (pid_t(pid), current)
        }
        if let x = request["x"] as? Double, let y = request["y"] as? Double {
            // Docked: the window sits exactly behind the pane that shows it. The pointer is then over
            // the same spot in both, switching to the app finds its window where its picture was,
            // and nothing of it shows around Swarm.
            let pane = CGRect(x: x, y: y, width: width, height: height)
            setOrigin(selectedWindow!, pane.origin)
            if request["fit"] as? Bool ?? true, !setExtent(selectedWindow!, pane.size) {
                throw NSError(domain: "Swarm", code: 5, userInfo: [NSLocalizedDescriptionKey: "This app does not allow its window to be resized."])
            }
            // An app may refuse the exact size (a minimum width, say). The picture is centred in the pane, so centre the window too.
            let actual = windowFrame(selectedWindow!)?.size ?? pane.size
            let origin = CGPoint(x: (pane.midX - actual.width / 2).rounded(), y: (pane.midY - actual.height / 2).rounded())
            if origin != pane.origin { setOrigin(selectedWindow!, origin) }
            return ["ok": true, "x": Double(origin.x), "y": Double(origin.y), "width": Double(actual.width), "height": Double(actual.height)]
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
    let keyName = request["key"] as? String ?? ""
    let virtualKey: CGKeyCode? = codes[request["code"] as? String ?? ""] ?? keys[keyName] ?? keys[keyName.lowercased()]
    if request["kind"] as? String == "key", !keyName.isEmpty,
       pressShortcut(application, key: keyName, base: virtualKey.flatMap { baseCharacters[$0] }, modifiers: request["modifiers"] as? [String] ?? []) {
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
        if kind == "pointer" || kind == "scroll" {
            setWindowEventField?(event,40,Int64(pid))
            postWindowEvent?(pid_t(pid),event)
        } else {event.postToPid(pid_t(pid))}
        if debugInput && traceCount < 512 && Date().timeIntervalSince(lastTrace) >= 0.25 {
            lastTrace = Date()
            traceCount += 1
            let origin = CGPoint(x:window["x"] as? Double ?? 0,y:window["y"] as? Double ?? 0)
            var trace: [String:Any] = ["event":"native.input.posted","at":lastTrace.timeIntervalSince1970,"requestId":request["requestId"] as? Int ?? 0,"windowId":id,"pid":pid,"dispatch":kind == "pointer" || kind == "scroll" ? "SLEventPostToPid":"CGEvent.postToPid","kind":kind,"type":event.type.rawValue]
            if kind == "pointer" || kind == "scroll" {
                trace["bounds"] = ["x":origin.x,"y":origin.y,"width":window["width"] as? Double ?? 0,"height":window["height"] as? Double ?? 0]
                trace["global"] = ["x":event.location.x,"y":event.location.y]
                trace["local"] = ["x":event.location.x-origin.x,"y":event.location.y-origin.y]
            }
            if let data = try? JSONSerialization.data(withJSONObject:trace) { FileHandle.standardError.write(data+Data([10])) }
        }
    }
    if click, primedAt[id].map({ Date().timeIntervalSince($0) > primeKeep }) ?? true {
        try primeWindow(pid:pid_t(pid),id:id)
        let origin = CGPoint(x:window["x"] as? Double ?? 0,y:window["y"] as? Double ?? 0)
        // AppKit consumes an inactive window's first click. Prime its event
        // routing outside the entire frame before delivering the user's actual press.
        // (-1,-1) is too close: a resizable window can treat it as its resize corner.
        for (type,number) in [(CGEventType.leftMouseDown,1),(CGEventType.leftMouseUp,2)] {
            let event = try targetPointer(CGEvent(mouseEventSource:source,mouseType:type,mouseCursorPosition:CGPoint(x:-10000,y:-10000),mouseButton:.left),windowId:id,origin:origin,point:CGPoint(x:-10000,y:-10000))
            setWindowLocation?(event,CGPoint(x:-10000,y:-10000))
            event.setIntegerValueField(.mouseEventNumber,value:Int64(number))
            setWindowEventField?(event,40,Int64(pid))
            postWindowEvent?(pid_t(pid),event)
            usleep(1000)
        }
        usleep(primeSettle)
    }
    if click { if primedAt.count > 64 { primedAt.removeAll() }; primedAt[id] = Date() }
    if kind == "text" {
        let text = request["text"] as? String ?? ""
        let units = Array(text.utf16)
        // One typed character keeps the key it came from, so apps that read key positions see the real key.
        let typedKey: CGKeyCode = text.count == 1 ? virtualKey ?? 0 : 0
        for offset in stride(from: 0, to: units.count, by: 20) {
            let chunk = Array(units[offset..<min(offset + 20, units.count)])
            for down in [true, false] {
                let event = CGEvent(keyboardEventSource: source, virtualKey: typedKey, keyDown: down)
                chunk.withUnsafeBufferPointer { event?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: $0.baseAddress) }
                post(event)
            }
        }
    } else if kind == "key" {
        // A key this keyboard table does not know (a media key, say) is dropped, as it would be by an app that has no use for it.
        guard let key = virtualKey else { return ["ok": false] }
        let unicode = Array((keyCharacters[keyName] ?? (keyName.count == 1 ? keyName : "")).utf16)
        if functionKeys.contains(key) { flags.insert(.maskSecondaryFn) }
        if keypadKeys.contains(key) { flags.insert(.maskNumericPad) }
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
// Swarm has quit or gone away: put every window back where its owner left it.
for id in Array(originals.keys) { restore(id) }
