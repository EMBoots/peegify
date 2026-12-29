import AppKit
import WebKit

final class PeegWindow: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    let window: NSWindow
    let web: WKWebView
    var upcoming: [String] = []
    private let media = Media(), updates = Updates(), rest: Rest
    private var mini = false, wasZoomed = false, whole = NSRect.zero, press: NSEvent?, watcher: Any?
    private let frameFile = App.folder.appendingPathComponent("window.json"), coverFile = App.folder.appendingPathComponent("cover.jpg")
    private static let small = NSSize(width: 760, height: 520), bar: CGFloat = 44

    override init() {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Page(), forURLScheme: "peegify")
        c.userContentController.addUserScript(WKUserScript(source: Page.bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.preferences.isElementFullscreenEnabled = false
        if #available(macOS 14.0, *) { c.preferences.inactiveSchedulingPolicy = .none }
        web = WKWebView(frame: .zero, configuration: c)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1320, height: 840), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        rest = Rest(window)
        super.init()
        c.userContentController.add(self, name: "peegify")
        // WebKit slows down the clocks of a page nobody sees. Peegify needs them to keep the queue filled, and stops drawing by itself.
        // These switches have no public name; on a macOS without them the queue is only filled a little later.
        func off(_ on: NSObject, _ name: String) {
            let s = Selector((name))
            guard on.responds(to: s), let f = on.method(for: s) else { App.log("no \(name)"); return }
            typealias Setter = @convention(c) (AnyObject, Selector, ObjCBool) -> Void
            unsafeBitCast(f, to: Setter.self)(on, s, false)
        }
        off(web, "_setWindowOcclusionDetectionEnabled:")
        for n in ["_setHiddenPageDOMTimerThrottlingEnabled:", "_setHiddenPageDOMTimerThrottlingAutoIncreases:", "_setPageVisibilityBasedProcessSuppressionEnabled:"] { off(web.configuration.preferences, n) }
        web.navigationDelegate = self; web.uiDelegate = self
        web.allowsMagnification = false; web.allowsBackForwardNavigationGestures = false
        web.setValue(false, forKey: "drawsBackground")
        window.title = "Peegify"; window.titleVisibility = .hidden; window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(srgbRed: 22 / 255, green: 22 / 255, blue: 22 / 255, alpha: 1)
        window.appearance = NSAppearance(named: .darkAqua)
        window.isReleasedWhenClosed = false; window.minSize = PeegWindow.small; window.tabbingMode = .disallowed
        window.collectionBehavior = [.fullScreenPrimary, .managed]
        window.contentView = web; window.delegate = self
        restore()
        watcher = NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] e in self?.press = e; return e }
    }

    func start() {
        media.changed = { [weak self] d in self?.send("media", d) }
        updates.changed = { [weak self] in if let s = self { s.send("update", s.updates.state()) } }
        rest.changed = { [weak self] in if let s = self { s.media.resting = s.rest.away; s.send("rest", s.resting()) } }
        Spotify.start(); media.start()
        web.load(URLRequest(url: URL(string: Page.origin + "index.html")!))
        show(); rest.start(); updates.start()
        #if TESTING
        Test.start(self)
        #endif
    }
    func show() { if window.isMiniaturized { window.deminiaturize(nil) }; window.makeKeyAndOrderFront(nil); buttons() }
    func focused() { media.ask(); send("focus", NSNull()) }

    // ------------------------------------------------------------ page
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == "peegify", let b = m.body as? [String: Any],
              let id = b["id"] as? NSNumber, let method = b["method"] as? String else { return }
        let args = b["args"] as? [Any] ?? []
        dispatch(method, args) { r in
            switch r {
            case .success(let v): self.post(["id": id, "result": v])
            case .failure(let e): self.post(["id": id, "error": e.localizedDescription])
            }
        }
    }
    private func post(_ m: [String: Any]) { web.callAsyncJavaScript("__peegify(m)", arguments: ["m": m], in: nil, in: .page, completionHandler: nil) }
    private func send(_ event: String, _ data: Any) { post(["event": event, "data": data]) }

    private func dispatch(_ method: String, _ a: [Any], _ reply: @escaping (Result<Any, Error>) -> Void) {
        func text(_ i: Int) -> String { i < a.count ? (a[i] as? String ?? (a[i] as? NSNumber)?.stringValue ?? "") : "" }
        func flag(_ i: Int) -> Bool { i < a.count && (a[i] as? NSNumber)?.boolValue == true }
        let yes = { reply(.success(true)) }
        switch method {
        case "cli":
            Cli.run(a.indices.map(text)) { r in reply(r.map { ["code": NSNumber(value: $0.code), "out": $0.out, "err": $0.err] as [String: Any] }) }
        case "media": media.act(text(0), a.count > 1 ? (a[1] as? NSNumber)?.doubleValue ?? 0 : 0) { reply(.success($0)) }
        case "media.state": reply(.success(media.state()))
        case "spotify.start": Spotify.start(); yes()
        case "spotify.tuck": if a.count > 1 { Spotify.wanted = !flag(0) }; Spotify.tuck(flag(0)); yes()      // the second one: this is your setting
        case "spotify.icon": reply(.success(Spotify.hasIcon))
        case "spotify.show": Spotify.show(); yes()
        case "spotify.restart": Spotify.restart(yes)
        case "spotify.quality": reply(.success(Spotify.quality(text(0))))
        case "spotify.installed": reply(.success(Spotify.installed))
        case "cover.keep":                                   // the picture for a new playlist; Spotify's tool wants a file
            do {
                guard let d = Data(base64Encoded: text(0)) else { throw Trouble("The picture could not be read") }
                try FileManager.default.createDirectory(at: App.folder, withIntermediateDirectories: true)
                try d.write(to: coverFile); reply(.success(coverFile.path))
            } catch { reply(.failure(error)) }
        case "cover.drop": try? FileManager.default.removeItem(at: coverFile); yes()
        case "update.state": reply(.success(updates.state()))
        case "update.check": updates.check { reply(.success(self.updates.state())) }
        case "update.download": updates.download(); yes()
        case "update.install": reply(.success(updates.install())); if updates.leaving { NSApp.terminate(nil) }
        case "upcoming": upcoming = a.indices.map(text); yes()
        case "link": open(text(0)); yes()
        case "copy": NSPasteboard.general.clearContents(); NSPasteboard.general.setString(text(0), forType: .string); yes()
        case "win.min": window.miniaturize(nil); yes()
        case "win.max": if mini { setMini(false) } else { window.zoom(nil) }; yes()
        case "win.close": window.close(); yes()
        case "win.mini": setMini(flag(0)); reply(.success(mini))
        case "win.drag": if let e = press, NSEvent.pressedMouseButtons & 1 == 1 { window.performDrag(with: e) }; yes()
        case "win.state": reply(.success(state()))
        case "win.rest": reply(.success(resting()))
        default:
            #if TESTING
            if Test.handle(method, a, reply) { return }
            #endif
            reply(.failure(Trouble("Unknown method " + method)))
        }
    }
    private func open(_ url: String) { if let u = URL(string: url), u.scheme == "https" { NSWorkspace.shared.open(u) } }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler done: @escaping (WKNavigationActionPolicy) -> Void) {
        done(a.request.url?.absoluteString.hasPrefix(Page.origin) == true ? .allow : .cancel)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        open(a.request.url?.absoluteString ?? ""); return nil
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { App.log("The page stopped and was loaded again"); w.reload() }

    // ------------------------------------------------------------ window
    private func state() -> [String: Any] {
        let full = window.styleMask.contains(.fullScreen)
        return ["max": window.isZoomed && !full && !mini, "min": window.isMiniaturized, "mini": mini, "full": full]
    }
    private func resting() -> [String: Any] { ["away": rest.away, "game": rest.game] }
    private func moved() { buttons(); send("window", state()) }

    // the red, yellow and green buttons belong in the middle of Peegify's own top bar, which is taller than a title bar
    private func buttons() {
        guard !window.styleMask.contains(.fullScreen), let close = window.standardWindowButton(.closeButton), let title = close.superview?.superview else { return }
        let all = [close, window.standardWindowButton(.miniaturizeButton), window.standardWindowButton(.zoomButton)].compactMap { $0 }
        all.forEach { $0.isHidden = mini }
        title.frame = NSRect(x: 0, y: window.frame.height - PeegWindow.bar, width: window.frame.width, height: PeegWindow.bar)
        for (i, b) in all.enumerated() { b.setFrameOrigin(NSPoint(x: 18 + CGFloat(i) * 20, y: (PeegWindow.bar - b.frame.height) / 2 - 3)) }
    }
    func windowDidResize(_ n: Notification) { moved() }
    func windowDidMiniaturize(_ n: Notification) { moved(); rest.look() }
    func windowDidDeminiaturize(_ n: Notification) { moved(); rest.look() }
    func windowDidEnterFullScreen(_ n: Notification) { moved() }
    func windowDidExitFullScreen(_ n: Notification) { moved() }
    func windowDidBecomeKey(_ n: Notification) { buttons() }
    func windowWillClose(_ n: Notification) { save(); DispatchQueue.main.async { self.rest.look() } }

    private func setMini(_ on: Bool) {
        if on == mini { return }
        if on && window.styleMask.contains(.fullScreen) { return }
        if on {
            wasZoomed = window.isZoomed; whole = window.frame; mini = true
            window.minSize = NSSize(width: 320, height: 110)
            let area = (window.screen ?? NSScreen.main)?.visibleFrame ?? .zero
            window.setFrame(NSRect(x: area.maxX - 416, y: area.minY + 16, width: 400, height: 132), display: true)
            window.level = .floating; window.collectionBehavior = [.fullScreenNone, .managed]
        } else {
            mini = false
            window.level = .normal; window.collectionBehavior = [.fullScreenPrimary, .managed]
            window.setFrame(whole, display: true); window.minSize = PeegWindow.small
        }
        moved()
    }

    private func restore() {
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(width: min(1320, area.width - 60), height: min(840, area.height - 60))
        var r = NSRect(x: area.midX - size.width / 2, y: area.midY - size.height / 2, width: size.width, height: size.height)
        if let d = try? Data(contentsOf: frameFile), let v = try? JSONDecoder().decode([Double].self, from: d), v.count == 4 {
            let was = NSRect(x: v[0], y: v[1], width: max(v[2], PeegWindow.small.width), height: max(v[3], PeegWindow.small.height))
            // only if its top bar would still be on a screen that exists
            if NSScreen.screens.contains(where: { $0.visibleFrame.contains(NSPoint(x: was.midX, y: was.maxY - 20)) }) { r = was }
        }
        window.setFrame(r, display: false)
    }
    func save() {
        if window.styleMask.contains(.fullScreen) { return }
        let f = mini ? whole : window.frame
        try? FileManager.default.createDirectory(at: App.folder, withIntermediateDirectories: true)
        try? JSONEncoder().encode([f.minX, f.minY, f.width, f.height].map(Double.init)).write(to: frameFile)
    }
}
