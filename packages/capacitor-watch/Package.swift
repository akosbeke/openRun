// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "PlansaysCapacitorWatch",
    platforms: [.iOS("18.0")],
    products: [
        .library(
            name: "PlansaysCapacitorWatch",
            targets: ["PlansaysCapacitorWatch"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../app/ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        .target(
            name: "PlansaysCapacitorWatch",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/PlansaysCapacitorWatch"),
        .testTarget(
            name: "PlansaysCapacitorWatchTests",
            dependencies: ["PlansaysCapacitorWatch"],
            path: "ios/Tests/PlansaysCapacitorWatchTests")
    ]
)
