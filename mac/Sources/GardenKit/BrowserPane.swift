// 右ペインのブラウザ。ノートの中のリンクを押すと、ここで開く。
// ここで開いたページからは、アプリの働き（保管庫の読み書きなど）を呼べない。

import AppKit
import WebKit

/// 開いたページに添える台本（札と、Esc の受け手）からの知らせを受ける。ページそのものからは呼べない
private final class PaneMessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: BrowserPane?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.received(message.body as? String ?? "")
    }
}

final class BrowserPane: NSView, WKNavigationDelegate, WKUIDelegate, NSTextFieldDelegate {
    let webView: WKWebView
    /// Esc が押されて、ノートの本文へ戻るとき
    var onEscape: (() -> Void)?
    /// 開いたページの台本とは別の、こちらの台本だけの置き場。ページからは見えない
    private static let world = WKContentWorld.world(name: "mygarden")
    private let field = NSTextField()
    private let backButton = NSButton()
    private let forwardButton = NSButton()
    private let reloadButton = NSButton()
    private let externalButton = NSButton()
    private var watches: [NSKeyValueObservation] = []
    private let hasHints: Bool

    /// - Parameter hintsScript: 押せる所に札を出す台本（画面の側と同じもの）。渡すと、開いたページでも札と Esc が効く
    init(ephemeral: Bool = false, hintsScript: String? = nil) {
        let config = WKWebViewConfiguration()
        if ephemeral { config.websiteDataStore = .nonPersistent() }
        config.applicationNameForUserAgent = "Version/17.0 Safari/605.1.15"
        // Tab で、入力欄だけでなく、リンクやボタンもたどれるようにする
        config.preferences.tabFocusesLinks = true
        let proxy = PaneMessageProxy()
        hasHints = hintsScript != nil
        if let hintsScript {
            // ページが自分で Esc を使ったとき（開いた窓を閉じるなど）は、手を出さない
            let escape = """
            addEventListener('keydown', (e) => {
              if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return
              if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
              webkit.messageHandlers.gardenPane.postMessage('escape')
            }, false)
            """
            config.userContentController.addUserScript(WKUserScript(source: hintsScript + "\n" + escape, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: Self.world))
            config.userContentController.add(proxy, contentWorld: Self.world, name: "gardenPane")
        }
        webView = WKWebView(frame: .zero, configuration: config)
        super.init(frame: .zero)
        proxy.owner = self
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true

        func set(_ b: NSButton, _ symbol: String, _ label: String, _ action: Selector) {
            b.image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)
            b.toolTip = label
            b.isBordered = false
            b.target = self
            b.action = action
            b.setContentHuggingPriority(.required, for: .horizontal)
        }
        set(backButton, "chevron.left", "戻る", #selector(goBack))
        set(forwardButton, "chevron.right", "進む", #selector(goForward))
        set(reloadButton, "arrow.clockwise", "読み込み直す", #selector(reload))
        set(externalButton, "arrow.up.right.square", "いつものブラウザで開く", #selector(openExternal))
        field.placeholderString = "URL、または調べる言葉"
        field.delegate = self
        field.target = self
        field.action = #selector(go)
        field.bezelStyle = .roundedBezel
        field.font = .systemFont(ofSize: 12)
        field.lineBreakMode = .byTruncatingTail
        field.usesSingleLineMode = true

        let bar = NSStackView(views: [backButton, forwardButton, reloadButton, field, externalButton])
        bar.orientation = .horizontal
        bar.spacing = 8
        bar.edgeInsets = NSEdgeInsets(top: 0, left: 10, bottom: 0, right: 10)
        bar.translatesAutoresizingMaskIntoConstraints = false
        webView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(bar)
        addSubview(webView)
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: topAnchor),
            bar.leadingAnchor.constraint(equalTo: leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: trailingAnchor),
            bar.heightAnchor.constraint(equalToConstant: 36),
            webView.topAnchor.constraint(equalTo: bar.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])
        watches = [
            webView.observe(\.url) { [weak self] v, _ in
                guard let self, self.field.currentEditor() == nil else { return }
                self.field.stringValue = v.url?.absoluteString ?? ""
            },
            webView.observe(\.canGoBack) { [weak self] v, _ in self?.backButton.isEnabled = v.canGoBack },
            webView.observe(\.canGoForward) { [weak self] v, _ in self?.forwardButton.isEnabled = v.canGoForward },
        ]
        backButton.isEnabled = false
        forwardButton.isEnabled = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("使わない")
    }

    func open(_ url: URL) {
        field.stringValue = url.absoluteString
        webView.load(URLRequest(url: url))
    }

    var isEmpty: Bool { webView.url == nil }

    func focusField() {
        window?.makeFirstResponder(field)
    }

    /// キーから動かす。address: アドレス欄へ、reload: 読み直す、back・forward: 戻る・進む、external: いつものブラウザで開く
    func perform(_ action: String) {
        switch action {
        case "address": focusField()
        case "reload": webView.reload()
        case "back": webView.goBack()
        case "forward": webView.goForward()
        case "external": openExternal()
        default: break
        }
    }

    /// 開いたページの押せる所に、札を出す・しまう
    func toggleHints() {
        guard hasHints else { return }
        window?.makeFirstResponder(webView)
        webView.evaluateJavaScript("globalThis.__gardenHints && globalThis.__gardenHints.toggle()", in: nil, in: Self.world, completionHandler: nil)
    }

    /// いま出ている札の文字（確かめるための道具が使う）
    func hintLabels(_ done: @escaping ([String]) -> Void) {
        webView.evaluateJavaScript("globalThis.__gardenHints ? globalThis.__gardenHints.labels() : []", in: nil, in: Self.world) { result in
            if case .success(let value) = result { done(value as? [String] ?? []) } else { done([]) }
        }
    }

    fileprivate func received(_ message: String) {
        if message == "escape" { onEscape?() }
    }

    @objc private func goBack() { webView.goBack() }
    @objc private func goForward() { webView.goForward() }
    @objc private func reload() { webView.reload() }

    @objc private func openExternal() {
        if let url = webView.url, ["http", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
    }

    @objc private func go() {
        let text = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        // 開いたら、ページの側へ移る（続けて Tab や札でたどれるように）
        defer { window?.makeFirstResponder(webView) }
        if let url = URL(string: text), let s = url.scheme?.lowercased(), s == "http" || s == "https" {
            return open(url)
        }
        if !text.contains(" "), text.contains("."), let url = URL(string: "https://" + text) {
            return open(url)
        }
        var c = URLComponents(string: "https://duckduckgo.com/")
        c?.queryItems = [URLQueryItem(name: "q", value: text)]
        if let url = c?.url { open(url) }
    }

    /// アドレス欄で Esc: 打ちかけを捨てて、ノートの本文へ戻る
    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool {
        guard selector == #selector(NSResponder.cancelOperation(_:)) else { return false }
        field.stringValue = webView.url?.absoluteString ?? ""
        onEscape?()
        return true
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let scheme = action.request.url?.scheme?.lowercased() ?? ""
        // ほかのアプリを開く行き先（mailto など）や、手元のファイルは開かない
        decisionHandler(["http", "https", "about", "blob", "data"].contains(scheme) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        // 新しい窓で開くリンクは、同じ所で開く
        if action.targetFrame == nil, let url = action.request.url { open(url) }
        return nil
    }
}
