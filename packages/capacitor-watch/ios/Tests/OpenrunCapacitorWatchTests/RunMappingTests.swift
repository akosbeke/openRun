import XCTest
@testable import OpenrunCapacitorWatch

private let t0 = Date(timeIntervalSince1970: 1_000_000)

private func step(_ keyPath: String, from start: Double, for seconds: Double, distance: Double = 100) -> StepSample {
    StepSample(keyPath: keyPath, start: t0.addingTimeInterval(start), end: t0.addingTimeInterval(start + seconds), distanceM: distance)
}

private func pause(from start: Double, for seconds: Double) -> Pause {
    Pause(start: t0.addingTimeInterval(start), end: t0.addingTimeInterval(start + seconds))
}

final class RunMappingTests: XCTestCase {
    func testOrdersStepsByNumericKeyPath() throws {
        let steps = [
            step("2.0.0", from: 400, for: 60, distance: 5),
            step("1.10.0", from: 300, for: 60, distance: 4),
            step("1.2.0", from: 200, for: 60, distance: 3),
            step("0.0.0", from: 0, for: 60, distance: 1),
        ]
        let recorded = try recordedSteps(steps, pauses: [])
        XCTAssertEqual(recorded.map(\.distanceM), [1, 3, 4, 5])
    }

    func testSubtractsPausesInsideAStep() throws {
        let recorded = try recordedSteps([step("0.0.0", from: 0, for: 300)], pauses: [pause(from: 100, for: 60)])
        XCTAssertEqual(recorded, [RecordedStep(durationS: 240, distanceM: 100)])
    }

    func testIgnoresPausesOutsideAStep() throws {
        let recorded = try recordedSteps([step("0.0.0", from: 0, for: 300)], pauses: [pause(from: 400, for: 60)])
        XCTAssertEqual(recorded, [RecordedStep(durationS: 300, distanceM: 100)])
    }

    func testRejectsAMalformedKeyPath() {
        for bad in ["0.0", "a.b.c", "0.0.0.0", ""] {
            XCTAssertThrowsError(try recordedSteps([step(bad, from: 0, for: 60)], pauses: []), bad) { error in
                guard case RunMappingError.badKeyPath = error else { return XCTFail("got \(error)") }
            }
        }
    }

    func testHistoryEndsCoverTheWholeSecondOfBefore() {
        let before = Date(timeIntervalSince1970: 1_000_000)
        let predicate = historyEnds(before: before)
        let endingAt = { (offset: Double) in predicate.evaluate(with: ["endDate": before.addingTimeInterval(offset)]) }
        XCTAssertTrue(endingAt(-1))
        XCTAssertTrue(endingAt(0))
        XCTAssertTrue(endingAt(0.999))
        XCTAssertFalse(endingAt(1))
    }
}
