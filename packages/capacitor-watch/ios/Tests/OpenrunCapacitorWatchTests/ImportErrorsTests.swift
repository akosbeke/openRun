import HealthKit
import XCTest
@testable import OpenrunCapacitorWatch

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
}
