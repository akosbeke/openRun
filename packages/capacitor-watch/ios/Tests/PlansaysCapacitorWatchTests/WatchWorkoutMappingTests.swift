import HealthKit
import WorkoutKit
import XCTest
@testable import PlansaysCapacitorWatch

// Produced by the engine: watchWorkout(<benchmark session 2026-11-26-run-1>, 'outdoor' | 'treadmill').
private let outdoorJSON = """
{"sessionId":"2026-11-26-run-1","date":"2026-11-26","name":"Cruise kilometres","location":"outdoor","warmup":{"goal":{"type":"distance","metres":2000},"purpose":"work","name":"Warm-up"},"blocks":[{"repeat":3,"steps":[{"goal":{"type":"distance","metres":1000},"purpose":"work","name":"Run","speedAlert":{"minKph":11.010415331356878,"maxKph":11.727792357915565}},{"goal":{"type":"time","seconds":60},"purpose":"recovery","name":"Walk"}]}],"cooldown":{"goal":{"type":"distance","metres":1000},"purpose":"work","name":"Cool-down"}}
"""
private let indoorJSON = """
{"sessionId":"2026-11-26-run-1","date":"2026-11-26","name":"Cruise kilometres","location":"indoor","warmup":{"goal":{"type":"distance","metres":2000},"purpose":"work","name":"Warm-up, up to 9.9 km/h"},"blocks":[{"repeat":3,"steps":[{"goal":{"type":"distance","metres":1000},"purpose":"work","name":"Run 11.4 km/h"},{"goal":{"type":"time","seconds":60},"purpose":"recovery","name":"Walk"}]}],"cooldown":{"goal":{"type":"distance","metres":1000},"purpose":"work","name":"Cool-down, up to 9.9 km/h"}}
"""

private func decodeOne(_ json: String) throws -> WatchWorkoutInput {
    let workouts = try decodeWatchWorkouts(Data("[\(json)]".utf8))
    return try XCTUnwrap(workouts.first)
}

private func assertInvalid(_ json: String, file: StaticString = #filePath, line: UInt = #line) {
    XCTAssertThrowsError(try makeCustomWorkout(decodeOne(json)), file: file, line: line) { error in
        guard case WatchMappingError.invalid = error else {
            return XCTFail("expected .invalid, got \(error)", file: file, line: line)
        }
    }
}

final class WatchWorkoutMappingTests: XCTestCase {
    func testDecodesTheEngineWatchWorkout() throws {
        let w = try decodeOne(outdoorJSON)
        XCTAssertEqual(w.sessionId, "2026-11-26-run-1")
        XCTAssertEqual(w.date, "2026-11-26")
        XCTAssertEqual(w.name, "Cruise kilometres")
        XCTAssertEqual(w.location, .outdoor)
        XCTAssertEqual(w.warmup?.goal, .distance(metres: 2000))
        XCTAssertEqual(w.blocks.first?.repeat, 3)
        XCTAssertEqual(w.blocks.first?.steps.last?.goal, .time(seconds: 60))
        XCTAssertEqual(w.blocks.first?.steps.first?.speedAlert?.minKph, 11.010415331356878)
    }

    func testMapsWarmupBlocksCooldownAndNames() throws {
        let custom = try makeCustomWorkout(decodeOne(outdoorJSON))
        XCTAssertEqual(custom.activity, .running)
        XCTAssertEqual(custom.location, .outdoor)
        XCTAssertEqual(custom.displayName, "Cruise kilometres")
        XCTAssertEqual(custom.warmup?.goal, .distance(2000, .meters))
        XCTAssertEqual(custom.warmup?.displayName, "Warm-up")
        XCTAssertEqual(custom.cooldown?.goal, .distance(1000, .meters))
        XCTAssertEqual(custom.cooldown?.displayName, "Cool-down")
        let block = try XCTUnwrap(custom.blocks.first)
        XCTAssertEqual(custom.blocks.count, 1)
        XCTAssertEqual(block.iterations, 3)
        XCTAssertEqual(block.steps.map(\.purpose), [.work, .recovery])
        XCTAssertEqual(block.steps.map(\.step.displayName), ["Run", "Walk"])
        XCTAssertEqual(block.steps.map(\.step.goal), [.distance(1000, .meters), .time(60, .seconds)])
    }

    private func warmupGoal(_ metres: String, goalUnit: String?) throws -> WorkoutGoal? {
        let unit = goalUnit.map { ",\"goalUnit\":\"\($0)\"" } ?? ""
        let json = outdoorJSON.replacingOccurrences(
            of: "\"metres\":2000}", with: "\"metres\":\(metres)}\(unit)")
        return try makeCustomWorkout(decodeOne(json)).warmup?.goal
    }

    func testMapsAMileGoalToMiles() throws {
        for (metres, miles) in [
            ("804.672", 0.5), ("1609.344", 1), ("5632.704", 3.5), ("8851.392", 5.5),
            ("11265.408", 7), ("22530.816", 14),
        ] {
            guard case .distance(let value, let unit) = try warmupGoal(metres, goalUnit: "mi") else {
                XCTFail("expected a distance goal for \(metres) m")
                continue
            }
            XCTAssertEqual(unit, .miles)
            XCTAssertEqual(value, miles)
        }
        XCTAssertEqual(try warmupGoal("1609.344", goalUnit: "mi"), .distance(1, .miles))
    }

    func testMapsAGoalWithoutAUnitToMetres() throws {
        XCTAssertEqual(try warmupGoal("1609.344", goalUnit: nil), .distance(1609.344, .meters))
        XCTAssertEqual(try warmupGoal("8851.392", goalUnit: nil), .distance(8851.392, .meters))
    }

    func testRejectsAnUnknownGoalUnit() {
        XCTAssertThrowsError(try warmupGoal("1609.344", goalUnit: "yd")) { error in
            guard case WatchMappingError.invalid = error else { return XCTFail("expected .invalid, got \(error)") }
        }
    }

    func testMapsABandedStepToACurrentSpeedRangeAlertInKph() throws {
        let custom = try makeCustomWorkout(decodeOne(outdoorJSON))
        let steps = try XCTUnwrap(custom.blocks.first).steps
        let alert = try XCTUnwrap(steps[0].step.alert as? SpeedRangeAlert)
        XCTAssertEqual(alert.target.lowerBound, Measurement(value: 11.010415331356878, unit: .kilometersPerHour))
        XCTAssertEqual(alert.target.upperBound, Measurement(value: 11.727792357915565, unit: .kilometersPerHour))
        XCTAssertEqual(alert.target.lowerBound.unit, .kilometersPerHour)
        XCTAssertEqual(alert.metric, .current)
        XCTAssertNil(steps[1].step.alert)
        XCTAssertNil(custom.warmup?.alert)
    }

    func testAnIndoorWorkoutIsIndoorWithoutAlerts() throws {
        let custom = try makeCustomWorkout(decodeOne(indoorJSON))
        XCTAssertEqual(custom.location, .indoor)
        let steps = [custom.warmup, custom.cooldown] + custom.blocks.flatMap(\.steps).map(\.step)
        XCTAssertEqual(steps.count, 4)
        XCTAssertTrue(steps.allSatisfy { $0 != nil && $0?.alert == nil })
        XCTAssertEqual(custom.blocks.first?.steps.first?.step.displayName, "Run 11.4 km/h")
    }

    func testRejectsARepeatOfZero() {
        assertInvalid(outdoorJSON.replacingOccurrences(of: "\"repeat\":3", with: "\"repeat\":0"))
    }

    func testRejectsANegativeDistance() {
        assertInvalid(outdoorJSON.replacingOccurrences(of: "\"metres\":1000", with: "\"metres\":-1000"))
    }

    func testRejectsAMissingField() {
        let json = outdoorJSON.replacingOccurrences(of: "\"name\":\"Cruise kilometres\",", with: "")
        XCTAssertThrowsError(try decodeOne(json)) { error in
            guard case WatchMappingError.invalid = error else { return XCTFail("expected .invalid, got \(error)") }
        }
    }

    func testRejectsADateThatIsNotACalendarDayInYYYYMMDD() throws {
        for date in ["2026-13-40", "-202-01-01", "2026-+1-05", "2026-1-5", "2026-11-26T00"] {
            let w = try decodeOne(outdoorJSON.replacingOccurrences(of: "2026-11-26\",\"name", with: "\(date)\",\"name"))
            XCTAssertThrowsError(try scheduleDate(w), date) { error in
                guard case WatchMappingError.invalid = error else { return XCTFail("expected .invalid, got \(error)") }
            }
        }
    }

    func testRejectsAWorkoutWithNoSteps() {
        assertInvalid("""
        {"sessionId":"s","date":"2026-11-26","name":"Empty","location":"outdoor","blocks":[]}
        """)
    }

    func testRejectsABlockWithNoSteps() {
        assertInvalid(outdoorJSON.replacingOccurrences(of: "\"blocks\":[", with: "\"blocks\":[{\"repeat\":1,\"steps\":[]},"))
    }

    func testRejectsASpeedBandWhoseMinimumIsAboveItsMaximum() {
        assertInvalid(outdoorJSON.replacingOccurrences(of: "\"minKph\":11.010415331356878", with: "\"minKph\":12.5"))
    }

    func testSchedulesOnTheWorkoutDay() throws {
        XCTAssertEqual(try scheduleDate(decodeOne(outdoorJSON)), DateComponents(year: 2026, month: 11, day: 26))
    }

    // Review Focus 1: WorkoutKit decides whether an open goal may carry a speed alert.
    func testAnOpenGoalWithASpeedAlertFollowsWorkoutKitsOwnCheck() throws {
        let json = outdoorJSON.replacingOccurrences(
            of: "{\"goal\":{\"type\":\"distance\",\"metres\":1000},\"purpose\":\"work\",\"name\":\"Run\"",
            with: "{\"goal\":{\"type\":\"open\"},\"purpose\":\"work\",\"name\":\"Run\"")
        let input = try decodeOne(json)
        XCTAssertEqual(input.blocks.first?.steps.first?.goal, .open)
        let supported = CustomWorkout.supportsGoal(.open, activity: .running, location: .outdoor)
            && CustomWorkout.supportsAlert(
                .speed(11.010415331356878...11.727792357915565, unit: .kilometersPerHour, metric: .current),
                activity: .running, location: .outdoor)
        if supported {
            XCTAssertNoThrow(try makeCustomWorkout(input))
        } else {
            XCTAssertThrowsError(try makeCustomWorkout(input)) { error in
                guard case WatchMappingError.invalid = error else {
                    return XCTFail("expected .invalid, got \(error)")
                }
            }
        }
    }
}
