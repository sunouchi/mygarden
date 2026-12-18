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
        NSApp.mainMenu = buildMenu()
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
        guard let command = sender.representedObject as? String else { return }
        windowController?.window?.makeKeyAndOrderFront(nil)
        core?.emit(.main, "menu", ["command": command])
    }

    private func item(_ title: String, _ command: String, _ key: String = "", _ mods: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: #selector(menuCommand(_:)), keyEquivalent: key)
        it.keyEquivalentModifierMask = mods
        it.target = self
        it.representedObject = command
        return it
    }

    public func buildMenu() -> NSMenu {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let menu = NSMenu(title: title)
            for i in items { menu.addItem(i) }
            let top = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            top.submenu = menu
            main.addItem(top)
            return menu
        }
        let shift: NSEvent.ModifierFlags = [.command, .shift]

        _ = add("mygarden", [
            NSMenuItem(title: "mygarden について", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""),
            .separator(),
            item("設定…", "settings", ","),
            .separator(),
            NSMenuItem(title: "mygarden を隠す", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"),
            {
                let i = NSMenuItem(title: "ほかを隠す", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
                i.keyEquivalentModifierMask = [.command, .option]
                return i
            }(),
            NSMenuItem(title: "すべてを表示", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: ""),
            .separator(),
            NSMenuItem(title: "mygarden を終了", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"),
        ])
        _ = add("ファイル", [
            item("新しいノート", "new", "n"),
            item("ノートを開く・探す…", "switcher", "k"),
            {
                // ⌘O でも開く（メニューには出さない）
                let i = item("ノートを開く・探す…", "switcher", "o")
                i.isHidden = true
                i.allowsKeyEquivalentWhenHidden = true
                return i
            }(),
            .separator(),
            item("保管庫を選ぶ…", "openVault", "o", shift),
            item("保管庫を読み直す", "reload"),
            item("このノートを Finder で見せる", "reveal"),
            .separator(),
            item("公開する…", "publish", "u", shift),
        ])
        _ = add("編集", [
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
        ])
        _ = add("表示", [
            item("ホーム", "home", "h", shift),
            item("一覧を出す・しまう", "sidebar", "l", shift),
            item("操作の一覧", "palette", "p"),
            .separator(),
            item("右ペイン: Claude", "pane", "j"),
            item("右ペイン: ブラウザ", "browser", "b", shift),
            item("つながりの図", "graph", "g", shift),
            .separator(),
            item("戻る", "back", "["),
            item("進む", "forward", "]"),
        ])
        let windowMenu = add("ウインドウ", [
            NSMenuItem(title: "しまう", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"),
            NSMenuItem(title: "拡大／縮小", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: ""),
        ])
        NSApp.windowsMenu = windowMenu
        _ = add("ヘルプ", [item("キーの一覧", "help", "/")])
        return main
    }
}
