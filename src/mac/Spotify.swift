// The Spotify app itself: where it is, starting it, and keeping it out of the way while it plays for Peegify.
// Its window is hidden, the same as ⌘H. A Spotify that Peegify starts has no Dock icon either: macOS can start any app that way, and
// makes it a normal app again as soon as you open it yourself. It cannot do that to an app that already runs, so that takes a restart.
import AppKit

enum Spotify {
    static let isTest = App.environment["PEEGIFY_SPOTIFY"] != nil
    static let app: URL = {
        if let fake = App.environment["PEEGIFY_SPOTIFY"] { return URL(fileURLWithPath: fake) }
        return NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) ?? URL(fileURLWithPath: "/Applications/Spotify.app")
    }()
    // a test copy must never touch a real Spotify
    static let id = isTest ? Bundle(path: App.environment["PEEGIFY_SPOTIFY"]!)?.bundleIdentifier ?? "none" : "com.spotify.client"
    static var installed: Bool { FileManager.default.isExecutableFile(atPath: Cli.path.path) }
    static var running: NSRunningApplication? { NSRunningApplication.runningApplications(withBundleIdentifier: id).first { !$0.isTerminated } }

    static var hasIcon: Bool { running?.activationPolicy == .regular }
    // the setting lives in the page, but Spotify starts before the page is there
    static var wanted: Bool { get { UserDefaults.standard.bool(forKey: "showSpotify") } set { UserDefaults.standard.set(newValue, forKey: "showSpotify") } }

    private static var tucked = false, hid = false, fixing = false, watcher: NSObjectProtocol?

    static func start() {
        if running != nil || !FileManager.default.fileExists(atPath: app.path) { return }
        let how = NSWorkspace.OpenConfiguration()
        how.activates = false; how.hides = !wanted; how.addsToRecentItems = false
        // this option has no public name; on a macOS without it Spotify starts with its icon
        let option = Selector(("_setAdditionalLSOpenOptions:"))
        if !wanted, how.responds(to: option) { how.perform(option, with: ["_kLSOpenOptionUIElementLaunchKey": true] as NSDictionary) }
        NSWorkspace.shared.openApplication(at: app, configuration: how) { _, e in
            if let e = e { App.log("Spotify did not start: \(e.localizedDescription)") } else { DispatchQueue.main.async(execute: settle) }
        }
    }

    static func tuck(_ on: Bool) {
        if on == tucked { return }
        tucked = on
        if let w = watcher { NSWorkspace.shared.notificationCenter.removeObserver(w); watcher = nil }
        if !on {
            if running != nil && !hasIcon { show() } else if hid { running?.unhide() }
            hid = false; return
        }
        hide()
        // one that you start yourself
        watcher = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didLaunchApplicationNotification, object: nil, queue: .main) { n in
            guard (n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.bundleIdentifier == id else { return }
            settle()
        }
    }
    // Spotify shows its window a few seconds after it started
    private static func settle() {
        for s in [0.5, 1.5, 3, 5, 8] { DispatchQueue.main.asyncAfter(deadline: .now() + s) { if tucked, running?.isActive == false { hide() } } }
    }
    private static func hide() {
        guard let s = running else { return }
        if hasIcon { if !s.isHidden { hid = s.hide() || hid }; return }
        // macOS cannot hide an app without a Dock icon. If its window shows up all the same, the icon comes back so that the window can go.
        if windows == 0 || fixing { return }
        fixing = true
        App.log("Spotify showed its window, so it got its Dock icon back")
        let how = NSWorkspace.OpenConfiguration(); how.activates = false; how.addsToRecentItems = false
        NSWorkspace.shared.openApplication(at: app, configuration: how) { _, _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { fixing = false; if tucked, hasIcon { hid = running?.hide() == true || hid } }
        }
    }
    static var windows: Int {
        guard let s = running else { return 0 }
        let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
        return all.filter { ($0[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == s.processIdentifier && ($0[kCGWindowLayer as String] as? NSNumber)?.intValue == 0 }.count
    }

    static func show() {
        let how = NSWorkspace.OpenConfiguration(); how.activates = true
        hid = false
        NSWorkspace.shared.openApplication(at: app, configuration: how)
    }

    // Spotify can lose the line its own tool uses while it looks fine otherwise. Only a restart of Spotify helps, and only you decide on that.
    static func restart(_ done: @escaping () -> Void) {
        guard let s = running else { start(); done(); return }
        s.terminate()
        var tries = 0
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { t in
            tries += 1
            if s.isTerminated || tries > 60 { t.invalidate(); if !s.isTerminated { App.log("Spotify did not quit") }; start(); done() }
            else if tries % 8 == 0 { s.terminate() }                  // one that is still starting up can miss the first request
        }
    }

    // The streaming quality you picked in Spotify, from its settings file (only read): 0 automatic, 1 low, 2 normal, 3 high,
    // 4 very high, 5 lossless, 6 and up better lossless. -1 when it is not there.
    static func quality(_ user: String) -> Int {
        let users = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Spotify/Users")
        guard let dirs = try? FileManager.default.contentsOfDirectory(at: users, includingPropertiesForKeys: nil),
              let own = dirs.first(where: { $0.lastPathComponent.lowercased() == user.lowercased() + "-user" }),
              let prefs = try? String(contentsOf: own.appendingPathComponent("prefs"), encoding: .utf8) else { return -1 }
        return quality(in: prefs)
    }
    static func quality(in prefs: String) -> Int {
        for key in ["audio.play_bitrate_non_metered_enumeration=", "audio.play_bitrate_enumeration="] {
            for line in prefs.split(whereSeparator: \.isNewline) where line.hasPrefix(key) {
                if let n = Int(line.dropFirst(key.count).trimmingCharacters(in: .whitespaces)) { return n }
            }
        }
        return prefs.isEmpty ? -1 : 0                 // Spotify only writes it down once you change it
    }
}
