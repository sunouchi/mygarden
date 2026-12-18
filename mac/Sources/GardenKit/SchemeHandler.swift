// 画面のファイル（garden://app/…）と、保管庫の中の画像（garden://vault/…）を、画面に渡す。

import Foundation
import WebKit

let mimeTypes: [String: String] = [
    "html": "text/html; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "mjs": "text/javascript; charset=utf-8",
    "css": "text/css; charset=utf-8",
    "json": "application/json; charset=utf-8",
    "svg": "image/svg+xml",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "gif": "image/gif",
    "webp": "image/webp",
    "avif": "image/avif",
    "heic": "image/heic",
    "heif": "image/heif",
    "tif": "image/tiff",
    "tiff": "image/tiff",
    "bmp": "image/bmp",
    "md": "text/markdown; charset=utf-8",
    "txt": "text/plain; charset=utf-8",
]

final class GardenSchemeHandler: NSObject, WKURLSchemeHandler {
    private weak var core: GardenCore?
    private var live = Set<ObjectIdentifier>()

    init(core: GardenCore) {
        self.core = core
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        live.insert(id)
        let url = task.request.url
        let webDir = core?.webDir
        let store = core?.store
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let found = url.flatMap { Self.load($0, webDir: webDir, store: store) }
            DispatchQueue.main.async {
                guard let self, self.live.remove(id) != nil, let url else { return }
                var headers = ["Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"]
                guard let found else {
                    if let r = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: headers) { task.didReceive(r) }
                    task.didReceive(Data())
                    task.didFinish()
                    return
                }
                headers["Content-Type"] = found.type
                headers["Content-Length"] = String(found.data.count)
                // 保管庫の画像は、その場で開いても、中のプログラムが動かないようにして渡す
                if found.fromVault { headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
                if let r = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) { task.didReceive(r) }
                task.didReceive(found.data)
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(task))
    }

    private static func load(_ url: URL, webDir: URL?, store: VaultStore?) -> (data: Data, type: String, fromVault: Bool)? {
        var path = url.path
        while path.hasPrefix("/") { path.removeFirst() }
        if path.isEmpty { path = "index.html" }
        let ext = (path as NSString).pathExtension.lowercased()
        let type = mimeTypes[ext] ?? "application/octet-stream"
        switch url.host {
        case "app":
            guard let webDir else { return nil }
            let parts = path.split(separator: "/", omittingEmptySubsequences: false)
            if parts.contains(where: { $0.isEmpty || $0 == ".." || $0.hasPrefix(".") }) { return nil }
            guard path == "index.html" || path == "claude.html" || path.hasPrefix("src/") || path.hasPrefix("styles/") || path.hasPrefix("vendor/") else { return nil }
            guard let data = FileManager.default.contents(atPath: webDir.appendingPathComponent(path).path) else { return nil }
            return (data, type, false)
        case "vault":
            guard let store, let file = try? store.resolve(path), let data = FileManager.default.contents(atPath: file.path) else { return nil }
            return (data, type, true)
        default:
            return nil
        }
    }
}
