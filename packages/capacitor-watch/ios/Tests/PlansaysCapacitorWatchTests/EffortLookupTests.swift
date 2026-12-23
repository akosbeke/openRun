import XCTest
@testable import PlansaysCapacitorWatch

private struct LookupFailed: Error {}

final class EffortLookupTests: XCTestCase {
    func testAFailedLookupLeavesOutOnlyThatEffort() async {
        let (a, b, c) = (UUID(), UUID(), UUID())
        let ratings: [UUID: Double] = [a: 6]
        let efforts = await lookUpEfforts([a, b, c]) { id in
            if id == b { throw LookupFailed() }
            return ratings[id]
        }
        XCTAssertEqual(efforts.map(\.workoutId), [a, b, c])
        XCTAssertEqual(efforts.map(\.effort), [6, nil, nil])
    }
}
