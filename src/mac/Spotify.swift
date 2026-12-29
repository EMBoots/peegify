// The Spotify app itself: where it is, starting it, and keeping its window out of the way while it plays for Peegify.
// The window is only hidden, the same as ⌘H. Its Dock icon stays: only a change inside Spotify could take that away.
import AppKit

enum Spotify {
    static let id = "com.spotify.client"
    static let isTest = App.environment["PEEGIFY_SPOTIFY"] != nil
    static let app: URL = {
        if let fake = App.environment["PEEGIFY_SPOTIFY"] { return URL(fileURLWithPath: fake) }
        return NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) ?? URL(fileURLWithPath: "/Applications/Spotify.app")
    }()
    static var installed: Bool { FileManager.default.isExecutableFile(atPath: Cli.path.path) }
    static var running: NSRunningApplication? { NSRunningApplication.runningApplications(withBundleIdentifier: id).first { !$0.isTerminated } }

    private static var tucked = false, hid = false, watcher: NSObjectProtocol?

    static func start() {
        if isTest || running != nil || !FileManager.default.fileExists(atPath: app.path) { return }
        let how = NSWorkspace.OpenConfiguration()
        how.activates = false; how.hides = true; how.addsToRecentItems = false
        NSWorkspace.shared.openApplication(at: app, configuration: how) { _, e in if let e = e { App.log("Spotify did not start: \(e.localizedDescription)") } }
    }

    static func tuck(_ on: Bool) {
        if isTest || on == tucked { return }
        tucked = on
        if let w = watcher { NSWorkspace.shared.notificationCenter.removeObserver(w); watcher = nil }
        if !on { if hid { running?.unhide(); hid = false }; return }
        hide()
        // a Spotify that starts later shows its window a few seconds after it started
        watcher = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didLaunchApplicationNotification, object: nil, queue: .main) { n in
            guard (n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.bundleIdentifier == id else { return }
            for s in [0.5, 1.5, 3, 5] { DispatchQueue.main.asyncAfter(deadline: .now() + s) { if tucked, running?.isActive == false { hide() } } }
        }
    }
    private static func hide() { if let s = running, !s.isHidden { hid = s.hide() || hid } }

    static func show() {
        let how = NSWorkspace.OpenConfiguration(); how.activates = true
        hid = false
        if !isTest { NSWorkspace.shared.openApplication(at: app, configuration: how) }
    }

    // Spotify can lose the line its own tool uses while it looks fine otherwise. Only a restart of Spotify helps, and only you decide on that.
    static func restart(_ done: @escaping () -> Void) {
        guard !isTest, let s = running else { start(); done(); return }
        s.terminate()
        var tries = 0
        Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { t in
            tries += 1
            if s.isTerminated || tries > 40 { t.invalidate(); start(); done() }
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
