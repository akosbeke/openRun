import XCTest
@testable import PlansaysCapacitorWatch

final class PendingEventsTests: XCTestCase {
    func testCollapsesConsecutiveRunsChangedIntoOne() {
        var events = PendingEvents()
        events.append("runsChanged", [:])
        events.append("runsChanged", [:])
        XCTAssertEqual(events.drain().map(\.event), ["runsChanged"])
    }

    func testKeepsNotificationTapsAndTheirOrder() {
        var events = PendingEvents()
        events.append("runsChanged", [:])
        events.append("notificationTap", ["route": "/a"])
        events.append("notificationTap", ["route": "/b"])
        events.append("runsChanged", [:])
        events.append("runsChanged", [:])
        let drained = events.drain()
        XCTAssertEqual(drained.map(\.event), ["runsChanged", "notificationTap", "notificationTap", "runsChanged"])
        XCTAssertEqual(drained[1].data["route"] as? String, "/a")
        XCTAssertEqual(drained[2].data["route"] as? String, "/b")
    }

    func testDrainEmptiesTheQueue() {
        var events = PendingEvents()
        events.append("runsChanged", [:])
        _ = events.drain()
        XCTAssertTrue(events.drain().isEmpty)
    }
}
