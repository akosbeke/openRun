import HealthKit
import XCTest
@testable import PlansaysCapacitorWatch

final class ActivityMappingTests: XCTestCase {
    func testRunningIsNotAnActivity() {
        XCTAssertNil(activityType(.running))
    }

    func testHikingIsHike() {
        XCTAssertEqual(activityType(.hiking), "hike")
    }

    func testStrengthTypesShareOneType() {
        for type: HKWorkoutActivityType in [.traditionalStrengthTraining, .functionalStrengthTraining, .coreTraining] {
            XCTAssertEqual(activityType(type), "strength")
        }
    }

    func testUnnamedTypeIsOther() {
        XCTAssertEqual(activityType(.fishing), "other")
    }

    func testWheelchairRunPaceIsOther() {
        XCTAssertEqual(activityType(.wheelchairRunPace), "other")
    }

    func testWheelchairWalkPaceIsWalk() {
        XCTAssertEqual(activityType(.wheelchairWalkPace), "walk")
    }
}
