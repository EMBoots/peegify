// Talks to spotify_cli, the control tool Spotify ships inside its own app.
// Nothing here touches Spotify's files, which is why Spotify updates have nothing of ours to break.
import AppKit

struct Trouble: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

struct CliResult { let code: Int32, out: String, err: String }

enum Cli {
    // the page can only run these; anything else is refused
    private static let allowed: Set<String> = [
        "play", "pause", "resume", "next", "previous", "seek", "shuffle", "repeat", "volume", "now-playing",
        "devices", "queue", "search", "lookup", "library", "playlist", "folder", "history", "me", "status", "version", "open", "navigate"]
    // three at once, as on Windows, where more made some answers never arrive
    private static let line: OperationQueue = { let q = OperationQueue(); q.maxConcurrentOperationCount = 3; q.qualityOfService = .userInitiated; return q }()
    static var path: URL { Spotify.app.appendingPathComponent("Contents/MacOS/spotify_cli") }
    static var done: (([String]) -> Void)?               // told about every command that worked

    // answers on the main thread
    static func run(_ args: [String], _ answer: @escaping (Result<CliResult, Error>) -> Void) {
        func say(_ r: Result<CliResult, Error>) { DispatchQueue.main.async { if case .success(let c) = r, c.code == 0 { done?(args) }; answer(r) } }
        guard let first = args.first, allowed.contains(first) else { say(.failure(Trouble("Command not allowed"))); return }
        guard FileManager.default.isExecutableFile(atPath: path.path) else { say(.failure(Trouble("Spotify's control tool was not found. Update the Spotify app."))); return }
        line.addOperation {
            // asking again is only safe for commands that change nothing
            let waits: [Double] = isRead(args) ? (isShort(args) ? [2.5, 2.5, 25] : [9, 25]) : [25]
            for wait in waits { if let r = now(args, wait) { say(r); return } }
            say(.failure(Trouble("Spotify took too long to answer")))
        }
    }

    static func isShort(_ args: [String]) -> Bool {
        guard args[0] == "playlist", let at = args.firstIndex(of: "--limit"), at + 1 < args.count, let n = Int(args[at + 1]) else { return false }
        return n <= 100
    }
    static func isRead(_ args: [String]) -> Bool {
        let sub = args.count > 1 ? args[1] : ""
        switch args[0] {
        case "search", "lookup", "now-playing", "history", "me", "status", "version": return true
        case "devices", "queue", "folder": return sub == "list"
        case "library": return sub == "list" || sub == "contains"
        case "playlist": return sub == "get"
        default: return false
        }
    }

    // nil: it took too long and was stopped
    private static func now(_ args: [String], _ timeout: Double) -> Result<CliResult, Error>? {
        let p = Process(), out = Pipe(), err = Pipe(), ended = DispatchSemaphore(value: 0), read = DispatchGroup()
        p.executableURL = path; p.arguments = args
        p.standardInput = FileHandle.nullDevice; p.standardOutput = out; p.standardError = err
        p.terminationHandler = { _ in ended.signal() }
        do { try p.run() } catch { return .failure(error) }
        var o = Data(), e = Data()
        DispatchQueue.global().async(group: read) { o = out.fileHandleForReading.readDataToEndOfFile() }
        DispatchQueue.global().async(group: read) { e = err.fileHandleForReading.readDataToEndOfFile() }
        if ended.wait(timeout: .now() + timeout) == .timedOut { kill(p.processIdentifier, SIGKILL); return nil }
        if read.wait(timeout: .now() + 5) == .timedOut { return nil }
        return .success(CliResult(code: p.terminationStatus, out: String(decoding: o, as: UTF8.self),
                                  err: String(decoding: e, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)))
    }
}
