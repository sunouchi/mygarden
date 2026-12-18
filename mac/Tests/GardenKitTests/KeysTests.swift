// キーの割り当てを、Mac のメニューと、この Mac の設定に写す所の試験。

import AppKit
import XCTest
@testable import GardenKit

final class KeysTests: XCTestCase {
    func testキーの名前をメニューのキーにする() throws {
        let cmd = NSEvent.ModifierFlags.command
        func check(_ key: String, _ char: String, _ mods: NSEvent.ModifierFlags, line: UInt = #line) {
            guard let parsed = AppDelegate.parseKey(key) else { return XCTFail("読めなかった: \(key)", line: line) }
            XCTAssertEqual(parsed.0, char, key, line: line)
            XCTAssertEqual(parsed.1, mods, key, line: line)
        }
        check("cmd+k", "k", cmd)
        check("shift+cmd+p", "p", [.shift, .command])
        check("alt+cmd+p", "p", [.option, .command])
        check("ctrl+a", "a", .control)
        check("cmd+1", "1", cmd)
        check("cmd+;", ";", cmd)
        check("cmd+[", "[", cmd)
        check("cmd+,", ",", cmd)
        check("shift+cmd+backspace", "\u{08}", [.shift, .command])
        check("cmd+enter", "\r", cmd)
        check("cmd+up", "\u{F700}", cmd)
        check("f5", "\u{F708}", [])
        // 記号は、⇧ を押して出る文字そのものを渡す
        check("shift+cmd+?", "?", cmd)
        XCTAssertNil(AppDelegate.parseKey(""))
        XCTAssertNil(AppDelegate.parseKey("hyper+k"))
        XCTAssertNil(AppDelegate.parseKey("cmd+abc"))
    }

    func testメニューを台帳から作る() throws {
        let spec: [[String: Any]] = [
            ["id": "app", "title": "mygarden", "items": [["id": "settings", "title": "設定…", "keys": ["cmd+,"]]]],
            [
                "id": "file", "title": "ファイル",
                "items": [
                    ["id": "switcher", "title": "ノートを開く・作る…", "keys": ["cmd+k", "cmd+o"]],
                    ["sep": true],
                    ["id": "reload", "title": "保管庫を読み直す", "keys": [String]()],
                ],
            ],
            ["id": "help", "title": "ヘルプ", "items": [["id": "help", "title": "キーの一覧", "keys": ["cmd+/"]]]],
        ]
        let menu = AppDelegate().buildMenu(spec: spec)
        XCTAssertEqual(menu.items.map(\.title), ["mygarden", "ファイル", "編集", "ウインドウ", "ヘルプ"])
        let file = try XCTUnwrap(menu.items[1].submenu)
        XCTAssertEqual(file.items.count, 4)
        XCTAssertEqual(file.items[0].keyEquivalent, "k")
        XCTAssertEqual(file.items[0].keyEquivalentModifierMask, .command)
        XCTAssertEqual(file.items[0].representedObject as? [String: String], ["command": "switcher", "key": "cmd+k"])
        // 2 つ目のキーは、メニューには出さずに、キーだけを効かせる
        XCTAssertTrue(file.items[1].isHidden)
        XCTAssertTrue(file.items[1].allowsKeyEquivalentWhenHidden)
        XCTAssertEqual(file.items[1].keyEquivalent, "o")
        XCTAssertTrue(file.items[2].isSeparatorItem)
        XCTAssertEqual(file.items[3].keyEquivalent, "")
        XCTAssertEqual(file.items[3].representedObject as? [String: String], ["command": "reload"])
        // アプリのメニューには、設定のほかに、隠す・終了が残る
        let app = try XCTUnwrap(menu.items[0].submenu)
        XCTAssertTrue(app.items.contains { $0.title == "設定…" && $0.keyEquivalent == "," })
        XCTAssertTrue(app.items.contains { $0.keyEquivalent == "q" })
    }

    func test台帳が届く前は骨組みだけ() throws {
        let menu = AppDelegate().buildMenu()
        XCTAssertEqual(menu.items.map(\.title), ["mygarden", "編集", "ウインドウ"])
    }

    func test変えたキーはこのMacの設定に残る() throws {
        let name = "mygarden.test.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        let prefs = Prefs(defaults: defaults)
        XCTAssertEqual(prefs.keyOverrides, [:])
        prefs.keyOverrides = ["graph": ["cmd+e"], "pin": []]
        XCTAssertEqual(Prefs(defaults: defaults).keyOverrides, ["graph": ["cmd+e"], "pin": []])
    }
}
