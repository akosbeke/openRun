import Foundation

// WebKit keeps a copy of every file picked in the web view, here a restored export, in a folder of
// its own in the temporary directory. Its other folders there stay.
func removePickedFiles(in directory: URL) throws {
    guard FileManager.default.fileExists(atPath: directory.path) else { return }
    for name in try FileManager.default.contentsOfDirectory(atPath: directory.path)
    where name.hasPrefix("WKFileUploadPanel") {
        try FileManager.default.removeItem(at: directory.appendingPathComponent(name))
    }
}
