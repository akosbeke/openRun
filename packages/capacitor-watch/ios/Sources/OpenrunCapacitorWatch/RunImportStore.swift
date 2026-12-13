import Foundation

let importKeepDays = 14

// Run import bookkeeping kept natively: the on/off switch and the workouts the web app handled,
// each with its end date so it can be dropped once outside the import window.
final class RunImportStore {
    private struct State: Codable {
        var enabled = true
        var handled: [String: Date] = [:]
    }

    // Not Library/openrun: the web app loads every file in that folder as its own storage.
    static let shared = RunImportStore(
        directory: FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("openrun-native", isDirectory: true))

    let file: URL
    private let lock = NSLock()

    init(directory: URL) {
        file = directory.appendingPathComponent("run-import.json")
    }

    func enabled() throws -> Bool {
        try lock.withLock { try read().enabled }
    }

    func setEnabled(_ enabled: Bool) throws {
        try lock.withLock {
            var state = try read()
            state.enabled = enabled
            try write(state)
        }
    }

    func handledIds() throws -> Set<String> {
        try lock.withLock { Set(try read().handled.keys) }
    }

    func markHandled(_ ended: [String: Date], now: Date = Date()) throws {
        let cutoff = now.addingTimeInterval(-Double(importKeepDays) * 24 * 60 * 60)
        try lock.withLock {
            var state = try read()
            state.handled.merge(ended) { _, new in new }
            state.handled = state.handled.filter { $0.value >= cutoff }
            try write(state)
        }
    }

    private func read() throws -> State {
        guard FileManager.default.fileExists(atPath: file.path) else { return State() }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try decoder.decode(State.self, from: Data(contentsOf: file))
    }

    private func write(_ state: State) throws {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try encoder.encode(state).write(to: file, options: .atomic)
    }
}
