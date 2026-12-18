// 右ペインのブラウザ。ノートの中のリンクを押すと、ここで開く。
// ここで開いたページからは、アプリの働き（保管庫の読み書きなど）を呼べない。

import AppKit
import WebKit

final class BrowserPane: NSView, WKNavigationDelegate, WKUIDelegate, NSTextFieldDelegate {
    let webView: WKWebView
    private let field = NSTextField()
    private let backButton = NSButton()
    private let forwardButton = NSButton()
    private let reloadButton = NSButton()
    private let externalButton = NSButton()
    private var watches: [NSKeyValueObservation] = []

    init(ephemeral: Bool = false) {
        let config = WKWebViewConfiguration()
        if ephemeral { config.websiteDataStore = .nonPersistent() }
        config.applicationNameForUserAgent = "Version/17.0 Safari/605.1.15"
        webView = WKWebView(frame: .zero, configuration: config)
        super.init(frame: .zero)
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

    @objc private func goBack() { webView.goBack() }
    @objc private func goForward() { webView.goForward() }
    @objc private func reload() { webView.reload() }

    @objc private func openExternal() {
        if let url = webView.url, ["http", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
    }

    @objc private func go() {
        let text = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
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
