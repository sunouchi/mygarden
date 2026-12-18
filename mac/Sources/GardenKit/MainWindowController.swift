// 窓。左にノートの画面、右に出し入れできるペイン（Claude｜ブラウザ）。

import AppKit
import WebKit

/// 左右の境目。つかんで、右ペインの幅を変える
private final class DividerView: NSView {
    var onDrag: ((CGFloat) -> Void)?
    var onEnd: (() -> Void)?

    override var mouseDownCanMoveWindow: Bool { false }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .resizeLeftRight)
    }

    override func draw(_ dirtyRect: NSRect) {
        NSColor(srgbRed: 0xD9 / 255, green: 0xD9 / 255, blue: 0xD9 / 255, alpha: 1).setFill()
        NSRect(x: bounds.midX.rounded(.down), y: 0, width: 1, height: bounds.height).fill()
    }

    override func mouseDown(with event: NSEvent) {}

    override func mouseDragged(with event: NSEvent) {
        onDrag?(event.locationInWindow.x)
    }

    override func mouseUp(with event: NSEvent) {
        onEnd?()
    }
}

public final class MainWindowController: NSWindowController, GardenHost, WKNavigationDelegate, NSWindowDelegate {
    private let core: GardenCore
    private let mainView: WKWebView
    private let rightPane = NSView()
    /// 右ペインの上の帯（画面の側の上の帯と、同じ色・同じ高さ）
    private let paneBar = NSView()
    private let paneBarLine = NSView()
    private let divider = DividerView()
    private let tabs = NSSegmentedControl(labels: ["Claude", "ブラウザ"], trackingMode: .selectOne, target: nil, action: nil)
    private let content = NSView()
    private let browser: BrowserPane
    private var claudeView: WKWebView?
    private var currentTab = "claude"
    private var paneWidth: NSLayoutConstraint!
    private var mainToPane: NSLayoutConstraint!
    private var mainToEdge: NSLayoutConstraint!
    /// 上の帯の高さ。画面の側の帯（--topbar）と同じにする
    private let barHeight: CGFloat = 52
    private let minPane: CGFloat = 320
    private let minMain: CGFloat = 420

    public init(core: GardenCore) {
        self.core = core
        mainView = core.makeWebView(.main)
        // 押せる所に札を出す台本は、画面の側と同じものを、右ペインのブラウザにも入れる
        let hints = try? String(contentsOf: core.webDir.appendingPathComponent("src/ui/hints.js"), encoding: .utf8)
        browser = BrowserPane(ephemeral: core.ephemeral, hintsScript: hints)
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "mygarden"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        // 空の道具の帯を付けて、信号機ボタンを、画面の上の帯の高さの中ほどに下げる
        let toolbar = NSToolbar(identifier: "main")
        toolbar.showsBaselineSeparator = false
        window.toolbar = toolbar
        window.toolbarStyle = .unified
        window.backgroundColor = .white
        // 画面は明るい配色だけなので、殻（帯・ボタン）も、暗い外観の Mac で明るい側にそろえる
        window.appearance = NSAppearance(named: .aqua)
        window.minSize = NSSize(width: 760, height: 520)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        super.init(window: window)
        window.delegate = self
        core.host = self
        mainView.navigationDelegate = self
        browser.onEscape = { [weak self] in self?.backToBody(from: "browser") }
        build()
        window.center()
        window.setFrameAutosaveName("MyGardenMain")
        core.load(.main)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("使わない")
    }

    private func build() {
        guard let root = window?.contentView else { return }
        for v in [mainView, rightPane, paneBar, paneBarLine, divider, tabs, content] as [NSView] { v.translatesAutoresizingMaskIntoConstraints = false }
        root.addSubview(mainView)
        root.addSubview(rightPane)
        root.addSubview(divider)

        // 色は、画面の側（web/styles/app.css の --panel・--bar・--line）と同じにする
        let gray = { (v: CGFloat) in NSColor(srgbRed: v / 255, green: v / 255, blue: v / 255, alpha: 1).cgColor }
        rightPane.wantsLayer = true
        rightPane.layer?.backgroundColor = NSColor(srgbRed: 0xF6 / 255, green: 0xF6 / 255, blue: 0xF7 / 255, alpha: 1).cgColor
        paneBar.wantsLayer = true
        paneBar.layer?.backgroundColor = gray(0xF2)
        paneBarLine.wantsLayer = true
        paneBarLine.layer?.backgroundColor = gray(0xD9)
        rightPane.addSubview(paneBar)
        rightPane.addSubview(paneBarLine)
        tabs.selectedSegment = 0
        tabs.target = self
        tabs.action = #selector(tabChanged)
        tabs.controlSize = .small
        let close = NSButton(image: NSImage(systemSymbolName: "xmark", accessibilityDescription: "右ペインをしまう") ?? NSImage(), target: self, action: #selector(closePane))
        close.isBordered = false
        close.toolTip = "右ペインをしまう"
        close.translatesAutoresizingMaskIntoConstraints = false
        rightPane.addSubview(tabs)
        rightPane.addSubview(close)
        rightPane.addSubview(content)

        paneWidth = rightPane.widthAnchor.constraint(equalToConstant: CGFloat(core.prefs.paneWidth))
        paneWidth.priority = .defaultHigh
        mainToPane = mainView.trailingAnchor.constraint(equalTo: rightPane.leadingAnchor)
        mainToEdge = mainView.trailingAnchor.constraint(equalTo: root.trailingAnchor)
        // 窓を狭めたときは、右ペインの幅を先に譲る
        let keepMain = mainView.widthAnchor.constraint(greaterThanOrEqualToConstant: minMain)
        keepMain.priority = NSLayoutConstraint.Priority(rawValue: 900)
        NSLayoutConstraint.activate([
            mainView.topAnchor.constraint(equalTo: root.topAnchor),
            mainView.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            mainView.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            keepMain,
            mainToEdge,
            rightPane.topAnchor.constraint(equalTo: root.topAnchor),
            rightPane.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            rightPane.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            rightPane.widthAnchor.constraint(greaterThanOrEqualToConstant: minPane),
            paneWidth,
            divider.topAnchor.constraint(equalTo: root.topAnchor),
            divider.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            divider.centerXAnchor.constraint(equalTo: rightPane.leadingAnchor),
            divider.widthAnchor.constraint(equalToConstant: 9),
            paneBar.topAnchor.constraint(equalTo: rightPane.topAnchor),
            paneBar.leadingAnchor.constraint(equalTo: rightPane.leadingAnchor),
            paneBar.trailingAnchor.constraint(equalTo: rightPane.trailingAnchor),
            paneBar.heightAnchor.constraint(equalToConstant: barHeight),
            paneBarLine.bottomAnchor.constraint(equalTo: paneBar.bottomAnchor),
            paneBarLine.leadingAnchor.constraint(equalTo: rightPane.leadingAnchor),
            paneBarLine.trailingAnchor.constraint(equalTo: rightPane.trailingAnchor),
            paneBarLine.heightAnchor.constraint(equalToConstant: 1),
            tabs.centerYAnchor.constraint(equalTo: rightPane.topAnchor, constant: barHeight / 2),
            tabs.centerXAnchor.constraint(equalTo: rightPane.centerXAnchor),
            close.centerYAnchor.constraint(equalTo: tabs.centerYAnchor),
            close.trailingAnchor.constraint(equalTo: rightPane.trailingAnchor, constant: -14),
            content.topAnchor.constraint(equalTo: rightPane.topAnchor, constant: barHeight),
            content.leadingAnchor.constraint(equalTo: rightPane.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: rightPane.trailingAnchor),
            content.bottomAnchor.constraint(equalTo: rightPane.bottomAnchor),
        ])
        rightPane.isHidden = true
        divider.isHidden = true
        divider.onDrag = { [weak self] x in
            guard let self, let root = self.window?.contentView else { return }
            self.paneWidth.constant = self.clamp(root.bounds.width - x)
        }
        divider.onEnd = { [weak self] in
            guard let self else { return }
            self.core.prefs.paneWidth = Double(self.rightPane.frame.width)
        }
    }

    private func clamp(_ width: CGFloat) -> CGFloat {
        let room = (window?.contentView?.bounds.width ?? 1280) - minMain
        return min(max(width, minPane), max(minPane, room))
    }

    private func fill(_ view: NSView) {
        // もう出ているなら、付け直さない（同じタブへ移り直すたびに、ページがちらつくため）
        if content.subviews.count == 1, content.subviews.first === view { return }
        for v in content.subviews { v.removeFromSuperview() }
        view.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(view)
        NSLayoutConstraint.activate([
            view.topAnchor.constraint(equalTo: content.topAnchor),
            view.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            view.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: content.trailingAnchor),
        ])
    }

    private func select(_ tab: String) {
        currentTab = tab == "browser" ? "browser" : "claude"
        tabs.selectedSegment = currentTab == "browser" ? 1 : 0
        if currentTab == "browser" {
            fill(browser)
            if browser.isEmpty { browser.focusField() } else { window?.makeFirstResponder(browser.webView) }
        } else {
            if claudeView == nil {
                claudeView = core.makeWebView(.claude)
                core.load(.claude)
            }
            if let v = claudeView {
                fill(v)
                window?.makeFirstResponder(v)
                // ページの中の入力欄へ入らせる
                core.emit(.claude, "focus")
            }
        }
    }

    @objc private func tabChanged() {
        select(tabs.selectedSegment == 1 ? "browser" : "claude")
    }

    @objc private func closePane() {
        hidePane()
    }

    private func hidePane() {
        guard !rightPane.isHidden else { return }
        core.prefs.paneWidth = Double(rightPane.frame.width)
        mainToPane.isActive = false
        mainToEdge.isActive = true
        rightPane.isHidden = true
        divider.isHidden = true
        window?.makeFirstResponder(mainView)
    }

    // MARK: - GardenHost

    public func showPane(tab: String, toggle: Bool) {
        if !rightPane.isHidden, toggle, currentTab == (tab == "browser" ? "browser" : "claude") { return hidePane() }
        if rightPane.isHidden {
            paneWidth.constant = clamp(CGFloat(core.prefs.paneWidth))
            mainToEdge.isActive = false
            mainToPane.isActive = true
            rightPane.isHidden = false
            divider.isHidden = false
        }
        select(tab)
    }

    public func openInBrowser(_ url: URL) {
        showPane(tab: "browser", toggle: false)
        browser.open(url)
        // 開いたページの側へ移る（続けて、キーで流して読める。Esc で本文へ戻る）
        window?.makeFirstResponder(browser.webView)
    }

    public func focusArea(_ target: String) {
        switch target {
        case "main": window?.makeFirstResponder(mainView)
        case "claude": showPane(tab: "claude", toggle: false)
        case "browser": showPane(tab: "browser", toggle: false)
        case "address":
            showPane(tab: "browser", toggle: false)
            browser.focusField()
        default: showPane(tab: currentTab, toggle: false)
        }
    }

    public func browserAction(_ action: String) {
        if action == "address" { return focusArea("address") }
        browser.perform(action)
    }

    public func showHints(in target: String) {
        guard !rightPane.isHidden else { return }
        if target == "browser" {
            browser.toggleHints()
        } else {
            core.emit(.claude, "hints")
        }
    }

    /// 右ペインから、ノートの本文へ戻る（Esc）
    private func backToBody(from: String) {
        window?.makeFirstResponder(mainView)
        core.emit(.main, "menu", ["command": "focusBody", "from": from])
    }

    /// いま、文字を打つ先がどこにあるか。main: ノートの画面、claude・browser: 右ペインのページ、address: ブラウザのアドレス欄
    public func focusedArea() -> String {
        guard let r = window?.firstResponder as? NSView else { return "other" }
        if r === mainView || r.isDescendant(of: mainView) { return "main" }
        if let c = claudeView, r === c || r.isDescendant(of: c) { return "claude" }
        if r === browser.webView || r.isDescendant(of: browser.webView) { return "browser" }
        if r.isDescendant(of: browser) { return "address" }
        return "other"
    }

    public func pickVault(completion: @escaping (URL?) -> Void) {
        guard let window else { return completion(nil) }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.message = "ノートを入れたフォルダ（保管庫）を選ぶ"
        panel.prompt = "開く"
        panel.beginSheetModal(for: window) { response in
            completion(response == .OK ? panel.url : nil)
        }
    }

    public func dragWindow() {
        // 押したままのマウスの動きに、窓をついて行かせる
        guard let window, let event = NSApp.currentEvent, [.leftMouseDown, .leftMouseDragged].contains(event.type) else { return }
        window.performDrag(with: event)
    }

    public func zoomWindow() {
        // 「タイトルバーを 2 回押したとき」の持ち主の設定に従う
        let action = UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize"
        if action == "Minimize" {
            window?.performMiniaturize(nil)
        } else if action != "None" {
            window?.performZoom(nil)
        }
    }

    // MARK: - 確かめるための道具が使うもの

    /// いまの並び
    public var layoutSummary: String {
        window?.contentView?.layoutSubtreeIfNeeded()
        let r = { (v: NSView) in "\(Int(v.frame.width))x\(Int(v.frame.height))" }
        return "窓 \(Int(window?.frame.width ?? 0))x\(Int(window?.frame.height ?? 0)) / ノートの画面 \(r(mainView)) / 右ペイン \(rightPane.isHidden ? "しまってある" : r(rightPane) + "（" + (currentTab == "browser" ? "ブラウザ" : "Claude") + "）")"
    }

    public var browserURL: URL? { browser.webView.url }

    /// 右ペインのブラウザに出ている札の文字（確かめるための道具が使う）
    public func browserHintLabels(_ done: @escaping ([String]) -> Void) {
        browser.hintLabels(done)
    }

    /// 右ペインの画面（確かめるための道具が使う）
    public var paneWebView: WKWebView? {
        rightPane.isHidden ? nil : (currentTab == "browser" ? browser.webView : claudeView)
    }

    /// いま見えている画面
    public var visibleWebViews: [WKWebView] {
        var views = [mainView]
        if !rightPane.isHidden {
            if currentTab == "browser" { views.append(browser.webView) } else if let v = claudeView { views.append(v) }
        }
        return views
    }

    // MARK: - 画面の行き先

    public func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // ノートの画面は、アプリ自身のページだけを開く。ほかの行き先は、右ペインのブラウザに回す
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "garden", url.host == "app" { return decisionHandler(.allow) }
        if action.targetFrame?.isMainFrame != false, ["http", "https"].contains(url.scheme ?? "") { openInBrowser(url) }
        decisionHandler(.cancel)
    }
}
