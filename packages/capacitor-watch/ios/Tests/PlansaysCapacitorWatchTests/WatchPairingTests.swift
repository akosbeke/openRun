import WatchConnectivity
import XCTest
@testable import PlansaysCapacitorWatch

private final class FakeSession: PairingSession {
    var delegate: WCSessionDelegate?
    var activationState: WCSessionActivationState = .notActivated
    var isPaired = false
    var activations = 0
    let answers: Bool

    init(paired: Bool, answers: Bool = true) {
        isPaired = paired
        self.answers = answers
    }

    func activate() {
        activations += 1
        guard answers else { return }
        activationState = .activated
        delegate?.session(.default, activationDidCompleteWith: .activated, error: nil)
    }
}

// Like the real session, it is active only some time after activate() has returned
private final class SlowSession: PairingSession {
    var delegate: WCSessionDelegate?
    private(set) var activationState: WCSessionActivationState = .notActivated
    let isPaired = true
    private let lock = NSLock()
    private var calls = 0
    var activations: Int { lock.withLock { calls } }

    func activate() {
        lock.withLock { calls += 1 }
        DispatchQueue.global().asyncAfter(deadline: .now() + 0.3) { [self] in
            activationState = .activated
            delegate?.session(.default, activationDidCompleteWith: .activated, error: nil)
        }
    }
}

final class WatchPairingTests: XCTestCase {
    func testSaysWhetherAWatchIsPairedOnceTheSessionIsActive() async {
        for paired in [true, false] {
            let answer = await WatchPairing(session: FakeSession(paired: paired)).isPaired()
            XCTAssertEqual(answer, paired)
        }
    }

    func testReadsThePairingAgainWithoutActivatingAgain() async {
        let session = FakeSession(paired: false)
        let pairing = WatchPairing(session: session)
        _ = await pairing.isPaired()
        session.isPaired = true
        let answer = await pairing.isPaired()
        XCTAssertEqual(answer, true)
        XCTAssertEqual(session.activations, 1)
    }

    func testActivatesOnceForRequestsAtTheSameTime() async {
        let session = SlowSession()
        let pairing = WatchPairing(session: session)
        let answers = await withTaskGroup(of: Bool?.self) { group in
            for _ in 0..<8 { group.addTask { await pairing.isPaired() } }
            return await group.reduce(into: []) { $0.append($1) }
        }
        XCTAssertEqual(answers, Array(repeating: true, count: 8))
        XCTAssertEqual(session.activations, 1)
    }

    func testGivesNoAnswerWhenTheSessionDoesNotActivateInTime() async {
        let answer = await WatchPairing(session: FakeSession(paired: true, answers: false), limit: 0.05).isPaired()
        XCTAssertNil(answer)
    }

    func testHasNoWatchOnADeviceThatCannotPairOne() async {
        let answer = await WatchPairing(session: nil).isPaired()
        XCTAssertEqual(answer, false)
    }
}
