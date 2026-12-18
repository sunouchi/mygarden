// アプリの入口。メニューを作り、窓を開く。

import AppKit

public final class AppDelegate: NSObject, NSApplicationDelegate {
    private var core: GardenCore?
    private var windowController: MainWindowController?
    private var flushed = false

    override public init() {
        super.init()
    }

    public func applicationDidFinishLaunching(_ notification: Notification) {
        let core = GardenCore.bundled()
        core.reopenLastVault()
        self.core = core
        // 操作とキーの台帳は、画面の側にある。画面が知らせてくるまでは、骨組みだけのメニューを出しておく
        NSApp.mainMenu = buildMenu()
        core.onMenuSpec = { [weak self] spec in
            guard let self else { return }
            NSApp.mainMenu = self.buildMenu(spec: spec)
        }
        let wc = MainWindowController(core: core)
        windowController = wc
        wc.showWindow(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    public func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    public func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let core, !flushed else { return .terminateNow }
        // 書きかけを保存してから閉じる
        core.flush { [weak self] in
            self?.flushed = true
            core.shutdown()
            NSApp.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    public func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool {
        true
    }

    @objc private func menuCommand(_ sender: NSMenuItem) {
        guard let info = sender.representedObject as? [String: String], let command = info["command"] else { return }
        windowController?.window?.makeKeyAndOrderFront(nil)
        var data: [String: Any] = ["command": command, "from": windowController?.focusedArea() ?? "main"]
        // キーで選ばれたときは、そのキーも伝える。同じキーに、居る場所ごとに別の操作が付いていることがあり、どちらにするかは画面の側が決める
        if let key = info["key"], let event = NSApp.currentEvent, event.type == .keyDown {
            let held: NSEvent.ModifierFlags = [.command, .option, .control, .shift]
            if event.modifierFlags.intersection(held).contains(sender.keyEquivalentModifierMask.intersection(held)), !sender.keyEquivalentModifierMask.intersection(held).isEmpty {
                data["key"] = key
                data["viaKey"] = true
            }
        }
        core?.emit(.main, "menu", data)
    }

    /// `shift+cmd+p` の形の名前を、メニューのキーにする
    static func parseKey(_ key: String) -> (String, NSEvent.ModifierFlags)? {
        var parts = key.split(separator: "+").map(String.init)
        guard let name = parts.popLast(), !name.isEmpty else { return nil }
        var mods: NSEvent.ModifierFlags = []
        for p in parts {
            switch p {
            case "cmd": mods.insert(.command)
            case "shift": mods.insert(.shift)
            case "alt": mods.insert(.option)
            case "ctrl": mods.insert(.control)
            default: return nil
            }
        }
        let special: [String: String] = [
            "enter": "\r", "backspace": "\u{08}", "delete": "\u{7F}", "tab": "\t", "space": " ", "escape": "\u{1B}", "plus": "+",
            "up": "\u{F700}", "down": "\u{F701}", "left": "\u{F702}", "right": "\u{F703}",
            "home": "\u{F729}", "end": "\u{F72B}", "pageup": "\u{F72C}", "pagedown": "\u{F72D}",
        ]
        if let s = special[name] { return (s, mods) }
        if name.hasPrefix("f"), let n = Int(name.dropFirst()), (1 ... 12).contains(n), let u = Unicode.Scalar(0xF704 + n - 1) {
            return (String(Character(u)), mods)
        }
        guard name.count == 1, let c = name.unicodeScalars.first else { return nil }
        // 記号は、⇧ を押して出る文字そのものを渡す（⇧ を重ねて指定しない）
        if mods.contains(.shift), !CharacterSet.alphanumerics.contains(c) { mods.remove(.shift) }
        return (name, mods)
    }

    private func item(_ title: String, _ command: String, _ key: String? = nil) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: #selector(menuCommand(_:)), keyEquivalent: "")
        var info = ["command": command]
        if let key, let parsed = Self.parseKey(key) {
            it.keyEquivalent = parsed.0
            it.keyEquivalentModifierMask = parsed.1
            info["key"] = key
        }
        it.target = self
        it.representedObject = info
        return it
    }

    /// メニューを作る。
    /// - Parameter spec: 画面の側の台帳から来た、メニューごとの操作とキー。空なら、骨組み（アプリ・編集・ウインドウ）だけを作る
    public func buildMenu(spec: [[String: Any]] = []) -> NSMenu {
        let main = NSMenu()
        @discardableResult
        func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let menu = NSMenu(title: title)
            for i in items { menu.addItem(i) }
            let top = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            top.submenu = menu
            main.addItem(top)
            return menu
        }
        func commands(_ menu: [String: Any]) -> [NSMenuItem] {
            var out: [NSMenuItem] = []
            for entry in menu["items"] as? [[String: Any]] ?? [] {
                if entry["sep"] as? Bool == true {
                    out.append(.separator())
                    continue
                }
                guard let command = entry["id"] as? String, let title = entry["title"] as? String else { continue }
                let keys = entry["keys"] as? [String] ?? []
                out.append(item(title, command, keys.first))
                // 2 つ目からのキーは、メニューには出さずに、キーだけを効かせる
                for extra in keys.dropFirst() {
                    let hidden = item(title, command, extra)
                    hidden.isHidden = true
                    hidden.allowsKeyEquivalentWhenHidden = true
                    out.append(hidden)
                }
            }
            return out
        }
        func part(_ id: String) -> [String: Any] {
            spec.first { $0["id"] as? String == id } ?? [:]
        }
        let shift: NSEvent.ModifierFlags = [.command, .shift]

        var app: [NSMenuItem] = [
            NSMenuItem(title: "mygarden について", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""),
            .separator(),
        ]
        let own = commands(part("app"))
        if !own.isEmpty { app += own + [.separator()] }
        app += [
            NSMenuItem(title: "mygarden を隠す", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"),
            {
                let i = NSMenuItem(title: "ほかを隠す", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
                i.keyEquivalentModifierMask = [.command, .option]
                return i
            }(),
            NSMenuItem(title: "すべてを表示", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: ""),
            .separator(),
            NSMenuItem(title: "mygarden を終了", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"),
        ]
        add("mygarden", app)

        let edit: [NSMenuItem] = [
            NSMenuItem(title: "取り消す", action: Selector(("undo:")), keyEquivalent: "z"),
            {
                let i = NSMenuItem(title: "やり直す", action: Selector(("redo:")), keyEquivalent: "z")
                i.keyEquivalentModifierMask = shift
                return i
            }(),
            .separator(),
            NSMenuItem(title: "切り取り", action: #selector(NSText.cut(_:)), keyEquivalent: "x"),
            NSMenuItem(title: "コピー", action: #selector(NSText.copy(_:)), keyEquivalent: "c"),
            NSMenuItem(title: "貼り付け", action: #selector(NSText.paste(_:)), keyEquivalent: "v"),
            NSMenuItem(title: "すべてを選ぶ", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"),
        ]
        // 台帳の並びのまま置く。「編集」は、最初のメニュー（ファイル）のすぐあとに入れる
        var editAdded = false
        for menu in spec {
            guard let id = menu["id"] as? String, id != "app", id != "help", let title = menu["title"] as? String else { continue }
            let items = commands(menu)
            if items.isEmpty { continue }
            add(title, items)
            if !editAdded {
                add("編集", edit)
                editAdded = true
            }
        }
        if !editAdded { add("編集", edit) }

        let windowMenu = add("ウインドウ", [
            NSMenuItem(title: "しまう", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"),
            NSMenuItem(title: "拡大／縮小", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: ""),
        ])
        NSApplication.shared.windowsMenu = windowMenu
        let help = commands(part("help"))
        if !help.isEmpty { add(part("help")["title"] as? String ?? "ヘルプ", help) }
        return main
    }
}
