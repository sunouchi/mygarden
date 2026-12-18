// アプリの芯。画面（Web の中身）からの呼び出しを受けて、保管庫・設定・Claude・公開の働きにつなぐ。

import AppKit
import WebKit

public enum Pane: String {
    case main, claude
}

func orNull(_ value: Any?) -> Any {
    value ?? NSNull()
}

/// 窓の側にしてもらうこと
public protocol GardenHost: AnyObject {
    func showPane(tab: String, toggle: Bool)
    func openInBrowser(_ url: URL)
    func pickVault(completion: @escaping (URL?) -> Void)
    func dragWindow()
    func zoomWindow()
    /// 文字を打つ先を移す。main: ノートの画面、pane: 右ペイン（いまのタブ）、claude・browser: そのタブ、address: ブラウザのアドレス欄
    func focusArea(_ target: String)
    /// 右ペインのブラウザを動かす。address・reload・back・forward・external
    func browserAction(_ action: String)
    /// 押せる所の札を、右ペインの側（claude・browser）に出す
    func showHints(in target: String)
}

public final class GardenCore: NSObject, WKScriptMessageHandlerWithReply, WKScriptMessageHandler {
    public let webDir: URL
    public let sampleDir: URL?
    public let supportDir: URL
    public let prefs: Prefs
    public private(set) var store: VaultStore?
    public weak var host: GardenHost?
    public weak var mainWebView: WKWebView?
    public weak var claudeWebView: WKWebView?
    /// 真にすると、画面の保存領域をディスクに残さない（確かめるための道具が使う）
    public var ephemeral = false
    /// 画面の中で起きた失敗を受け取る（確かめるための道具が使う）
    public var logHandler: ((String) -> Void)?
    /// 画面が、メニューに並べる操作とキーを知らせてきたとき
    public var onMenuSpec: (([[String: Any]]) -> Void)?
    /// 最後に知らせてきたメニューの中身
    public private(set) var menuSpec: [[String: Any]] = []
    /// Claude のページへ渡す、引用の文（ページが取りに来るまで持っておく）
    private var pendingQuote = ""

    private var watcher: VaultWatcher?
    private var context: [String: Any] = ["title": NSNull(), "path": NSNull()]
    private let io = DispatchQueue(label: "mygarden.io")
    private let claude = ClaudeRunner()
    private let publisher: Publisher
    private lazy var scheme = GardenSchemeHandler(core: self)

    /// Claude のペインから呼べる働き
    private static let claudeMethods: Set<String> = ["claude.send", "claude.stop", "claude.takeQuote", "pane.getContext", "app.openNote", "app.openURL", "app.openExternal", "app.focusMain"]

    public init(webDir: URL, sampleDir: URL?, supportDir: URL, prefs: Prefs = Prefs()) {
        self.webDir = webDir
        self.sampleDir = sampleDir
        self.supportDir = supportDir
        self.prefs = prefs
        self.publisher = Publisher(base: supportDir.appendingPathComponent("published"))
        super.init()
    }

    /// アプリの中に入っている画面と見本の置き場を探す
    public static func bundled(prefs: Prefs = Prefs()) -> GardenCore {
        let env = ProcessInfo.processInfo.environment
        let res = Bundle.main.resourceURL ?? URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
        let web = env["MYGARDEN_WEB_DIR"].map { URL(fileURLWithPath: $0) } ?? res.appendingPathComponent("web")
        let sample = env["MYGARDEN_SAMPLE_DIR"].map { URL(fileURLWithPath: $0) } ?? res.appendingPathComponent("sample-vault")
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("MyGarden")
        return GardenCore(webDir: web, sampleDir: FileManager.default.fileExists(atPath: sample.path) ? sample : nil, supportDir: support, prefs: prefs)
    }

    /// 入れたアプリが、自分の中の画面と見本の保管庫を見つけられるかを確かめる
    public func selfCheck() -> (ok: Bool, lines: [String]) {
        let fm = FileManager.default
        var lines: [String] = []
        var ok = true
        for name in ["index.html", "claude.html", "src/app.js", "src/claude.js", "styles/app.css", "vendor/core.js", "vendor/editor.js"] {
            let found = fm.fileExists(atPath: webDir.appendingPathComponent(name).path)
            if !found { ok = false }
            lines.append("\(found ? "ある" : "無い")  画面の \(name)")
        }
        let notes = sampleDir.map { VaultStore(root: $0).list().filter { ($0["path"] as? String)?.hasSuffix(".md") == true }.count } ?? 0
        if notes == 0 { ok = false }
        lines.append("\(notes > 0 ? "ある" : "無い")  見本の保管庫（ノート \(notes)）")
        let claude = ClaudeRunner.findExecutable(custom: nil)
        lines.append("\(claude != nil ? "ある" : "無い")  Claude Code（右ペインの Claude に使う。無くても、ほかは動く）")
        return (ok, lines)
    }

    // MARK: - 画面

    public func makeWebView(_ pane: Pane) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(scheme, forURLScheme: "garden")
        // Tab で、入力欄だけでなく、ボタンやリンクもたどれるようにする
        config.preferences.tabFocusesLinks = true
        if ephemeral { config.websiteDataStore = .nonPersistent() }
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "garden")
        if logHandler != nil {
            let js = """
            (() => {
              const post = (t) => { try { webkit.messageHandlers.gardenLog.postMessage(String(t)) } catch {} }
              addEventListener('error', (e) => post('error: ' + e.message + ' @' + (e.filename || '') + ':' + (e.lineno || '')))
              addEventListener('unhandledrejection', (e) => post('rejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)))
              addEventListener('securitypolicyviolation', (e) => post('csp: ' + e.violatedDirective + ' ' + e.blockedURI))
              const ce = console.error
              console.error = (...a) => { post('console.error: ' + a.map((x) => (x && x.stack) || x).join(' ')); ce.apply(console, a) }
            })()
            """
            config.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            config.userContentController.add(self, name: "gardenLog")
        }
        let view = WKWebView(frame: .zero, configuration: config)
        if #available(macOS 13.3, *) { view.isInspectable = ProcessInfo.processInfo.environment["MYGARDEN_DEBUG"] == "1" }
        switch pane {
        case .main: mainWebView = view
        case .claude: claudeWebView = view
        }
        return view
    }

    public func load(_ pane: Pane) {
        let view = pane == .main ? mainWebView : claudeWebView
        let page = pane == .main ? "index.html" : "claude.html"
        if let url = URL(string: "garden://app/\(page)") { view?.load(URLRequest(url: url)) }
    }

    /// 画面に知らせる
    public func emit(_ pane: Pane, _ name: String, _ data: [String: Any] = [:]) {
        let view = pane == .main ? mainWebView : claudeWebView
        view?.callAsyncJavaScript("if (globalThis.__gardenEvent) globalThis.__gardenEvent(name, data)", arguments: ["name": name, "data": data], in: nil, in: .page, completionHandler: nil)
    }

    public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "gardenLog", let text = message.body as? String { logHandler?(text) }
    }

    // MARK: - 保管庫

    public func openVault(_ url: URL?) {
        watcher?.stop()
        watcher = nil
        claude.stop()
        guard let url else {
            store = nil
            prefs.vaultPath = nil
            return
        }
        let s = VaultStore(root: url)
        store = s
        prefs.vaultPath = s.root.path
        let w = VaultWatcher(root: s.root) { [weak self] paths in self?.vaultChanged(paths) }
        w.start()
        watcher = w
    }

    /// 前に開いていた保管庫を、開き直す
    public func reopenLastVault() {
        guard let path = prefs.vaultPath else { return }
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: path, isDirectory: &isDir), isDir.boolValue { openVault(URL(fileURLWithPath: path)) }
    }

    private func vaultChanged(_ paths: [String]?) {
        guard let store else { return }
        guard let paths else {
            DispatchQueue.main.async { self.emit(.main, "vault.changed", ["full": true]) }
            return
        }
        io.async {
            var changes: [[String: Any]] = []
            for rel in paths {
                guard let url = try? store.resolve(rel) else { continue }
                if let st = VaultStore.info(url) {
                    if st.isDirectory { continue }
                    changes.append(["path": rel, "exists": true, "mtime": st.mtime])
                } else {
                    changes.append(["path": rel, "exists": false, "mtime": NSNull()])
                }
            }
            guard !changes.isEmpty else { return }
            DispatchQueue.main.async {
                guard self.store === store else { return }
                self.emit(.main, "vault.changed", ["changes": changes])
            }
        }
    }

    /// 書きかけを保存させてから、続きを行う（アプリを閉じる前に使う）
    public func flush(_ done: @escaping () -> Void) {
        guard let view = mainWebView else { return done() }
        var finished = false
        let finish = {
            if finished { return }
            finished = true
            done()
        }
        view.callAsyncJavaScript("if (globalThis.__app) await globalThis.__app.save()", arguments: [:], in: nil, in: .page) { _ in finish() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: finish)
    }

    public func shutdown() {
        claude.stop()
        watcher?.stop()
    }

    // MARK: - 橋

    public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let fail: (String, String) -> Void = { code, text in replyHandler(["error": ["code": code, "message": text]], nil) }
        // アプリ自身の画面からの呼び出しだけを受ける
        guard message.frameInfo.isMainFrame, let from = message.frameInfo.request.url, from.scheme == "garden", from.host == "app" else { return fail("forbidden", "この画面からは呼べない") }
        guard let body = message.body as? [String: Any], let method = body["method"] as? String else { return fail("bad_params", "呼び出しの形が正しくない") }
        let params = body["params"] as? [String: Any] ?? [:]
        let pane: Pane = message.webView === claudeWebView ? .claude : .main
        if pane == .claude, !Self.claudeMethods.contains(method) { return fail("forbidden", "このペインからは呼べない: \(method)") }
        handle(method, params, replyHandler)
    }

    private func answer(_ reply: @escaping (Any?, String?) -> Void, _ work: () throws -> Any) {
        do {
            reply(["result": try work()], nil)
        } catch let e as BridgeError {
            reply(["error": ["code": e.code, "message": e.message]], nil)
        } catch {
            reply(["error": ["code": "error", "message": error.localizedDescription]], nil)
        }
    }

    private func onIO(_ reply: @escaping (Any?, String?) -> Void, _ work: @escaping () throws -> Any) {
        io.async {
            var out: [String: Any]
            do {
                out = ["result": try work()]
            } catch let e as BridgeError {
                out = ["error": ["code": e.code, "message": e.message]]
            } catch {
                out = ["error": ["code": "error", "message": error.localizedDescription]]
            }
            DispatchQueue.main.async { reply(out, nil) }
        }
    }

    private func need() throws -> VaultStore {
        guard let store else { throw BridgeError("no_vault", "保管庫を、まだ選んでいない") }
        return store
    }

    private func text(_ p: [String: Any], _ key: String) throws -> String {
        guard let v = p[key] as? String else { throw BridgeError("bad_params", "\(key) が無い") }
        return v
    }

    private func webURL(_ p: [String: Any], schemes: Set<String>) throws -> URL {
        guard let url = URL(string: try text(p, "url")), let s = url.scheme?.lowercased(), schemes.contains(s) else { throw BridgeError("bad_params", "開けない行き先") }
        return url
    }

    private func handle(_ method: String, _ p: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        switch method {
        case "vault.info":
            answer(reply) { () -> Any in
                guard let store else { return ["path": NSNull()] }
                return ["path": store.root.path, "name": store.name]
            }
        case "vault.list":
            onIO(reply) { ["files": try self.need().list()] }
        case "vault.read":
            onIO(reply) { try self.need().read(try self.text(p, "path")) }
        case "vault.readMany":
            onIO(reply) {
                let store = try self.need()
                let paths = p["paths"] as? [String] ?? []
                return ["files": paths.compactMap { try? store.read($0) }]
            }
        case "vault.write":
            onIO(reply) { ["mtime": try self.need().write(try self.text(p, "path"), text: try self.text(p, "text"), baseMtime: p["baseMtime"] as? Double)] }
        case "vault.create":
            onIO(reply) { ["mtime": try self.need().create(try self.text(p, "path"), text: try self.text(p, "text"))] }
        case "vault.rename":
            onIO(reply) { ["mtime": try self.need().rename(from: try self.text(p, "from"), to: try self.text(p, "to"))] }
        case "vault.trash":
            onIO(reply) {
                try self.need().trash(try self.text(p, "path"))
                return [String: Any]()
            }
        case "vault.writeBinary":
            onIO(reply) {
                guard let data = Data(base64Encoded: try self.text(p, "base64")) else { throw BridgeError("bad_params", "中身を読めない") }
                return ["mtime": try self.need().writeBinary(try self.text(p, "path"), data: data)]
            }
        case "vault.readBinary":
            onIO(reply) { ["base64": try self.need().readBinary(try self.text(p, "path")).base64EncodedString()] }
        case "garden.readFile":
            onIO(reply) { ["text": orNull(try self.need().readGardenFile(try self.text(p, "name")))] }
        case "garden.writeFile":
            onIO(reply) {
                try self.need().writeGardenFile(try self.text(p, "name"), text: try self.text(p, "text"))
                return [String: Any]()
            }
        case "prefs.get":
            answer(reply) { () -> Any in
                guard let store else { return [String: Any]() }
                return prefs.get(for: store.root.path)
            }
        case "prefs.set":
            answer(reply) {
                prefs.set(p["value"] as? [String: Any] ?? [:], for: try need().root.path)
                return [String: Any]()
            }
        case "pane.context":
            context = ["title": orNull(p["title"] as? String), "path": orNull(p["path"] as? String)]
            emit(.claude, "context", context)
            answer(reply) { [String: Any]() }
        case "pane.getContext":
            answer(reply) { context }
        case "pane.show":
            host?.showPane(tab: p["tab"] as? String ?? "claude", toggle: p["toggle"] as? Bool ?? false)
            answer(reply) { [String: Any]() }
        case "pane.focus":
            host?.focusArea(p["target"] as? String ?? "main")
            answer(reply) { [String: Any]() }
        case "pane.hints":
            host?.showHints(in: p["target"] as? String ?? "claude")
            answer(reply) { [String: Any]() }
        case "browser.do":
            host?.browserAction(p["action"] as? String ?? "")
            answer(reply) { [String: Any]() }
        case "keys.get":
            answer(reply) { ["overrides": prefs.keyOverrides] }
        case "keys.set":
            var next: [String: [String]] = [:]
            for (id, keys) in p["overrides"] as? [String: Any] ?? [:] {
                if let list = keys as? [String] { next[id] = list }
            }
            prefs.keyOverrides = next
            answer(reply) { [String: Any]() }
        case "keys.menu":
            menuSpec = p["menus"] as? [[String: Any]] ?? []
            onMenuSpec?(menuSpec)
            answer(reply) { [String: Any]() }
        case "claude.quote":
            // 右ペインの Claude を出して、選んだ文を入力欄へ渡す。ページは、知らせを受けてから文を取りに来る
            pendingQuote = p["text"] as? String ?? ""
            host?.focusArea("claude")
            emit(.claude, "quote")
            answer(reply) { [String: Any]() }
        case "claude.takeQuote":
            let text = pendingQuote
            pendingQuote = ""
            answer(reply) { ["text": text] }
        case "app.focusMain":
            // 右ペインから、ノートの本文へ戻る
            host?.focusArea("main")
            emit(.main, "menu", ["command": "focusBody", "from": "claude"])
            answer(reply) { [String: Any]() }
        case "window.drag":
            host?.dragWindow()
            answer(reply) { [String: Any]() }
        case "window.zoom":
            host?.zoomWindow()
            answer(reply) { [String: Any]() }
        case "app.openNote":
            emit(.main, "openNote", ["title": p["title"] as? String ?? ""])
            answer(reply) { [String: Any]() }
        case "app.openURL":
            answer(reply) {
                host?.openInBrowser(try webURL(p, schemes: ["http", "https"]))
                return [String: Any]()
            }
        case "app.openExternal":
            answer(reply) {
                NSWorkspace.shared.open(try webURL(p, schemes: ["http", "https", "mailto"]))
                return [String: Any]()
            }
        case "app.reveal":
            answer(reply) {
                if let abs = p["absolute"] as? String {
                    let settings = store.map { prefs.get(for: $0.root.path)["deploy"] as? [String: Any] ?? [:] } ?? [:]
                    let folder = ((settings["folder"] as? String ?? "") as NSString).expandingTildeInPath
                    guard publisher.owns(abs) || (!folder.isEmpty && abs == folder) else { throw BridgeError("forbidden", "その場所は見せられない") }
                    NSWorkspace.shared.selectFile(nil, inFileViewerRootedAtPath: abs)
                } else {
                    let store = try need()
                    let rel = p["path"] as? String ?? ""
                    let url = rel.isEmpty ? store.root : try store.resolve(rel)
                    NSWorkspace.shared.activateFileViewerSelecting([url])
                }
                return [String: Any]()
            }
        case "app.pickVault":
            guard let host else { return answer(reply) { throw BridgeError("error", "窓が無い") } }
            host.pickVault { [weak self] url in
                guard let self else { return }
                if let url { self.openVault(url) }
                self.answer(reply) { ["path": orNull(url?.path)] }
            }
        case "app.openSample":
            onIO(reply) {
                guard let sample = self.sampleDir else { throw BridgeError("error", "見本の保管庫が、アプリに入っていない") }
                let dest = self.supportDir.appendingPathComponent("sample-vault")
                if !FileManager.default.fileExists(atPath: dest.path) {
                    try FileManager.default.createDirectory(at: self.supportDir, withIntermediateDirectories: true)
                    try FileManager.default.copyItem(at: sample, to: dest)
                }
                DispatchQueue.main.sync { self.openVault(dest) }
                return ["path": dest.path]
            }
        case "image.convert":
            onIO(reply) {
                let url = try self.need().resolve(try self.text(p, "path"))
                return ["base64": try ImageConverter.jpeg(from: url).base64EncodedString(), "ext": "jpg"]
            }
        case "publish.begin":
            onIO(reply) {
                try self.publisher.begin(vault: try self.need().root.path)
                return [String: Any]()
            }
        case "publish.write":
            onIO(reply) {
                let data: Data
                if let t = p["text"] as? String {
                    data = Data(t.utf8)
                } else if let b = p["base64"] as? String, let d = Data(base64Encoded: b) {
                    data = d
                } else {
                    throw BridgeError("bad_params", "中身が無い")
                }
                try self.publisher.write(try self.text(p, "path"), data: data)
                return [String: Any]()
            }
        case "publish.finish":
            let vault = store?.root.path ?? ""
            let settings = prefs.get(for: vault)["deploy"] as? [String: Any] ?? [:]
            let deploy = p["deploy"] as? Bool ?? false
            onIO(reply) { self.publisher.finish(vault: vault, deploy: deploy, settings: settings) }
        case "claude.send":
            answer(reply) {
                let store = try need()
                let own = prefs.get(for: store.root.path)
                var req = ClaudeRunner.Request(text: try text(p, "text"), cwd: store.root)
                req.sessionId = p["sessionId"] as? String
                req.noteTitle = p["noteTitle"] as? String
                req.notePath = p["notePath"] as? String
                req.addDirs = own["claudeDirs"] as? [String] ?? []
                req.model = own["claudeModel"] as? String
                req.customPath = own["claudePath"] as? String
                req.web = own["claudeWeb"] as? Bool ?? true
                try claude.send(req,
                                onLine: { [weak self] line in self?.emit(.claude, "claude.event", ["line": line]) },
                                onDone: { [weak self] code, message in self?.emit(.claude, "claude.done", ["code": code, "message": message]) })
                return ["started": true]
            }
        case "claude.stop":
            claude.stop()
            answer(reply) { [String: Any]() }
        default:
            answer(reply) { throw BridgeError("unknown", "知らない働き: \(method)") }
        }
    }
}
