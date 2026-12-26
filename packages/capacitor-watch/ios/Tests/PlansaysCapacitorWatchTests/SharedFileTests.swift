import XCTest
@testable import PlansaysCapacitorWatch

final class SharedFileTests: XCTestCase {
    private var root: URL!
    private var caches: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        caches = root.appendingPathComponent("caches", isDirectory: true)
        try FileManager.default.createDirectory(at: caches, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: root)
    }

    private func write(_ relative: String, in base: URL? = nil) throws -> URL {
        let url = (base ?? caches).appendingPathComponent(relative)
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("{}".utf8).write(to: url)
        return url
    }

    func testAcceptsAnExistingFileInCaches() throws {
        let file = try write("plansays-export/plansays.json")
        let shared = try XCTUnwrap(sharedFile(file.absoluteString, in: caches))
        XCTAssertEqual(shared.lastPathComponent, "plansays.json")
        XCTAssertNotNil(sharedFile(file.path, in: caches))
    }

    func testAcceptsAFileWhenCachesIsReachedThroughALink() throws {
        let file = try write("a.json")
        let link = root.appendingPathComponent("link")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: caches)
        XCTAssertNotNil(sharedFile(file.absoluteString, in: link))
        XCTAssertNotNil(sharedFile(link.appendingPathComponent("a.json").absoluteString, in: caches))
    }

    func testRefusesAMissingFile() {
        XCTAssertNil(sharedFile(caches.appendingPathComponent("nope.json").absoluteString, in: caches))
    }

    func testRefusesAFolder() throws {
        let folder = caches.appendingPathComponent("plansays-export", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        XCTAssertNil(sharedFile(folder.absoluteString, in: caches))
    }

    func testRefusesAPathThatClimbsOutOfCaches() throws {
        _ = try write("outside.json", in: root)
        let climbing = caches.path + "/../outside.json"
        XCTAssertNil(sharedFile(climbing, in: caches))
        XCTAssertNil(sharedFile("file://" + climbing, in: caches))
    }

    func testRefusesASiblingFolderWithTheSamePrefix() throws {
        let other = root.appendingPathComponent("caches-other", isDirectory: true)
        let file = try write("a.json", in: other)
        XCTAssertNil(sharedFile(file.absoluteString, in: caches))
    }

    func testRefusesALinkThatPointsOutsideCaches() throws {
        let outside = try write("secret.json", in: root)
        let link = caches.appendingPathComponent("link.json")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: outside)
        XCTAssertNil(sharedFile(link.absoluteString, in: caches))
    }

    func testRefusesAnyOtherScheme() {
        XCTAssertNil(sharedFile("https://example.com/a.json", in: caches))
    }
}
