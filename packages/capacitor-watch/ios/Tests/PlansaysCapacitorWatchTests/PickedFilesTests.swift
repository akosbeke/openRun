import XCTest
@testable import PlansaysCapacitorWatch

final class PickedFilesTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        if FileManager.default.fileExists(atPath: directory.path) {
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
            try FileManager.default.removeItem(at: directory)
        }
    }

    private func write(_ relative: String) throws {
        let url = directory.appendingPathComponent(relative)
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("{}".utf8).write(to: url)
    }

    private func names() throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: directory.path).sorted()
    }

    func testRemovesEveryPickedFileAndNothingElse() throws {
        try write("WKFileUploadPanel-a/plansays-restore.json")
        try write("WKFileUploadPanel-b/plansays.json")
        try write("WebKit/cache")
        try write("my-WKFileUploadPanel/kept.json")
        try removePickedFiles(in: directory)
        XCTAssertEqual(try names(), ["WebKit", "my-WKFileUploadPanel"])
    }

    func testDoesNothingWithoutPickedFiles() throws {
        try write("WebKit/cache")
        try removePickedFiles(in: directory)
        XCTAssertEqual(try names(), ["WebKit"])
    }

    func testDoesNothingWhenTheDirectoryIsMissing() throws {
        try FileManager.default.removeItem(at: directory)
        XCTAssertNoThrow(try removePickedFiles(in: directory))
    }

    func testThrowsWhenAFileCannotBeRemoved() throws {
        try write("WKFileUploadPanel-a/plansays.json")
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: directory.path)
        XCTAssertThrowsError(try removePickedFiles(in: directory))
    }
}
