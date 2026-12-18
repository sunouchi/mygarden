// この Mac だけの設定（どの保管庫を開くか、公開のしかた、Claude に読ませるフォルダ）。
// 保管庫の中には置かない。保管庫を開いただけで、よそから来た設定が働かないようにするため。

import Foundation

public final class Prefs {
    private let defaults: UserDefaults

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    public var vaultPath: String? {
        get { defaults.string(forKey: "vaultPath") }
        set { defaults.set(newValue, forKey: "vaultPath") }
    }

    public var paneWidth: Double {
        get { max(320, defaults.double(forKey: "paneWidth") == 0 ? 420 : defaults.double(forKey: "paneWidth")) }
        set { defaults.set(newValue, forKey: "paneWidth") }
    }

    /// キーの割り当てのうち、この Mac で変えた分（操作の名前 → キーの並び）。保管庫が変わっても同じ
    public var keyOverrides: [String: [String]] {
        get { (defaults.dictionary(forKey: "keys") as? [String: [String]]) ?? [:] }
        set { defaults.set(newValue, forKey: "keys") }
    }

    /// 保管庫ごとの設定
    public func get(for vault: String) -> [String: Any] {
        guard let data = defaults.data(forKey: "prefs." + vault), let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return obj
    }

    public func set(_ value: [String: Any], for vault: String) {
        guard JSONSerialization.isValidJSONObject(value), let data = try? JSONSerialization.data(withJSONObject: value) else { return }
        defaults.set(data, forKey: "prefs." + vault)
    }
}
