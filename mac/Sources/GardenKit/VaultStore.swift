// 保管庫（ノートを入れたフォルダ）のファイルを読み書きする。
// 画面からは、保管庫の中の場所（例: `images/a.png`）だけを受け取り、保管庫の外には触れない。

import Foundation

public struct BridgeError: Error {
    public let code: String
    public let message: String
    public init(_ code: String, _ message: String) {
        self.code = code
        self.message = message
    }
}

/// リンクをすべてたどった、実際の場所。まだ無い場所は、ある所までをたどる
public func realPath(_ path: String) -> String {
    if let p = realpath(path, nil) {
        defer { free(p) }
        return String(cString: p)
    }
    let url = URL(fileURLWithPath: path)
    let parent = url.deletingLastPathComponent().path
    if parent == path || parent.isEmpty { return path }
    return realPath(parent) + "/" + url.lastPathComponent
}

public struct FileInfo {
    public let size: Int
    /// 書き換えた時刻（ミリ秒）
    public let mtime: Double
    /// 作った時刻（ミリ秒）
    public let ctime: Double
    public let isDirectory: Bool
    public let inode: UInt64
}

public final class VaultStore {
    public let root: URL

    public init(root: URL) {
        self.root = root.standardizedFileURL
    }

    public var name: String { root.lastPathComponent }

    public static func info(_ url: URL) -> FileInfo? {
        var st = stat()
        guard stat(url.path, &st) == 0 else { return nil }
        let m = Double(st.st_mtimespec.tv_sec) * 1000 + Double(st.st_mtimespec.tv_nsec) / 1_000_000
        let b = Double(st.st_birthtimespec.tv_sec) * 1000 + Double(st.st_birthtimespec.tv_nsec) / 1_000_000
        return FileInfo(size: Int(st.st_size), mtime: m, ctime: b > 0 ? b : m, isDirectory: (st.st_mode & S_IFMT) == S_IFDIR, inode: UInt64(st.st_ino))
    }

    /// 保管庫の中の場所を、実際の場所にする。保管庫の外・点で始まる名前は断る
    public func resolve(_ rel: String) throws -> URL {
        guard !rel.isEmpty, !rel.contains("\0"), !rel.contains("\\") else { throw BridgeError("bad_path", "場所の書き方が正しくない") }
        let parts = rel.split(separator: "/", omittingEmptySubsequences: false)
        for p in parts where p.isEmpty || p == "." || p == ".." || p.hasPrefix(".") {
            throw BridgeError("bad_path", "その場所は使えない: \(rel)")
        }
        var url = root
        for p in parts { url.appendPathComponent(String(p)) }
        // リンクをたどった先が、保管庫の外に出ないこと
        let real = realPath(url.path)
        let base = realPath(root.path)
        guard real == base || real.hasPrefix(base + "/") else { throw BridgeError("bad_path", "保管庫の外は使えない") }
        return url
    }

    /// 保管庫の中のファイルを、すべて挙げる（点で始まるフォルダとファイルは除く。リンクはたどらない）
    public func list() -> [[String: Any]] {
        var out: [[String: Any]] = []
        func walk(_ dir: URL, _ prefix: String, _ depth: Int) {
            guard depth < 40, let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path) else { return }
            for name in names where !name.hasPrefix(".") {
                let url = dir.appendingPathComponent(name)
                var st = stat()
                guard lstat(url.path, &st) == 0 else { continue }
                let kind = st.st_mode & S_IFMT
                let rel = prefix.isEmpty ? name : prefix + "/" + name
                if kind == S_IFDIR {
                    walk(url, rel, depth + 1)
                } else if kind == S_IFREG, let info = Self.info(url) {
                    out.append(["path": rel, "size": info.size, "mtime": info.mtime, "ctime": info.ctime])
                }
            }
        }
        walk(root, "", 0)
        return out
    }

    public func read(_ rel: String) throws -> [String: Any] {
        let url = try resolve(rel)
        guard let data = FileManager.default.contents(atPath: url.path), let st = Self.info(url) else { throw BridgeError("not_found", "ファイルが見つからない: \(rel)") }
        guard let text = String(data: data, encoding: .utf8) else { throw BridgeError("encoding", "UTF-8 ではないので読めない: \(rel)") }
        return ["path": rel, "text": text, "mtime": st.mtime, "ctime": st.ctime, "size": st.size]
    }

    /// 書き込む。baseMtime を渡すと、そのあとでほかの場所から書き換えられていたら、書かずに断る
    @discardableResult
    public func write(_ rel: String, text: String, baseMtime: Double? = nil) throws -> Double {
        let url = try resolve(rel)
        if let base = baseMtime, base > 0 {
            guard let st = Self.info(url), abs(st.mtime - base) <= 2 else { throw BridgeError("conflict", "ほかの場所で書き換えられている") }
        }
        return try put(url, Data(text.utf8))
    }

    @discardableResult
    public func create(_ rel: String, text: String) throws -> Double {
        let url = try resolve(rel)
        if FileManager.default.fileExists(atPath: url.path) { throw BridgeError("exists", "同じ名前のファイルが、もうある") }
        return try put(url, Data(text.utf8))
    }

    @discardableResult
    public func rename(from: String, to: String) throws -> Double {
        let a = try resolve(from)
        let b = try resolve(to)
        guard let sa = Self.info(a) else { throw BridgeError("not_found", "ファイルが見つからない: \(from)") }
        if let sb = Self.info(b), sb.inode != sa.inode { throw BridgeError("exists", "同じ名前のファイルが、もうある") }
        try FileManager.default.createDirectory(at: b.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard Foundation.rename(a.path, b.path) == 0 else { throw BridgeError("io", "名前を変えられなかった") }
        return Self.info(b)?.mtime ?? 0
    }

    /// Finder のごみ箱へ入れる
    public func trash(_ rel: String) throws {
        let url = try resolve(rel)
        try FileManager.default.trashItem(at: url, resultingItemURL: nil)
    }

    @discardableResult
    public func writeBinary(_ rel: String, data: Data) throws -> Double {
        try put(try resolve(rel), data)
    }

    public func readBinary(_ rel: String) throws -> Data {
        let url = try resolve(rel)
        guard let data = FileManager.default.contents(atPath: url.path) else { throw BridgeError("not_found", "ファイルが見つからない: \(rel)") }
        return data
    }

    /// 保管庫の中の、アプリの設定の置き場（`.mygarden/`）のファイル
    public func gardenFile(_ name: String) throws -> URL {
        guard name.range(of: "^[A-Za-z0-9][A-Za-z0-9._-]*$", options: .regularExpression) != nil else { throw BridgeError("bad_path", "名前が正しくない") }
        return root.appendingPathComponent(".mygarden").appendingPathComponent(name)
    }

    public func readGardenFile(_ name: String) throws -> String? {
        guard let data = FileManager.default.contents(atPath: try gardenFile(name).path) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    public func writeGardenFile(_ name: String, text: String) throws {
        _ = try put(try gardenFile(name), Data(text.utf8))
    }

    private func put(_ url: URL, _ data: Data) throws -> Double {
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: url, options: .atomic)
        } catch {
            throw BridgeError("io", "書き込めなかった: \(error.localizedDescription)")
        }
        return Self.info(url)?.mtime ?? 0
    }
}
