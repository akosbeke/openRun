import XCTest
@testable import PlansaysCapacitorWatch

private let t0 = Date(timeIntervalSince1970: 1_000_000)

private func bucket(at seconds: Double, _ value: Double) -> Bucket {
    Bucket(start: t0.addingTimeInterval(seconds), value: value)
}

private func pause(from start: Double, for seconds: Double) -> Pause {
    Pause(start: t0.addingTimeInterval(start), end: t0.addingTimeInterval(start + seconds))
}

final class RunTrackTests: XCTestCase {
    func testCumulatesDistanceInFiveSecondBuckets() {
        let points = trackPoints(
            distance: [bucket(at: 0, 15), bucket(at: 5, 15), bucket(at: 10, 15)],
            heartRate: [], start: t0, pauses: [])
        XCTAssertEqual(points.map(\.t), [5, 10, 15])
        XCTAssertEqual(points.map(\.d), [15, 30, 45])
    }

    func testPairsHeartRateByBucketStart() {
        let points = trackPoints(
            distance: [bucket(at: 0, 15), bucket(at: 5, 15)],
            heartRate: [bucket(at: 5, 151.6), bucket(at: 0, 140.2)], start: t0, pauses: [])
        XCTAssertEqual(points.map(\.hr), [140, 152])
    }

    func testLeavesHeartRateOutWhenNoBucketMatches() {
        let points = trackPoints(
            distance: [bucket(at: 0, 15), bucket(at: 5, 15)],
            heartRate: [bucket(at: 0, 140)], start: t0, pauses: [])
        XCTAssertEqual(points, [TrackPoint(t: 5, d: 15, hr: 140), TrackPoint(t: 10, d: 30, hr: nil)])
    }

    func testDropsPausedBucketsAndSubtractsPausedTime() {
        let points = trackPoints(
            distance: [bucket(at: 0, 15), bucket(at: 5, 15), bucket(at: 30, 0), bucket(at: 70, 15)],
            heartRate: [], start: t0, pauses: [pause(from: 10, for: 60)])
        XCTAssertEqual(points, [
            TrackPoint(t: 5, d: 15, hr: nil),
            TrackPoint(t: 10, d: 30, hr: nil),
            TrackPoint(t: 15, d: 45, hr: nil),
        ])
    }

    func testKeepsHeartRateWhereNoDistanceWasRecorded() {
        let points = trackPoints(
            distance: [bucket(at: 0, 15)],
            heartRate: [bucket(at: 0, 140), bucket(at: 5, 142)], start: t0, pauses: [])
        XCTAssertEqual(points, [TrackPoint(t: 5, d: 15, hr: 140), TrackPoint(t: 10, d: 15, hr: 142)])
    }

    func testMovingSecondsExcludesPauses() {
        let moving = movingSeconds(
            start: t0, end: t0.addingTimeInterval(600),
            pauses: [pause(from: 100, for: 60), pause(from: 580, for: 60)])
        XCTAssertEqual(moving, 520)
    }

    func testFormatsTheBirthDate() {
        XCTAssertEqual(birthDateString(DateComponents(year: 1990, month: 3, day: 7)), "1990-03-07")
        XCTAssertNil(birthDateString(DateComponents(year: 1990)))
    }

    func testReadsAnIsoDateWithOrWithoutFractionalSeconds() {
        XCTAssertEqual(parseIsoDate("2026-12-01T07:00:00Z"), Date(timeIntervalSince1970: 1_796_108_400))
        XCTAssertEqual(parseIsoDate("2026-12-01T07:00:00.500Z"), Date(timeIntervalSince1970: 1_796_108_400.5))
        XCTAssertNil(parseIsoDate("2026-12-01"))
        XCTAssertNil(parseIsoDate("soon"))
    }
}
