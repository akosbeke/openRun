import WatchConnectivity
import XCTest
@testable import OpenrunCapacitorWatch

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

    func testGivesNoAnswerWhenTheSessionDoesNotActivateInTime() async {
        let answer = await WatchPairing(session: FakeSession(paired: true, answers: false), limit: 0.05).isPaired()
        XCTAssertNil(answer)
    }

    func testHasNoWatchOnADeviceThatCannotPairOne() async {
        let answer = await WatchPairing(session: nil).isPaired()
        XCTAssertEqual(answer, false)
    }
}
