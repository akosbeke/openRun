import Foundation

let importKeepDays = 14

// What a reset left to ask again: no (nothing), readBack (the Watch and Health permission only),
// all (past runs for Progress too). While it is above no, nothing reads Health.
enum AskAgain: String, Codable { case no, readBack, all }

// What status reports from the iOS answers: Health looks unasked until it is allowed again.
func askedStatus(_ level: AskAgain, readBack: Bool, history: Bool) -> (asked: Bool, historyAsked: Bool) {
    (readBack && level == .no, history && level != .all)
}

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
        // nil, from a record written before resets existed, reads as no.
        var askAgain: AskAgain?
        // Set by a reset: the plans of workouts that started earlier are deleted.
        var resetAt: Date?
    }

    let file: URL
    private let oldDirectory: URL?
    private let corruptFile: URL
    private let now: () -> Date
    private let onRecover: (Date) -> Void
    private let writeData: (Data, URL) throws -> Void
    private let lock = NSLock()
    private var recovered: Date?

    init(
        directory: URL, oldDirectory: URL? = nil, now: @escaping () -> Date = Date.init,
        onRecover: @escaping (Date) -> Void = { _ in },
        writeData: @escaping (Data, URL) throws -> Void = { try $0.write(to: $1, options: .atomic) }
    ) {
        file = directory.appendingPathComponent("run-import.json")
        corruptFile = directory.appendingPathComponent("run-import.corrupt.json")
        self.oldDirectory = oldDirectory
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

    func askAgain() throws -> AskAgain {
        try locked { try read().askAgain ?? .no }
    }

    // Only while the import is on and Health was asked for this install, so it shows no prompt.
    func birthDateReadable() throws -> Bool {
        try locked {
            let state = try read()
            return state.enabled && (state.askAgain ?? .no) == .no
        }
    }

    // The broken record is not read, so nothing of it is reported or kept.
    func reset() throws {
        try locked {
            try write(State(askAgain: .all, resetAt: now()))
            if FileManager.default.fileExists(atPath: corruptFile.path) {
                try FileManager.default.removeItem(at: corruptFile)
            }
            if let oldDirectory, FileManager.default.fileExists(atPath: oldDirectory.path) {
                try FileManager.default.removeItem(at: oldDirectory)
            }
        }
    }

    // Allowing past runs for Progress lifts the level for past runs only.
    func historyAllowed() throws {
        try locked {
            var state = try read()
            guard state.askAgain == .all else { return }
            state.askAgain = .readBack
            try write(state)
        }
    }

    func readBackAllowed() throws {
        try locked {
            var state = try read()
            guard let level = state.askAgain, level != .no else { return }
            state.askAgain = .no
            try write(state)
        }
    }

    func handledIds() throws -> Set<String> {
        try locked { Set(try read().handled.keys) }
    }

    func handledBefore() throws -> Date? {
        try locked { try read().handledBefore }
    }

    func resetAt() throws -> Date? {
        try locked { try read().resetAt }
    }

    func deletionAnchor() throws -> Data? {
        try locked { try read().deletionAnchor }
    }

    // A write that arrives after a reset, from a read begun before it, is dropped.
    func setDeletionAnchor(_ anchor: Data) throws {
        try locked {
            var state = try read()
            guard state.askAgain != .all else { return }
            state.deletionAnchor = anchor
            try write(state)
        }
    }

    func markHandled(_ ended: [String: Date], now: Date = Date()) throws {
        let cutoff = now.addingTimeInterval(-Double(importKeepDays) * 24 * 60 * 60)
        try locked {
            var state = try read()
            guard state.askAgain != .all else { return }
            state.handled.merge(ended) { _, new in new }
            state.handled = state.handled.filter { $0.value >= cutoff }
            try write(state)
        }
    }

    // onRecover runs after the lock is released, so it may use the store.
    private func locked<T>(_ body: () throws -> T) throws -> T {
        lock.lock()
        let result = Result {
            try takeOverOldDirectory()
            return try body()
        }
        let recovery = recovered
        recovered = nil
        lock.unlock()
        if let recovery { onRecover(recovery) }
        return try result.get()
    }

    // Until it worked nothing is read: without the record, runs would be imported twice
    private func takeOverOldDirectory() throws {
        let directory = file.deletingLastPathComponent()
        guard let oldDirectory, FileManager.default.fileExists(atPath: oldDirectory.path),
              !FileManager.default.fileExists(atPath: directory.path) else { return }
        try FileManager.default.moveItem(at: oldDirectory, to: directory)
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
