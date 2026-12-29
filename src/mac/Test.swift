// Only in test builds (build-mac.sh --test): lets a script click, type and take pictures the way a person would.
#if TESTING
import AppKit
import WebKit

enum Test {
    static weak var host: PeegWindow?
    static func start(_ h: PeegWindow) {
        host = h
        guard let file = App.environment["PEEGIFY_TEST"], let js = try? String(contentsOfFile: file, encoding: .utf8) else { return }
        units()
        when({ !h.web.isLoading && h.web.url != nil }) {
            h.web.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
                if case .failure(let e) = r { say("FAIL the test script stopped: \((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? e)") }
                say("END"); exit(0)
            }
        }
    }
    private static func when(_ ready: @escaping () -> Bool, _ then: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if ready() { then() } else { when(ready, then) } }
    }
    static func say(_ s: String) { print(s); fflush(stdout) }
    static func check(_ name: String, _ ok: Bool) { say((ok ? "ok   " : "FAIL ") + name) }

    static func units() {
        check("quality from Spotify's settings", Spotify.quality(in: "a=1\naudio.play_bitrate_enumeration=4\n") == 4 && Spotify.quality(in: "a=1") == 0 && Spotify.quality(in: "") == -1)
        check("newer versions", Updates.newer("0.10.0", "0.9.9") && !Updates.newer("0.4.5", "0.4.5") && !Updates.newer("0.4.4", "0.4.5"))
        let h = String(repeating: "a", count: 64)
        check("checksum of the right file", Updates.hash(for: "b.zip", in: "\(h.replacingOccurrences(of: "a", with: "c"))  a.zip\r\n\(h)  b.zip\n") == h && Updates.hash(for: "c.zip", in: "\(h)  b.zip") == nil)
        func rel(_ names: [String], _ site: String = Updates.site) -> Data {
            try! JSONSerialization.data(withJSONObject: ["tag_name": "v9.0.0", "assets": names.map { ["browser_download_url": site + "v9.0.0/" + $0] }])
        }
        check("release with a Mac file", Updates.release(from: rel(["Peegify-9.0.0-setup.exe", "Peegify-9.0.0-mac.zip", "SHA256SUMS-mac.txt"]))?.version == "9.0.0")
        check("release for Windows only is no update", Updates.release(from: rel(["Peegify-9.0.0-setup.exe", "SHA256SUMS.txt"])) == nil)
        check("files from elsewhere are refused", Updates.release(from: rel(["Peegify-9.0.0-mac.zip", "SHA256SUMS-mac.txt"], "https://example.com/")) == nil)
        let m = Media(); var got: [String: Any] = [:]; m.changed = { got = $0 }
        let s = "\u{1f}"
        m.heard(["playing", "61500", "true", "true", "Song", "Band", "Record", "200000"].joined(separator: s) + "\n", at: 5, fresh: true)
        check("AppleScript answer", got["position"] as? Double == 61500 && got["shuffle"] as? Bool == true && got["repeat"] as? String == "context" && got["title"] as? String == "Song" && got["playing"] as? Bool == true)
        m.heard("stopped", at: 6, fresh: true)
        check("a short AppleScript answer changes nothing", got["title"] as? String == "Song")
        Cli.run(["config", "x"]) { r in if case .failure = r { check("other commands are refused", true) } else { check("other commands are refused", false) } }
    }

    static func handle(_ method: String, _ a: [Any], _ reply: @escaping (Result<Any, Error>) -> Void) -> Bool {
        guard let h = host else { return false }
        func n(_ i: Int) -> CGFloat { i < a.count ? CGFloat((a[i] as? NSNumber)?.doubleValue ?? 0) : 0 }
        func after(_ s: Double) { DispatchQueue.main.asyncAfter(deadline: .now() + s) { reply(.success(true)) } }
        switch method {
        case "test.say": say(a.first as? String ?? ""); reply(.success(true))
        case "test.check": check(a.first as? String ?? "", (a.last as? NSNumber)?.boolValue == true); reply(.success(true))
        case "test.click":                                   // through the window, so a title bar in the way would be noticed
            let at = NSPoint(x: n(0), y: h.window.contentView!.bounds.height - n(1)), flags = NSEvent.ModifierFlags(rawValue: UInt(n(2)))
            for t in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                if let e = NSEvent.mouseEvent(with: t, location: at, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: h.window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1) { NSApp.sendEvent(e) }
            }
            after(0.3)
        case "test.key":
            let s = a[0] as! String, flags = NSEvent.ModifierFlags(rawValue: UInt(n(2)))
            for t in [NSEvent.EventType.keyDown, .keyUp] {
                if let e = NSEvent.keyEvent(with: t, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: h.window.windowNumber, context: nil, characters: s, charactersIgnoringModifiers: s, isARepeat: false, keyCode: UInt16(n(1))) { NSApp.sendEvent(e) }
            }
            after(0.3)
        case "test.shot":                                    // the whole window, with its red, yellow and green buttons
            let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
            p.arguments = ["-x", "-o", "-l\(h.window.windowNumber)", a[0] as! String]
            p.terminationHandler = { _ in DispatchQueue.main.async { reply(.success(true)) } }
            do { try p.run() } catch { reply(.failure(error)) }
        case "test.window":
            let f = h.window.frame, b = h.window.standardWindowButton(.closeButton)!
            let r = b.convert(b.bounds, to: nil)
            reply(.success(["w": f.width, "h": f.height, "floating": h.window.level == .floating, "visible": h.window.isVisible, "closeX": r.midX, "closeY": f.height - r.midY, "closeHidden": b.isHidden]))
        case "test.screens":                                 // a window over the whole screen counts as full screen, a normal one does not
            let mine = { Rest.onScreen().filter { $0.owner == getpid() } }, before = mine()
            let f = NSWindow(contentRect: NSScreen.main!.frame, styleMask: .borderless, backing: .buffered, defer: false)
            f.isReleasedWhenClosed = false; f.level = .screenSaver; f.backgroundColor = .black; f.orderFront(nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
                let during = mine(); f.close()
                reply(.success(["before": before.map(\.fills), "during": during.map(\.fills)]))
            }
        case "test.spotify":                                 // what the Dock itself lists, not only what macOS says about the app
            let s = Spotify.running, p = Process(), out = Pipe(); p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript"); p.standardOutput = out; p.standardError = out
            p.arguments = ["-e", "tell application \"System Events\" to get name of every UI element of list 1 of process \"Dock\""]
            p.terminationHandler = { _ in
                let dock = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
                DispatchQueue.main.async { reply(.success(["dock": dock.contains("error") ? "unreadable" : dock.contains("Fake") ? "yes" : "no", "running": s != nil, "hidden": s?.isHidden == true, "active": s?.isActive == true, "icon": Spotify.hasIcon,
                    "windows": Spotify.windows, "stray": (try? String(contentsOf: App.folder.appendingPathComponent("log.txt"), encoding: .utf8))?.contains("Spotify showed its window") == true] as [String: Any])) }
            }
            do { try p.run() } catch { reply(.failure(error)) }
        case "test.spotify.bare":                            // no icon, but its window comes up
            Spotify.running?.forceTerminate()
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                let how = NSWorkspace.OpenConfiguration(); how.activates = false
                how.perform(Selector(("_setAdditionalLSOpenOptions:")), with: ["_kLSOpenOptionUIElementLaunchKey": true] as NSDictionary)
                NSWorkspace.shared.openApplication(at: Spotify.app, configuration: how) { _, _ in DispatchQueue.main.async { after(3) } }
            }
        case "test.spotify.hide": Spotify.running?.hide(); after(0.5)
        case "test.front": NSApp.activate(ignoringOtherApps: true); after(0.5)
        case "test.reopen": h.show(); after(0.5)
        case "test.pasteboard": reply(.success(NSPasteboard.general.string(forType: .string) ?? ""))
        default: return false
        }
        return true
    }
}
#endif
