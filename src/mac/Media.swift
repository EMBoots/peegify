// What is playing and where in the song. Spotify announces every start, stop and change of song to the whole Mac, which needs no permission.
// Shuffle, repeat and jumps inside a song are not in there, so Peegify also asks Spotify through AppleScript. macOS asks you about that
// once. If you say no, those few things are only right after you change them in Peegify.
import AppKit

final class Media {
    var changed: (([String: Any]) -> Void)?
    private var now: [String: Any] = ["has": false, "shuffle": false, "repeat": "off"]
    private var timer: Timer?, asking = false, refused = false
    private var place = 0                              // counts jumps, so an older answer cannot undo a newer one
    var resting = false                                // nobody can see the window: no need to ask

    func start() {
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(told(_:)), name: Notification.Name("com.spotify.client.PlaybackStateChanged"),
                                                            object: nil, suspensionBehavior: .deliverImmediately)
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didTerminateApplicationNotification, object: nil, queue: .main) { [weak self] n in
            if (n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.bundleIdentifier == Spotify.id { self?.set(["has": false, "playing": false]) }
        }
        Cli.done = { [weak self] args in self?.did(args) }
        timer = Timer.scheduledTimer(withTimeInterval: 8, repeats: true) { [weak self] _ in
            guard let self = self, !self.resting, self.now["playing"] as? Bool == true else { return }
            self.ask()
        }
        ask()
    }

    func state() -> [String: Any] { now }
    private func set(_ news: [String: Any]) { now.merge(news) { $1 }; changed?(now) }
    private static var ms: Double { Date().timeIntervalSince1970 * 1000 }

    @objc private func told(_ n: Notification) {
        guard let i = n.userInfo else { return }
        let state = i["Player State"] as? String ?? "", title = i["Name"] as? String ?? ""
        place += 1
        if state == "Stopped" || title.isEmpty { set(["has": false, "playing": false]); return }
        set(["has": true, "title": title, "artist": i["Artist"] as? String ?? "", "album": i["Album"] as? String ?? "", "playing": state == "Playing",
             "position": ((i["Playback Position"] as? NSNumber)?.doubleValue ?? 0) * 1000, "duration": (i["Duration"] as? NSNumber)?.doubleValue ?? 0, "updated": Media.ms])
        ask()
    }

    // what Peegify did itself is known at once
    private func did(_ args: [String]) {
        guard args.count > 1 else { return }
        switch args[0] {
        case "seek": if let to = Double(args[1]), args.count == 2, now["has"] as? Bool == true { place += 1; set(["position": to, "updated": Media.ms]) }
        case "repeat": set(["repeat": args[1]])
        case "shuffle": set(["shuffle": args[1] == "on"])
        default: break
        }
    }

    private static let script = """
        tell application id "com.spotify.client"
            set s to character id 31
            if player state is stopped then return "stopped"
            set t to current track
            return (player state as text) & s & ((player position * 1000) as integer) & s & shuffling & s & repeating & s & (name of t) & s & (artist of t) & s & (album of t) & s & (duration of t)
        end tell
        """
    // asking while Spotify is closed would start it
    func ask() {
        if asking || refused || Spotify.isTest || Spotify.running == nil { return }
        asking = true
        let mine = place, began = Media.ms
        let p = Process(), out = Pipe(), err = Pipe()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript"); p.arguments = ["-e", Media.script]
        p.standardOutput = out; p.standardError = err; p.standardInput = FileHandle.nullDevice
        p.terminationHandler = { p in
            let text = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self), wrong = String(decoding: err.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            DispatchQueue.main.async {
                self.asking = false
                if wrong.contains("-1743") { self.refused = true; App.log("AppleScript is not allowed"); return }
                if p.terminationStatus == 0 { self.heard(text, at: (began + Media.ms) / 2, fresh: mine == self.place) }
            }
        }
        do { try p.run() } catch { asking = false; App.log("osascript: \(error.localizedDescription)") }
    }
    func heard(_ text: String, at: Double, fresh: Bool) {
        let v = text.trimmingCharacters(in: .newlines).components(separatedBy: "\u{1f}")
        guard v.count == 8, fresh else { return }
        var mode = now["repeat"] as? String ?? "off"
        if v[3] != "true" { mode = "off" } else if mode == "off" { mode = "context" }      // it does not say which of the two
        set(["has": !v[4].isEmpty, "playing": v[0] == "playing", "position": Double(v[1]) ?? 0, "shuffle": v[2] == "true", "repeat": mode,
             "title": v[4], "artist": v[5], "album": v[6], "duration": Double(v[7]) ?? 0, "updated": at])
    }

    func act(_ what: String, _ value: Double, _ answer: @escaping (Bool) -> Void) {
        guard now["has"] as? Bool == true else { answer(false); return }
        let args: [String]
        switch what {
        case "toggle": args = [now["playing"] as? Bool == true ? "pause" : "play"]
        case "play", "pause", "next", "previous": args = [what]
        case "seek": args = ["seek", String(Int(value))]
        case "shuffle": args = ["shuffle", value > 0 ? "on" : "off"]
        case "repeat": args = ["repeat", value == 2 ? "track" : value == 1 ? "context" : "off"]
        default: answer(false); return
        }
        Cli.run(args) { r in if case .success(let c) = r { answer(c.code == 0) } else { answer(false) } }
    }
}
