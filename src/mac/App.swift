import AppKit

final class App: NSObject, NSApplicationDelegate {
    static let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0"
    // a test copy gets its own folder and its own stand-in for Spotify
    static let environment = ProcessInfo.processInfo.environment
    static let folder: URL = {
        if let own = environment["PEEGIFY_DATA"] { return URL(fileURLWithPath: own) }
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Peegify")
    }()

    private var window: PeegWindow!
    private var awake: NSObjectProtocol?

    static func log(_ text: String) {
        let line = "\(ISO8601DateFormatter().string(from: Date())) \(text)\n", file = folder.appendingPathComponent("log.txt")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let h = try? FileHandle(forWritingTo: file) { h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.close() }
        else { try? Data(line.utf8).write(to: file) }
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        NSApp.mainMenu = menu()
        // Peegify hands Spotify the next songs while you do something else, so macOS must not put it to sleep
        awake = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Keeps the queue filled")
        window = PeegWindow()
        window.start()
        NSApp.activate(ignoringOtherApps: true)
    }

    // The red button only puts the window away, as in Apple's Music. The Dock icon brings it back, ⌘Q quits.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool { window.show(); return false }
    func applicationDidBecomeActive(_ note: Notification) { window?.focused() }

    // Peegify feeds Spotify a few songs at a time. On the way out it hands over the next batch, so the music carries on without it.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        window.save()
        let left = window.upcoming
        if left.isEmpty { return .terminateNow }
        window.upcoming = []
        window.window.orderOut(nil)
        handOver(left[...]) { sender.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }
    private func handOver(_ uris: ArraySlice<String>, _ done: @escaping () -> Void) {
        guard let uri = uris.first else { done(); return }
        Cli.run(["queue", "add", uri]) { r in
            if case .failure(let e) = r { App.log("\(e.localizedDescription)"); done(); return }
            self.handOver(uris.dropFirst(), done)
        }
    }

    private func menu() -> NSMenu {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let top = NSMenuItem(), sub = NSMenu(title: title)
            items.forEach(sub.addItem); top.submenu = sub; bar.addItem(top)
        }
        func item(_ title: String, _ what: Selector?, _ key: String, _ flags: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: what, keyEquivalent: key); i.keyEquivalentModifierMask = flags; return i
        }
        add("Peegify", [item("About Peegify", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(),
            item("Hide Peegify", #selector(NSApplication.hide(_:)), "h"), item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:)), ""), .separator(), item("Quit Peegify", #selector(NSApplication.terminate(_:)), "q")])
        // without these, ⌘C and ⌘V do nothing in text fields
        add("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"), item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Select All", #selector(NSText.selectAll(_:)), "a")])
        add("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Zoom", #selector(NSWindow.performZoom(_:)), ""),
            item("Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
        return bar
    }
}
