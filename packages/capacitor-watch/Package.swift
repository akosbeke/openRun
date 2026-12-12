// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "OpenrunCapacitorWatch",
    platforms: [.iOS("18.0")],
    products: [
        .library(
            name: "OpenrunCapacitorWatch",
            targets: ["OpenrunCapacitorWatch"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor.git", from: "9.2.0")
    ],
    targets: [
        .target(
            name: "OpenrunCapacitorWatch",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor")
            ],
            path: "ios/Sources/OpenrunCapacitorWatch"),
        .testTarget(
            name: "OpenrunCapacitorWatchTests",
            dependencies: ["OpenrunCapacitorWatch"],
            path: "ios/Tests/OpenrunCapacitorWatchTests")
    ]
)
