import Foundation

// Holds HealthKit observer completion handlers until the web app reports back, or until the
// background time is nearly spent. Every handler is called exactly once.
final class ObserverGate {
    private let timeout: TimeInterval
    private let lock = NSLock()
    private var pending: [UUID: () -> Void] = [:]
    // Handlers pending when a pass started: only those may be released when the passes finish.
    private var claimed: Set<UUID> = []

    init(timeout: TimeInterval = 25) {
        self.timeout = timeout
    }

    func add(_ handler: @escaping () -> Void) {
        let id = UUID()
        lock.withLock { pending[id] = handler }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout) { [weak self] in
            self?.take(id)?()
        }
    }

    func claim() {
        lock.withLock { claimed.formUnion(pending.keys) }
    }

    func finishClaimed() {
        let handlers = lock.withLock {
            defer { claimed.removeAll() }
            return claimed.compactMap { pending.removeValue(forKey: $0) }
        }
        handlers.forEach { $0() }
    }

    func finishAll() {
        let handlers = lock.withLock {
            defer {
                pending.removeAll()
                claimed.removeAll()
            }
            return Array(pending.values)
        }
        handlers.forEach { $0() }
    }

    private func take(_ id: UUID) -> (() -> Void)? {
        lock.withLock {
            claimed.remove(id)
            return pending.removeValue(forKey: id)
        }
    }
}
