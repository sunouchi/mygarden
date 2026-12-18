// 確かめるための道具。アプリと同じ画面を、窓を見せずに開いて、絵（PNG）に描き出す。
//   GardenSnapshot --web <web のフォルダ> --vault <保管庫> --out <絵の置き場.png>
//                  [--page index|claude] [--width 1280] [--height 800] [--js <画面で動かす文>] [--wait <ミリ秒>]
//                  [--support <アプリの置き場にするフォルダ>] [--timeout <秒>]
//   GardenSnapshot --html <HTML のファイル> --out <絵.png> [--width 1024] [--height 1024] [--clear]
//   GardenSnapshot --shell --web <web のフォルダ> --vault <保管庫> --out <絵の名前の頭>
//       本物の窓（左右の分割・右ペイン・メニュー）を画面の外に組み立てて、並びと見た目を確かめる
// 保管庫は、試し用の写しを渡すこと（この道具は、画面の操作どおりに保管庫へ書き込む）。

import AppKit
import GardenKit
import WebKit

var options: [String: String] = [:]
var flags = Set<String>()
var argv = Array(CommandLine.arguments.dropFirst())
while !argv.isEmpty {
    let a = argv.removeFirst()
    guard a.hasPrefix("--") else { continue }
    if let next = argv.first, !next.hasPrefix("--") {
        options[a] = argv.removeFirst()
    } else {
        flags.insert(a)
    }
}

func die(_ text: String) -> Never {
    FileHandle.standardError.write(Data((text + "\n").utf8))
    exit(1)
}

let outPath: String = options["--out"] ?? ""
if outPath.isEmpty { die("--out が要る") }
let width = Double(options["--width"] ?? "") ?? 1280
let height = Double(options["--height"] ?? "") ?? 800
let wait = (Double(options["--wait"] ?? "") ?? 800) / 1000
let limit = Double(options["--timeout"] ?? "") ?? 30

final class Runner: NSObject, WKNavigationDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var core: GardenCore?
    var tries = 0

    func start() {
        if let html = options["--html"] {
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            webView = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: config)
            if flags.contains("--clear") { webView.setValue(false, forKey: "drawsBackground") }
            webView.navigationDelegate = self
            let url = URL(fileURLWithPath: html)
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            guard let web = options["--web"] else { die("--web が要る") }
            let support = options["--support"].map { URL(fileURLWithPath: $0) } ?? URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("mygarden-snapshot-\(ProcessInfo.processInfo.processIdentifier)")
            let defaults = UserDefaults(suiteName: "mygarden.snapshot.\(ProcessInfo.processInfo.processIdentifier)") ?? .standard
            let core = GardenCore(webDir: URL(fileURLWithPath: web), sampleDir: nil, supportDir: support, prefs: Prefs(defaults: defaults))
            core.ephemeral = true
            core.logHandler = { FileHandle.standardError.write(Data(("[画面] " + $0 + "\n").utf8)) }
            if let vault = options["--vault"] { core.openVault(URL(fileURLWithPath: vault)) }
            self.core = core
            let pane: Pane = options["--page"] == "claude" ? .claude : .main
            webView = core.makeWebView(pane)
            webView.frame = NSRect(x: 0, y: 0, width: width, height: height)
            webView.navigationDelegate = self
            core.load(pane)
        }
        window = NSWindow(contentRect: NSRect(x: -30000, y: -30000, width: width, height: height), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = webView
        window.orderBack(nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + limit) { die("時間切れ") }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        waitReady()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        die("読み込めなかった: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        die("読み込めなかった: \(error.localizedDescription)")
    }

    /// 画面の用意ができるのを待つ
    func waitReady() {
        if options["--html"] != nil || options["--page"] == "claude" { return afterReady() }
        webView.evaluateJavaScript("!!(globalThis.__app && (globalThis.__app.where || !globalThis.__app.vault) && !globalThis.__app.loading)") { value, _ in
            self.tries += 1
            if (value as? Bool) == true || self.tries > 60 {
                if self.tries > 60 { FileHandle.standardError.write(Data("[道具] 画面の用意が、時間内に終わらなかった\n".utf8)) }
                self.afterReady()
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.waitReady() }
            }
        }
    }

    func afterReady() {
        let shoot = { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { self.snapshot() } }
        guard let js = options["--js"] else { return shoot() }
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value):
                let text = String(describing: value)
                if text != "nil", text != "<null>" { print("[結果] \(text)") }
            case .failure(let error):
                let info = (error as NSError).userInfo
                let detail = [info["WKJavaScriptExceptionMessage"], info["WKJavaScriptExceptionLineNumber"]].compactMap { $0 }.map { "\($0)" }.joined(separator: " 行 ")
                FileHandle.standardError.write(Data("[道具] 文を動かせなかった: \(detail.isEmpty ? error.localizedDescription : detail)\n".utf8))
            }
            shoot()
        }
    }

    func snapshot() {
        let config = WKSnapshotConfiguration()
        config.rect = NSRect(x: 0, y: 0, width: width, height: height)
        webView.takeSnapshot(with: config) { image, error in
            guard let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) else {
                die("絵にできなかった: \(error?.localizedDescription ?? "")")
            }
            do {
                try png.write(to: URL(fileURLWithPath: outPath))
            } catch {
                die("書けなかった: \(error.localizedDescription)")
            }
            print("[絵] \(outPath) \(rep.pixelsWide)x\(rep.pixelsHigh)")
            self.core?.shutdown()
            exit(0)
        }
    }
}

/// 本物の窓の殻を、画面の外で動かして確かめる
final class ShellRunner {
    var core: GardenCore!
    var controller: MainWindowController!
    let menuOwner = AppDelegate()
    var step = 0

    func start() {
        guard let web = options["--web"] else { die("--web が要る") }
        let support = options["--support"].map { URL(fileURLWithPath: $0) } ?? URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("mygarden-snapshot-\(ProcessInfo.processInfo.processIdentifier)")
        let defaults = UserDefaults(suiteName: "mygarden.snapshot.\(ProcessInfo.processInfo.processIdentifier)") ?? .standard
        core = GardenCore(webDir: URL(fileURLWithPath: web), sampleDir: nil, supportDir: support, prefs: Prefs(defaults: defaults))
        core.ephemeral = true
        core.logHandler = { FileHandle.standardError.write(Data(("[画面] " + $0 + "\n").utf8)) }
        if let vault = options["--vault"] { core.openVault(URL(fileURLWithPath: vault)) }
        // メニューの中身（操作とキー）は、画面の側の台帳から来る。アプリと同じつなぎ方にする
        NSApp.mainMenu = menuOwner.buildMenu()
        core.onMenuSpec = { [weak self] spec in
            guard let self else { return }
            NSApp.mainMenu = self.menuOwner.buildMenu(spec: spec)
        }
        controller = MainWindowController(core: core)
        controller.window?.setFrame(NSRect(x: -30000, y: -30000, width: width, height: height), display: true)
        controller.window?.orderBack(nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + limit) { die("時間切れ") }
        after(2.0) { self.next() }
    }

    func after(_ seconds: Double, _ work: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    func dump(_ menu: NSMenu, _ indent: String) {
        for item in menu.items where !item.isSeparatorItem {
            var key = ""
            if !item.keyEquivalent.isEmpty {
                let m = item.keyEquivalentModifierMask
                let names = ["\u{08}": "⌫", "\u{7F}": "⌦", "\r": "↩", "\t": "⇥", " ": "Space"]
                key = "  " + (m.contains(.control) ? "⌃" : "") + (m.contains(.option) ? "⌥" : "") + (m.contains(.shift) ? "⇧" : "") + (m.contains(.command) ? "⌘" : "") + (names[item.keyEquivalent] ?? item.keyEquivalent.uppercased())
            }
            if item.submenu == nil || !indent.isEmpty { print(indent + item.title + key + (item.isHidden ? "（メニューには出さない）" : "")) } else { print(indent + item.title) }
            if let sub = item.submenu { dump(sub, indent + "  ") }
        }
    }

    func next() {
        step += 1
        switch step {
        case 1:
            print("[メニュー]")
            if let menu = NSApp.mainMenu { dump(menu, "  ") }
            print("[居場所] \(controller.focusedArea())")
            print("[並び 1] \(controller.layoutSummary)")
            shoot("1-main") {
                self.controller.showPane(tab: "claude", toggle: false)
                self.after(1.5) { self.next() }
            }
        case 2:
            print("[並び 2] \(controller.layoutSummary)")
            print("[居場所] 右ペインの Claude を出したあと: \(controller.focusedArea())")
            // 右ペインの Claude で、札を出す → Esc で本文へ戻る
            controller.showHints(in: "claude")
            after(0.5) {
                self.paneJS("return (globalThis.__gardenHints ? globalThis.__gardenHints.labels() : []).join(' ')") { labels in
                    print("[札] Claude の画面: \(labels.isEmpty ? "出ていない" : labels)")
                    self.shoot("2-claude") {
                        self.controller.showHints(in: "claude")
                        self.paneJS("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); return ''") { _ in
                            self.after(0.4) {
                                print("[居場所] Claude の画面で esc のあと: \(self.controller.focusedArea())")
                                self.controller.focusArea("pane")
                                print("[居場所] 右ペインへ移る（⌘3 と同じ）: \(self.controller.focusedArea())")
                                guard let url = URL(string: options["--url"] ?? "https://example.com/") else { return self.next() }
                                self.controller.openInBrowser(url)
                                self.after(4.0) { self.next() }
                            }
                        }
                    }
                }
            }
        case 3:
            print("[並び 3] \(controller.layoutSummary) 開いたページ: \(controller.browserURL?.absoluteString ?? "なし")")
            print("[居場所] リンクを開いたあと: \(controller.focusedArea())")
            controller.browserAction("address")
            print("[居場所] アドレス欄へ（⌘L と同じ）: \(controller.focusedArea())")
            controller.focusArea("browser")
            print("[居場所] ブラウザのページへ: \(controller.focusedArea())")
            // 開いたページで、札を出す → Esc で本文へ戻る
            controller.showHints(in: "browser")
            after(0.6) {
                self.controller.browserHintLabels { labels in
                    print("[札] 開いたページ: \(labels.isEmpty ? "出ていない" : labels.joined(separator: " "))")
                    self.shoot("3-browser") {
                        if !labels.isEmpty { self.controller.showHints(in: "browser") }
                        self.paneJS("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); return typeof globalThis.__gardenHints") { seen in
                            // 開いたページの台本からは、札の仕組みが見えないこと
                            print("[札] 開いたページの台本から見える札の仕組み: \(seen == "undefined" ? "見えない" : seen)")
                            self.after(0.4) {
                                print("[居場所] 開いたページで esc のあと: \(self.controller.focusedArea())")
                                self.controller.showPane(tab: "browser", toggle: true)
                                self.after(0.8) { self.next() }
                            }
                        }
                    }
                }
            }
        default:
            print("[並び 4] \(controller.layoutSummary)")
            core.shutdown()
            exit(0)
        }
    }

    /// 右ペインの画面で、文を動かす（ページの台本と同じ場所で）
    func paneJS(_ js: String, _ done: @escaping (String) -> Void) {
        guard let view = controller.paneWebView else { return done("") }
        view.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            if case .success(let value) = result { done(value as? String ?? "") } else { done("") }
        }
    }

    /// 窓の全体を絵にする。殻（帯・ボタン）と、それぞれの画面の絵を重ねる
    func shoot(_ name: String, _ done: @escaping () -> Void) {
        guard let window = controller.window, let frame = window.contentView?.superview, let rep = frame.bitmapImageRepForCachingDisplay(in: frame.bounds) else { return done() }
        frame.cacheDisplay(in: frame.bounds, to: rep)
        let shell = NSImage(size: frame.bounds.size)
        shell.addRepresentation(rep)
        let views = controller.visibleWebViews
        final class Shots { var items: [(NSImage, NSRect)] = [] }
        let shots = Shots()
        let size = frame.bounds.size
        func take(_ i: Int) {
            if i < views.count {
                let v = views[i]
                v.takeSnapshot(with: nil) { image, _ in
                    if let image { shots.items.append((image, v.convert(v.bounds, to: nil))) }
                    take(i + 1)
                }
                return
            }
            let scale: CGFloat = 2
            guard let out = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width * scale), pixelsHigh: Int(size.height * scale), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return done() }
            out.size = size
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: out)
            shell.draw(in: NSRect(origin: .zero, size: size))
            for (image, rect) in shots.items { image.draw(in: rect) }
            // 信号機ボタンは、画面の絵の上に来るので、殻から切り出して重ね直す
            let lights = NSRect(x: 0, y: size.height - 52, width: 80, height: 52)
            shell.draw(in: lights, from: lights, operation: .sourceOver, fraction: 1)
            NSGraphicsContext.restoreGraphicsState()
            if let png = out.representation(using: .png, properties: [:]) {
                let path = outPath + "-" + name + ".png"
                try? png.write(to: URL(fileURLWithPath: path))
                print("[絵] \(path)")
            }
            done()
        }
        take(0)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let runner = Runner()
let shellRunner = ShellRunner()
if flags.contains("--shell") { shellRunner.start() } else { runner.start() }
app.run()
