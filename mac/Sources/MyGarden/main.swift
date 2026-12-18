// mygarden（Mac）の入口。

import AppKit
import GardenKit

// 窓を出さずに、入れたアプリの中身がそろっているかを確かめる
//   /Applications/MyGarden.app/Contents/MacOS/MyGarden --self-check
if CommandLine.arguments.contains("--self-check") {
    let result = GardenCore.bundled().selfCheck()
    for line in result.lines { print(line) }
    print(result.ok ? "そろっている" : "足りないものがある")
    exit(result.ok ? 0 : 1)
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
