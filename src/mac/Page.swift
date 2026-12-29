// Gives the page its own files. They get an address of their own, peegify://app/, because modules do not load from file:// addresses.
import WebKit

final class Page: NSObject, WKURLSchemeHandler {
    static let origin = "peegify://app/"
    private let root = Bundle.main.resourceURL!.appendingPathComponent("ui").standardizedFileURL
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "png": "image/png", "svg": "image/svg+xml", "jpg": "image/jpeg"]

    func webView(_ web: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!, file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let type = Page.types[file.pathExtension], let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!); task.didFinish(); return
        }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": type + (type.hasPrefix("image") ? "" : "; charset=utf-8"), "Content-Length": String(data.count), "Cache-Control": "no-store"])!)
        task.didReceive(data); task.didFinish()
    }
    func webView(_ web: WKWebView, stop task: WKURLSchemeTask) { }

    // the page talks to Peegify the way it does on Windows; this makes WebKit look like that
    static let bridge = """
        (() => { const all = new Set();
          window.chrome = { webview: { postMessage: m => webkit.messageHandlers.peegify.postMessage(m), addEventListener: (_, f) => all.add(f) } };
          Object.defineProperty(window, '__peegify', { value: data => { all.forEach(f => f({ data })); } }); })()
        """
}
