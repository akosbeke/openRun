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
        .package(name: "capacitor-ios", path: "../app/ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        .target(
            name: "OpenrunCapacitorWatch",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/OpenrunCapacitorWatch"),
        .testTarget(
            name: "OpenrunCapacitorWatchTests",
            dependencies: ["OpenrunCapacitorWatch"],
            path: "ios/Tests/OpenrunCapacitorWatchTests")
    ]
)
