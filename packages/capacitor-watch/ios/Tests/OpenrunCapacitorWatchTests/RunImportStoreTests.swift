import XCTest
@testable import OpenrunCapacitorWatch

private let day: TimeInterval = 24 * 60 * 60
private let t0 = Date(timeIntervalSince1970: 1_000_000_000)

final class RunImportStoreTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    }

    override func tearDownWithError() throws {
        if FileManager.default.fileExists(atPath: directory.path) {
            try FileManager.default.removeItem(at: directory)
        }
    }

    func testPrunesHandledIdsOlderThan14Days() throws {
        let store = RunImportStore(directory: directory)
        try store.markHandled(["old": t0.addingTimeInterval(-10 * day), "recent": t0.addingTimeInterval(-1 * day)], now: t0)
        try store.markHandled(["new": t0.addingTimeInterval(5 * day)], now: t0.addingTimeInterval(5 * day))
        XCTAssertEqual(try RunImportStore(directory: directory).handledIds(), ["recent", "new"])
    }

    func testPersistsEnabledFlag() throws {
        XCTAssertTrue(try RunImportStore(directory: directory).enabled())
        try RunImportStore(directory: directory).setEnabled(false)
        XCTAssertFalse(try RunImportStore(directory: directory).enabled())
    }

    func testKeepsHandledIdsWhenTheFlagChanges() throws {
        let store = RunImportStore(directory: directory)
        try store.markHandled(["a": t0], now: t0)
        try store.setEnabled(false)
        XCTAssertEqual(try store.handledIds(), ["a"])
    }

    func testSharedStoreLivesOutsideTheWebStorageFolder() {
        let path = RunImportStore.shared.file.path
        XCTAssertTrue(path.hasSuffix("/Library/openrun-native/run-import.json"), path)
    }
}
