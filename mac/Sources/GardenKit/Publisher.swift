// 公開するサイトを、フォルダに書き出す。持ち主が「公開する」を押したときだけ、公開のコマンドを走らせる。

import Foundation

final class Publisher {
    private let base: URL
    private var staging: URL?
    private var written: [String] = []

    init(base: URL) {
        self.base = base
    }

    private func key(_ vault: String) -> String {
        var h: UInt64 = 1469598103934665603
        for b in vault.utf8 { h = (h ^ UInt64(b)) &* 1099511628211 }
        return String(h, radix: 36)
    }

    func begin(vault: String) throws {
        let dir = base.appendingPathComponent(key(vault)).appendingPathComponent("site")
        try? FileManager.default.removeItem(at: dir)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        staging = dir
        written = []
    }

    private func safe(_ rel: String) throws -> [String] {
        let parts = rel.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard !rel.isEmpty, !rel.contains("\0"), !rel.contains("\\"), !parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." || $0.hasPrefix(".") }) else {
            throw BridgeError("bad_path", "書き出す場所が正しくない: \(rel)")
        }
        return parts
    }

    func write(_ rel: String, data: Data) throws {
        guard let staging else { throw BridgeError("publish", "書き出しを、まだ始めていない") }
        var url = staging
        for p in try safe(rel) { url.appendPathComponent(p) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url, options: .atomic)
        written.append(rel)
    }

    /// 書き出しを終える。deploy が真なら、設定に従って公開のコマンドを走らせる
    func finish(vault: String, deploy: Bool, settings: [String: Any]) -> [String: Any] {
        guard let staging else { return ["ok": false, "message": "書き出しを、まだ始めていない"] }
        let kind = settings["kind"] as? String ?? "folder"
        var log = ""
        var outDir = staging

        if kind == "folder", let folder = (settings["folder"] as? String)?.trimmingCharacters(in: .whitespaces), !folder.isEmpty {
            // 持ち主が選んだフォルダへ写す。消すのは、前にこのアプリが書いたファイルだけ
            let dest = URL(fileURLWithPath: (folder as NSString).expandingTildeInPath)
            // 保管庫の中や、保管庫を包む場所には書き出さない（ノートと混ざるため）
            let a = realPath(dest.path), b = realPath(vault)
            if a == b || a.hasPrefix(b + "/") || b.hasPrefix(a + "/") {
                return ["ok": false, "outDir": staging.path, "message": "書き出す先は、保管庫の外にしてください"]
            }
            let listFile = base.appendingPathComponent(key(vault)).appendingPathComponent("files-\(key(dest.path)).json")
            do {
                try FileManager.default.createDirectory(at: dest, withIntermediateDirectories: true)
                let before = (try? JSONSerialization.jsonObject(with: Data(contentsOf: listFile)) as? [String]) ?? []
                let now = Set(written)
                for rel in before where !now.contains(rel) {
                    if let parts = try? safe(rel) { try? FileManager.default.removeItem(at: parts.reduce(dest) { $0.appendingPathComponent($1) }) }
                }
                for rel in written {
                    let parts = try safe(rel)
                    let from = parts.reduce(staging) { $0.appendingPathComponent($1) }
                    let to = parts.reduce(dest) { $0.appendingPathComponent($1) }
                    try FileManager.default.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try Data(contentsOf: from).write(to: to, options: .atomic)
                }
                try JSONSerialization.data(withJSONObject: written).write(to: listFile, options: .atomic)
                outDir = dest
            } catch {
                return ["ok": false, "outDir": staging.path, "message": "フォルダへ写せなかった: \(error.localizedDescription)"]
            }
        }
        guard deploy, kind != "folder" else { return ["ok": true, "outDir": outDir.path, "log": log] }

        var command: String
        var env = ProcessInfo.processInfo.environment
        env["MYGARDEN_OUT"] = staging.path
        if kind == "cloudflare-pages" {
            let project = (settings["project"] as? String ?? "").trimmingCharacters(in: .whitespaces)
            guard project.range(of: "^[a-z0-9][a-z0-9-]{0,62}$", options: .regularExpression) != nil else {
                return ["ok": false, "outDir": staging.path, "message": "Cloudflare Pages のプロジェクト名が、設定に無い（または、書き方が正しくない）"]
            }
            env["MYGARDEN_PROJECT"] = project
            command = "npx --yes wrangler pages deploy \"$MYGARDEN_OUT\" --project-name \"$MYGARDEN_PROJECT\" --commit-dirty=true"
            if let branch = (settings["branch"] as? String)?.trimmingCharacters(in: .whitespaces), branch.range(of: "^[A-Za-z0-9._/-]{1,80}$", options: .regularExpression) != nil {
                env["MYGARDEN_BRANCH"] = branch
                command += " --branch \"$MYGARDEN_BRANCH\""
            }
        } else if kind == "command" {
            let c = (settings["command"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !c.isEmpty else { return ["ok": false, "outDir": staging.path, "message": "公開のコマンドが、設定に無い"] }
            command = c.replacingOccurrences(of: "{out}", with: "\"$MYGARDEN_OUT\"")
        } else {
            return ["ok": false, "outDir": staging.path, "message": "公開のしかたが分からない: \(kind)"]
        }
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let extra = ["\(home)/.local/bin", "\(home)/.local/share/mise/shims", "\(home)/.volta/bin", "/opt/homebrew/bin", "/usr/local/bin"]
        env["PATH"] = (extra + [env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"]).joined(separator: ":")

        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/zsh")
        p.arguments = ["-lc", command]
        p.environment = env
        p.currentDirectoryURL = staging
        let pipe = Pipe()
        p.standardOutput = pipe
        p.standardError = pipe
        p.standardInput = FileHandle.nullDevice
        do {
            try p.run()
        } catch {
            return ["ok": false, "outDir": staging.path, "message": "公開のコマンドを動かせなかった: \(error.localizedDescription)"]
        }
        // 10 分たっても終わらなければ、止める
        let killer = DispatchWorkItem { if p.isRunning { p.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + 600, execute: killer)
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        p.waitUntilExit()
        killer.cancel()
        log = String(decoding: data.suffix(200_000), as: UTF8.self)
        let ok = p.terminationStatus == 0
        var out: [String: Any] = ["ok": ok, "outDir": staging.path, "log": log]
        if !ok { out["message"] = "公開のコマンドが、失敗して終わった（終了の番号 \(p.terminationStatus)）" }
        return out
    }

    /// 書き出した先かどうか（Finder で見せてよい場所か）
    func owns(_ path: String) -> Bool {
        path.hasPrefix(base.path + "/")
    }
}
