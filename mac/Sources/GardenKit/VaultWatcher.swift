// 保管庫のフォルダを見張る。ほかのアプリや端末（iCloud）がノートを書き換えたら、画面に知らせる。

import CoreServices
import Foundation

public final class VaultWatcher {
    private var stream: FSEventStreamRef?
    private let root: String
    private let queue = DispatchQueue(label: "mygarden.watch")
    /// 変わったファイルの、保管庫の中の場所。nil は「全体を読み直す」
    private let onChange: ([String]?) -> Void

    public init(root: URL, onChange: @escaping ([String]?) -> Void) {
        // 見張りが知らせてくるのは実際の場所なので、こちらも実際の場所で比べる
        self.root = realPath(root.path)
        self.onChange = onChange
    }

    deinit { stop() }

    public func start() {
        guard stream == nil else { return }
        var context = FSEventStreamContext(version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil, copyDescription: nil)
        let callback: FSEventStreamCallback = { _, info, count, paths, flags, _ in
            guard let info else { return }
            let me = Unmanaged<VaultWatcher>.fromOpaque(info).takeUnretainedValue()
            let list = (unsafeBitCast(paths, to: NSArray.self) as? [String]) ?? []
            var full = false
            for i in 0..<count {
                let f = Int(flags[i])
                if f & (kFSEventStreamEventFlagMustScanSubDirs | kFSEventStreamEventFlagRootChanged) != 0 { full = true }
                if f & kFSEventStreamEventFlagItemIsDir != 0, f & (kFSEventStreamEventFlagItemRenamed | kFSEventStreamEventFlagItemRemoved) != 0 { full = true }
            }
            me.handle(list, full: full)
        }
        let flags = UInt32(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagUseCFTypes | kFSEventStreamCreateFlagNoDefer)
        guard let s = FSEventStreamCreate(nil, callback, &context, [root] as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.25, flags) else { return }
        stream = s
        FSEventStreamSetDispatchQueue(s, queue)
        FSEventStreamStart(s)
    }

    public func stop() {
        guard let s = stream else { return }
        FSEventStreamStop(s)
        FSEventStreamInvalidate(s)
        FSEventStreamRelease(s)
        stream = nil
    }

    private func handle(_ paths: [String], full: Bool) {
        if full { return onChange(nil) }
        var seen = Set<String>()
        var out: [String] = []
        for p in paths {
            guard p.hasPrefix(root + "/") else { continue }
            let rel = String(p.dropFirst(root.count + 1))
            if rel.split(separator: "/").contains(where: { $0.hasPrefix(".") }) { continue }
            if seen.insert(rel).inserted { out.append(rel) }
        }
        if !out.isEmpty { onChange(out) }
    }
}
