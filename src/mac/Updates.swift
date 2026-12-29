// Updates, the way the Windows version does them: check, download in the background, "Restart to update".
//
// A new version is a GitHub release of EMBoots/peegify with a file for Mac. It has to match the release's SHA256SUMS-mac.txt
// before it is kept, and again right before it replaces this copy.
import AppKit
import CryptoKit

final class Updates {
    struct Release: Equatable { let version: String, file: URL, sums: URL }
    static let repo = "EMBoots/peegify", site = "https://github.com/EMBoots/peegify/releases/download/"
    var changed: (() -> Void)?
    private(set) var phase = "idle", latest = "", message = "", percent = 0, leaving = false
    private var ready: URL?, hash = "", busy = false, watch: NSKeyValueObservation?
    private let folder = App.folder.appendingPathComponent("updates")

    // A copy that was never moved out of Downloads runs from a hidden read-only place, and cannot be replaced.
    static var installed: Bool {
        let path = Bundle.main.bundlePath
        return path.hasSuffix(".app") && !path.contains("/AppTranslocation/") && FileManager.default.isWritableFile(atPath: (path as NSString).deletingLastPathComponent)
    }

    func state() -> [String: Any] {
        ["phase": phase, "latest": latest, "message": message, "percent": percent, "version": App.version, "installed": Updates.installed]
    }
    private func set(_ p: String, _ m: String = "") { phase = p; message = m; changed?() }

    // shortly after the start, then every 6 hours, or 10 minutes after a check that failed
    func start() {
        try? FileManager.default.removeItem(at: folder)          // what is left of the last update
        if Updates.installed && !Spotify.isTest { again(12) }
    }
    private func again(_ s: Double) {
        DispatchQueue.main.asyncAfter(deadline: .now() + s) { self.check { self.again(self.phase == "error" ? 600 : 6 * 3600) } }
    }

    func check(_ done: @escaping () -> Void) {
        if busy || phase == "ready" { done(); return }
        busy = true; set("checking")
        find { r in
            self.busy = false
            switch r {
            case .failure(let e): self.set("error", "Could not check for updates: " + e.localizedDescription)
            case .success(let r):
                if let r = r, Updates.newer(r.version, App.version) { self.latest = r.version; self.set("available") }
                else { self.latest = App.version; self.set("uptodate") }
            }
            done()
        }
    }

    private func find(_ done: @escaping (Result<Release?, Error>) -> Void) {
        get(URL(string: "https://api.github.com/repos/\(Updates.repo)/releases/latest")!) { r in done(r.map { Updates.release(from: $0) }) }
    }
    private func get(_ url: URL, _ done: @escaping (Result<Data, Error>) -> Void) {
        var q = URLRequest(url: url); q.setValue("Peegify/" + App.version, forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: q) { d, r, e in
            let code = (r as? HTTPURLResponse)?.statusCode ?? 0
            DispatchQueue.main.async {
                if let e = e { done(.failure(e)) } else if code != 200 && code != 404 { done(.failure(Trouble("GitHub answered \(code)"))) } else { done(.success(code == 200 ? d ?? Data() : Data())) }
            }
        }.resume()
    }

    // nil: no release, or none with a Mac file (yet)
    static func release(from data: Data) -> Release? {
        guard let d = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let tag = d["tag_name"] as? String, tag.hasPrefix("v"),
              tag.dropFirst().range(of: #"^\d+\.\d+\.\d+$"#, options: .regularExpression) != nil else { return nil }
        let v = String(tag.dropFirst()), urls = (d["assets"] as? [[String: Any]] ?? []).compactMap { $0["browser_download_url"] as? String }.filter { $0.hasPrefix(site) }
        guard let file = urls.first(where: { $0.hasSuffix("/Peegify-\(v)-mac.zip") }), let sums = urls.first(where: { $0.hasSuffix("/SHA256SUMS-mac.txt") }),
              let f = URL(string: file), let s = URL(string: sums) else { return nil }
        return Release(version: v, file: f, sums: s)
    }
    static func newer(_ a: String, _ b: String) -> Bool { a.compare(b, options: .numeric) == .orderedDescending }
    static func hash(for name: String, in sums: String) -> String? {
        for l in sums.split(whereSeparator: \.isNewline) {
            let p = l.split(separator: " ", omittingEmptySubsequences: true)
            if p.count == 2, p[1] == name, p[0].count == 64 { return p[0].lowercased() }
        }
        return nil
    }
    static func hash(of file: URL) -> String? {
        guard let d = try? Data(contentsOf: file, options: .mappedIfSafe) else { return nil }
        return SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined()
    }

    func download() {
        if busy || phase == "ready" { return }
        busy = true; percent = 0; set("downloading")
        func fail(_ e: Error) { busy = false; watch = nil; App.log("\(e.localizedDescription)"); set("error", "The update did not download: " + e.localizedDescription) }
        find { r in
            switch r {
            case .failure(let e): fail(e)
            case .success(let r):
                guard let r = r, Updates.newer(r.version, App.version) else { self.busy = false; self.set("uptodate"); return }
                self.get(r.sums) { s in
                    let name = r.file.lastPathComponent
                    guard case .success(let d) = s, let want = Updates.hash(for: name, in: String(decoding: d, as: UTF8.self)) else { fail(Trouble("the release has no checksum for Mac")); return }
                    let job = URLSession.shared.downloadTask(with: r.file) { tmp, _, e in
                        var problem = e; let kept = self.folder.appendingPathComponent(name)
                        if let t = tmp {                                     // only there until this returns
                            do {
                                if Updates.hash(of: t) != want { throw Trouble("the download is damaged (its checksum does not match)") }
                                try FileManager.default.createDirectory(at: self.folder, withIntermediateDirectories: true)
                                try? FileManager.default.removeItem(at: kept); try FileManager.default.moveItem(at: t, to: kept)
                            } catch { problem = error }
                        }

                        DispatchQueue.main.async {
                            if let p = problem { fail(p); return }
                            self.busy = false; self.watch = nil; self.latest = r.version; self.ready = kept; self.hash = want; self.set("ready")
                        }
                    }
                    self.watch = job.progress.observe(\.fractionCompleted) { p, _ in
                        let n = Int(p.fractionCompleted * 100)
                        DispatchQueue.main.async { if n != self.percent && self.phase == "downloading" { self.percent = n; self.changed?() } }
                    }
                    job.resume()
                }
            }
        }
    }

    // Unpacks the new version next to this one, checks it, and leaves a small script that swaps the two once Peegify has quit.
    func install() -> Bool {
        guard phase == "ready", let zip = ready else { return false }
        do {
            if Updates.hash(of: zip) != hash { throw Trouble("the downloaded update changed on disk") }
            let new = try Updates.unpack(zip, into: folder.appendingPathComponent("new"))
            try Updates.swap(Bundle.main.bundleURL, with: new, after: getpid())
            leaving = true
            return true
        } catch {
            App.log("\(error.localizedDescription)"); ready = nil
            set("error", "The update could not be installed: " + error.localizedDescription)
            return false
        }
    }
    static func unpack(_ zip: URL, into dir: URL) throws -> URL {
        try? FileManager.default.removeItem(at: dir)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try tool("/usr/bin/ditto", ["-x", "-k", zip.path, dir.path])
        let new = dir.appendingPathComponent("Peegify.app")
        try tool("/usr/bin/codesign", ["--verify", "--deep", "--strict", new.path])
        guard Bundle(url: new)?.bundleIdentifier == Bundle.main.bundleIdentifier else { throw Trouble("this is not Peegify") }
        return new
    }
    private static func tool(_ path: String, _ args: [String]) throws {
        let p = Process(); p.executableURL = URL(fileURLWithPath: path); p.arguments = args
        p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        try p.run(); p.waitUntilExit()
        if p.terminationStatus != 0 { throw Trouble("\((path as NSString).lastPathComponent) ended with \(p.terminationStatus)") }
    }
    // if the new copy cannot be put in place, the old one goes back and is opened again
    static let script = """
        while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
        old="$2.old"; rm -rf "$old"
        if mv "$2" "$old"; then if ditto "$3" "$2"; then rm -rf "$old"; else rm -rf "$2"; mv "$old" "$2"; fi; fi
        [ -n "$4" ] || open "$2"
        """
    static func swap(_ app: URL, with new: URL, after pid: pid_t, quiet: Bool = false) throws {
        let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", script, "sh", String(pid), app.path, new.path, quiet ? "quiet" : ""]
        p.standardInput = FileHandle.nullDevice; p.standardOutput = FileHandle.nullDevice; p.standardError = FileHandle.nullDevice
        try p.run()
    }
}
