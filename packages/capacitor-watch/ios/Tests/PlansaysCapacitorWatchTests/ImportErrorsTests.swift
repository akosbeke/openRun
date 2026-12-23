import HealthKit
import XCTest
@testable import PlansaysCapacitorWatch

final class ImportErrorsTests: XCTestCase {
    func testAWorkoutNotStartedFromAPlanIsSkippable() {
        XCTAssertTrue(isNotFromPlan(NSError(domain: "WorkoutKit.ImportError", code: 3)))
    }

    func testOtherWorkoutKitImportErrorsAreNot() {
        XCTAssertFalse(isNotFromPlan(NSError(domain: "WorkoutKit.ImportError", code: 2)))
    }

    func testTheSameCodeInAnotherDomainIsNot() {
        XCTAssertFalse(isNotFromPlan(NSError(domain: "WorkoutKit.StateError", code: 3)))
        XCTAssertFalse(isNotFromPlan(HKError(.errorDatabaseInaccessible)))
    }

    func testALockedPhoneIsRecognised() {
        XCTAssertTrue(isLocked(HKError(.errorDatabaseInaccessible)))
        XCTAssertTrue(isLocked(NSError(domain: HKErrorDomain, code: HKError.Code.errorDatabaseInaccessible.rawValue)))
    }

    func testOtherHealthKitErrorsAreNotALockedPhone() {
        XCTAssertFalse(isLocked(HKError(.errorNoData)))
        XCTAssertFalse(isLocked(NSError(domain: "WorkoutKit.ImportError", code: 3)))
    }

    func testALookupFailureIsRetriedUpToADayAfterTheWorkoutEnded() {
        let end = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(failedLookupDecision(workoutEnd: end, now: end.addingTimeInterval(23 * 60 * 60)), .retry)
        XCTAssertEqual(failedLookupDecision(workoutEnd: end, now: end.addingTimeInterval(unreadableGiveUp)), .retry)
    }

    func testALookupFailureIsGivenUpOnMoreThanADayAfterTheWorkoutEnded() {
        let end = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(
            failedLookupDecision(workoutEnd: end, now: end.addingTimeInterval(unreadableGiveUp + 1)), .giveUp)
    }

    private let end = Date(timeIntervalSince1970: 1_000_000)
    private let steps = [RecordedStep(durationS: 60, distanceM: 200)]

    func testAnUnfinishedStepWaitsWithinTheGrace() {
        XCTAssertEqual(stepsDecision(.notYet, workoutEnd: end, now: end.addingTimeInterval(59 * 60)), .notYet)
    }

    func testAnUnfinishedStepWaitsUpToTheGrace() {
        XCTAssertEqual(stepsDecision(.notYet, workoutEnd: end, now: end.addingTimeInterval(unfinishedStepGrace)), .notYet)
    }

    func testAnUnfinishedStepPastTheGraceIsUnreadable() {
        XCTAssertEqual(
            stepsDecision(.notYet, workoutEnd: end, now: end.addingTimeInterval(unfinishedStepGrace + 1)), .unreadable)
    }

    func testReadAndUnreadableStepsPassThrough() {
        let late = end.addingTimeInterval(24 * 60 * 60)
        XCTAssertEqual(stepsDecision(.read(steps), workoutEnd: end, now: end), .read(steps))
        XCTAssertEqual(stepsDecision(.read(steps), workoutEnd: end, now: late), .read(steps))
        XCTAssertEqual(stepsDecision(.unreadable, workoutEnd: end, now: end), .unreadable)
        XCTAssertEqual(stepsDecision(.unreadable, workoutEnd: end, now: late), .unreadable)
    }
}
