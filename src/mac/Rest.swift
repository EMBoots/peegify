// Tells the page when nobody can see Peegify, and when a game or a video fills one of the screens, so that it stops moving.
import AppKit

final class Rest {
    private(set) var away = false, game = false
    var changed: (() -> Void)?
    private weak var window: NSWindow?
    private var timer: Timer?, full: CGWindowID = 0      // stays while that window is there, also when you click on Peegify next to the game

    init(_ window: NSWindow) { self.window = window }

    func start() {
        NotificationCenter.default.addObserver(forName: NSWindow.didChangeOcclusionStateNotification, object: window, queue: .main) { [weak self] _ in self?.look() }
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.look() }
        look()
    }

    func look() {
        guard let w = window else { return }
        let gone = !w.isVisible || w.isMiniaturized || !w.occlusionState.contains(.visible)
        let all = Rest.onScreen(), front = NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
        if front != getpid(), let f = all.first(where: { $0.owner == front && $0.fills }) { full = f.id }
        else if full != 0, !all.contains(where: { $0.id == full && $0.fills }) { full = 0 }
        if gone == away && (full != 0) == game { return }
        away = gone; game = full != 0
        changed?()
    }

    struct Seen { let id: CGWindowID, owner: pid_t, fills: Bool }
    // sizes and owners only, for which macOS asks no permission
    static func onScreen() -> [Seen] {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        var ids = [CGDirectDisplayID](repeating: 0, count: 16), n: UInt32 = 0
        CGGetActiveDisplayList(16, &ids, &n)
        let screens = ids.prefix(Int(n)).map(CGDisplayBounds)
        return list.compactMap { w in
            guard let id = w[kCGWindowNumber as String] as? CGWindowID, let owner = w[kCGWindowOwnerPID as String] as? pid_t,
                  let b = w[kCGWindowBounds as String], let r = CGRect(dictionaryRepresentation: b as! CFDictionary) else { return nil }
            return Seen(id: id, owner: owner, fills: screens.contains { r.contains($0) } && (w[kCGWindowAlpha as String] as? Double ?? 1) > 0)
        }
    }
}
