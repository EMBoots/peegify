// A plain app with a window and a Dock icon, which Peegify has to keep out of the way like Spotify.
import AppKit

final class Standin: NSObject, NSApplicationDelegate {
    let window = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 500, height: 300), styleMask: [.titled, .closable], backing: .buffered, defer: false)
    func applicationDidFinishLaunching(_ note: Notification) {
        window.isReleasedWhenClosed = false
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.window.orderFront(nil) }       // late, like Spotify's
    }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { window.makeKeyAndOrderFront(nil); return true }
}
let standin = Standin()
NSApplication.shared.delegate = standin
NSApplication.shared.run()
