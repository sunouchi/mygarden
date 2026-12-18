// swift-tools-version: 5.9
// mygarden の Mac のアプリ。殻は Swift、中身は web/ の画面。

import PackageDescription

let package = Package(
    name: "MyGarden",
    platforms: [.macOS(.v13)],
    targets: [
        .target(name: "GardenKit", path: "mac/Sources/GardenKit"),
        .executableTarget(name: "MyGarden", dependencies: ["GardenKit"], path: "mac/Sources/MyGarden"),
        .executableTarget(name: "GardenSnapshot", dependencies: ["GardenKit"], path: "mac/Sources/GardenSnapshot"),
        .testTarget(name: "GardenKitTests", dependencies: ["GardenKit"], path: "mac/Tests/GardenKitTests"),
    ]
)
