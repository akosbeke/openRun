import Foundation

// The file a share may hand out: an existing regular file inside `caches`, once links are resolved
// (on iOS /var is a link to /private/var, and a link inside caches must not lead outside it)
func sharedFile(_ path: String, in caches: URL) -> URL? {
    let url: URL
    if path.contains("://") {
        guard let parsed = URL(string: path), parsed.isFileURL else { return nil }
        url = parsed
    } else {
        url = URL(fileURLWithPath: path)
    }
    let file = url.resolvingSymlinksInPath().standardizedFileURL
    let folder = caches.resolvingSymlinksInPath().standardizedFileURL
    guard file.path.hasPrefix(folder.path + "/"),
          (try? file.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true
    else { return nil }
    return file
}
