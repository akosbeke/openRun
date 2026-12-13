import Foundation

let importKeepDays = 14

// Run import bookkeeping kept natively: the on/off switch, the workouts the web app handled,
// each with its end date so it can be dropped once outside the import window, and the
// HealthKit anchor up to which the app has removed deleted workouts.
final class RunImportStore {
    private struct State: Codable {
        var enabled = true
        var handled: [String: Date] = [:]
        // Set when a broken file was replaced: workouts that ended earlier count as handled.
        var handledBefore: Date?
        var deletionAnchor: Data?
    }

    let file: URL
    private let corruptFile: URL
    private let now: () -> Date
    private let onRecover: (Date) -> Void
    private let writeData: (Data, URL) throws -> Void
    private let lock = NSLock()
    private var recovered: Date?

    init(
        directory: URL, now: @escaping () -> Date = Date.init, onRecover: @escaping (Date) -> Void = { _ in },
        writeData: @escaping (Data, URL) throws -> Void = { try $0.write(to: $1, options: .atomic) }
    ) {
        file = directory.appendingPathComponent("run-import.json")
        corruptFile = directory.appendingPathComponent("run-import.corrupt.json")
        self.now = now
        self.onRecover = onRecover
        self.writeData = writeData
    }

    func enabled() throws -> Bool {
        try locked { try read().enabled }
    }

    func setEnabled(_ enabled: Bool) throws {
        try locked {
            var state = try read()
            state.enabled = enabled
            try write(state)
        }
    }

    func handledIds() throws -> Set<String> {
        try locked { Set(try read().handled.keys) }
    }

    func handledBefore() throws -> Date? {
        try locked { try read().handledBefore }
    }

    func deletionAnchor() throws -> Data? {
        try locked { try read().deletionAnchor }
    }

    func setDeletionAnchor(_ anchor: Data) throws {
        try locked {
            var state = try read()
            state.deletionAnchor = anchor
            try write(state)
        }
    }

    func markHandled(_ ended: [String: Date], now: Date = Date()) throws {
        let cutoff = now.addingTimeInterval(-Double(importKeepDays) * 24 * 60 * 60)
        try locked {
            var state = try read()
            state.handled.merge(ended) { _, new in new }
            state.handled = state.handled.filter { $0.value >= cutoff }
            try write(state)
        }
    }

    // onRecover runs after the lock is released, so it may use the store.
    private func locked<T>(_ body: () throws -> T) throws -> T {
        lock.lock()
        let result = Result { try body() }
        let recovery = recovered
        recovered = nil
        lock.unlock()
        if let recovery { onRecover(recovery) }
        return try result.get()
    }

    private func read() throws -> State {
        guard FileManager.default.fileExists(atPath: file.path) else { return State() }
        let data = try Data(contentsOf: file)
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        do {
            return try decoder.decode(State.self, from: data)
        } catch is DecodingError {
            return try recover()
        }
    }

    private func recover() throws -> State {
        if FileManager.default.fileExists(atPath: corruptFile.path) {
            try FileManager.default.removeItem(at: corruptFile)
        }
        // Copied, not moved: if the write below fails, the broken file stays and the next read retries.
        try FileManager.default.copyItem(at: file, to: corruptFile)
        let at = now()
        let state = State(enabled: true, handled: [:], handledBefore: at)
        try write(state)
        recovered = at
        return state
    }

    private func write(_ state: State) throws {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try writeData(encoder.encode(state), file)
    }
}
