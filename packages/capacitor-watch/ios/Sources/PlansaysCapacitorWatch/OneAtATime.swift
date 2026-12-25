import Foundation

// Runs operations in the order they came, each after the one before has ended
final class OneAtATime: @unchecked Sendable {
    private let lock = NSLock()
    private var last: Task<Void, Never>?

    func run(_ operation: @escaping @Sendable () async -> Void) {
        lock.withLock {
            let previous = last
            last = Task {
                await previous?.value
                await operation()
            }
        }
    }
}
