import XCTest
@testable import PlansaysCapacitorWatch

final class ObserverGateTests: XCTestCase {
    func testCallsEachHandlerOnceWhenFinished() {
        let gate = ObserverGate(timeout: 60)
        var calls = [0, 0]
        gate.add { calls[0] += 1 }
        gate.add { calls[1] += 1 }
        gate.finishAll()
        gate.finishAll()
        XCTAssertEqual(calls, [1, 1])
    }

    func testCallsAHandlerAfterTheTimeoutWhenNeverFinished() {
        let gate = ObserverGate(timeout: 0.05)
        let called = expectation(description: "handler called")
        gate.add { called.fulfill() }
        wait(for: [called], timeout: 2)
    }

    func testFinishAfterTimeoutDoesNotCallAgain() {
        let gate = ObserverGate(timeout: 0.05)
        let called = expectation(description: "handler called")
        called.assertForOverFulfill = true
        gate.add { called.fulfill() }
        wait(for: [called], timeout: 2)
        gate.finishAll()
    }

    func testTimeoutAfterFinishDoesNotCallAgain() {
        let gate = ObserverGate(timeout: 0.05)
        let called = expectation(description: "handler called")
        called.assertForOverFulfill = true
        gate.add { called.fulfill() }
        gate.finishAll()
        wait(for: [called], timeout: 2)
        let settled = expectation(description: "timeout passed")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { settled.fulfill() }
        wait(for: [settled], timeout: 2)
    }

    func testFinishClaimedLeavesAHandlerAddedAfterTheClaim() {
        let gate = ObserverGate(timeout: 60)
        var calls = [0, 0]
        gate.add { calls[0] += 1 }
        gate.claim()
        gate.add { calls[1] += 1 }
        gate.finishClaimed()
        XCTAssertEqual(calls, [1, 0])
        gate.claim()
        gate.finishClaimed()
        XCTAssertEqual(calls, [1, 1])
    }

    func testClaimsAccumulateAcrossPassesUntilFinished() {
        let gate = ObserverGate(timeout: 60)
        var calls = [0, 0]
        gate.add { calls[0] += 1 }
        gate.claim()
        gate.add { calls[1] += 1 }
        gate.claim()
        gate.finishClaimed()
        gate.finishClaimed()
        XCTAssertEqual(calls, [1, 1])
    }

    func testTimeoutStillReleasesAnUnclaimedHandler() {
        let gate = ObserverGate(timeout: 0.05)
        let called = expectation(description: "handler called")
        called.assertForOverFulfill = true
        gate.claim()
        gate.add { called.fulfill() }
        gate.finishClaimed()
        wait(for: [called], timeout: 2)
    }

    func testTimeoutOfAClaimedHandlerDoesNotCallItAgainOnFinish() {
        let gate = ObserverGate(timeout: 0.05)
        let called = expectation(description: "handler called")
        called.assertForOverFulfill = true
        gate.add { called.fulfill() }
        gate.claim()
        wait(for: [called], timeout: 2)
        gate.finishClaimed()
        gate.finishAll()
    }
}
