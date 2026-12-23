import Foundation
import WatchConnectivity

// The part of WCSession that tells whether a watch is paired
protocol PairingSession: AnyObject {
    var delegate: WCSessionDelegate? { get set }
    var activationState: WCSessionActivationState { get }
    var isPaired: Bool { get }
    func activate()
}

extension WCSession: PairingSession {}

// Whether an Apple Watch is paired. WCSession knows only once it is activated, so the first
// answer waits for that.
final class WatchPairing: NSObject, WCSessionDelegate {
    private let session: PairingSession?
    private let limit: TimeInterval
    private let lock = NSLock()
    private var waiting: [UUID: CheckedContinuation<Void, Never>] = [:]

    init(session: PairingSession? = WCSession.isSupported() ? WCSession.default : nil, limit: TimeInterval = 5) {
        self.session = session
        self.limit = limit
        super.init()
        session?.delegate = self
    }

    // nil when the session did not activate in time
    func isPaired() async -> Bool? {
        guard let session else { return false }
        if session.activationState != .activated { await activate(session) }
        return session.activationState == .activated ? session.isPaired : nil
    }

    // Only the first of the requests that wait activates: WCSession crashes when two threads do at once
    private func activate(_ session: PairingSession) async {
        let id = UUID()
        await withCheckedContinuation { continuation in
            lock.lock()
            let isFirst = waiting.isEmpty
            waiting[id] = continuation
            lock.unlock()
            DispatchQueue.global().asyncAfter(deadline: .now() + limit) { [weak self] in self?.resume(id) }
            if isFirst { session.activate() }
        }
    }

    private func resume(_ id: UUID) {
        lock.withLock { waiting.removeValue(forKey: id) }?.resume()
    }

    private func resumeAll() {
        for id in lock.withLock({ Array(waiting.keys) }) { resume(id) }
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        if let error { NSLog("Plan Says Run: the watch session did not activate: %@", error.localizedDescription) }
        resumeAll()
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}

    // Another watch took over: the next status activates again
    func sessionDidDeactivate(_ session: WCSession) {}
}
