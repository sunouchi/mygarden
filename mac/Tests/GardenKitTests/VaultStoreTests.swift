// 保管庫の読み書きの試験。保管庫の外に出ないこと、ほかで書き換えられたら上書きしないことを確かめる。

import XCTest
@testable import GardenKit

final class VaultStoreTests: XCTestCase {
    var dir: URL!
    var store: VaultStore!

    override func setUpWithError() throws {
        dir = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("mygarden-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir.appendingPathComponent("vault"), withIntermediateDirectories: true)
        try Data("外のファイル".utf8).write(to: dir.appendingPathComponent("outside.md"))
        store = VaultStore(root: dir.appendingPathComponent("vault"))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: dir)
    }

    func test保管庫の外と点で始まる場所は断る() throws {
        for bad in ["../outside.md", "a/../../outside.md", "/etc/passwd", ".obsidian/app.json", "a/.git/config", "", "a//b.md", "a\\b.md"] {
            XCTAssertThrowsError(try store.resolve(bad), bad)
        }
        XCTAssertNoThrow(try store.resolve("images/写真 1.png"))
        // 保管庫の中から、外を指すリンクも断る
        try FileManager.default.createSymbolicLink(at: store.root.appendingPathComponent("link"), withDestinationURL: dir)
        XCTAssertThrowsError(try store.resolve("link/outside.md"))
        XCTAssertThrowsError(try store.gardenFile("../config.json"))
        XCTAssertNoThrow(try store.gardenFile("config.json"))
    }

    func test書いて読んで一覧に出る() throws {
        try store.create("ノート.md", text: "本文")
        try store.writeBinary("images/a.png", data: Data([1, 2, 3]))
        try store.writeGardenFile("config.json", text: "{}")
        XCTAssertEqual(try store.read("ノート.md")["text"] as? String, "本文")
        XCTAssertEqual(try store.readBinary("images/a.png"), Data([1, 2, 3]))
        let paths = Set(store.list().compactMap { $0["path"] as? String })
        // 点で始まる置き場（.mygarden）は、一覧に出ない
        XCTAssertEqual(paths, ["ノート.md", "images/a.png"])
        XCTAssertThrowsError(try store.create("ノート.md", text: "もう一度")) { XCTAssertEqual(($0 as? BridgeError)?.code, "exists") }
    }

    func testリンクの挟まった場所でも一覧が出て中のリンクはたどらない() throws {
        try store.create("a.md", text: "1")
        // 保管庫そのものを、リンク越しに開く
        let alias = dir.appendingPathComponent("alias")
        try FileManager.default.createSymbolicLink(at: alias, withDestinationURL: store.root)
        let viaLink = VaultStore(root: alias)
        XCTAssertEqual(viaLink.list().compactMap { $0["path"] as? String }, ["a.md"])
        XCTAssertEqual(try viaLink.read("a.md")["text"] as? String, "1")
        // 保管庫の中から外を指すリンクは、一覧に出さない
        try FileManager.default.createSymbolicLink(at: store.root.appendingPathComponent("out"), withDestinationURL: dir)
        XCTAssertEqual(store.list().compactMap { $0["path"] as? String }, ["a.md"])
    }

    func testほかで書き換えられたら上書きしない() throws {
        let first = try store.create("a.md", text: "1")
        let second = try store.write("a.md", text: "2", baseMtime: first)
        // 別のアプリが書き換えた
        Thread.sleep(forTimeInterval: 0.02)
        try Data("よそで書いた".utf8).write(to: store.root.appendingPathComponent("a.md"))
        XCTAssertThrowsError(try store.write("a.md", text: "3", baseMtime: second)) { XCTAssertEqual(($0 as? BridgeError)?.code, "conflict") }
        XCTAssertEqual(try store.read("a.md")["text"] as? String, "よそで書いた")
    }

    func test名前を変える() throws {
        try store.create("a.md", text: "1")
        try store.create("b.md", text: "2")
        XCTAssertThrowsError(try store.rename(from: "a.md", to: "b.md")) { XCTAssertEqual(($0 as? BridgeError)?.code, "exists") }
        try store.rename(from: "a.md", to: "c.md")
        XCTAssertEqual(try store.read("c.md")["text"] as? String, "1")
        // 大文字と小文字だけの違いでも、変えられる
        try store.rename(from: "c.md", to: "C.md")
        XCTAssertTrue(store.list().contains { $0["path"] as? String == "C.md" })
    }
}
