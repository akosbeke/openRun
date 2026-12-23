import HealthKit
import XCTest
@testable import PlansaysCapacitorWatch

final class PlanLookupTests: XCTestCase {
    func testAPlanIsFound() async throws {
        let lookup = try await lookUpPlan { "plan" }
        guard case .found("plan") = lookup else { return XCTFail("expected the plan, got \(lookup)") }
    }

    func testAWorkoutWithoutAPlanIsNotFromAPlan() async throws {
        let lookup: PlanLookup<String> = try await lookUpPlan { nil }
        guard case .notFromPlan = lookup else { return XCTFail("expected not from a plan, got \(lookup)") }
    }

    func testTheNotFromPlanErrorIsNotFromAPlan() async throws {
        let lookup: PlanLookup<String> = try await lookUpPlan {
            throw NSError(domain: "WorkoutKit.ImportError", code: 3)
        }
        guard case .notFromPlan = lookup else { return XCTFail("expected not from a plan, got \(lookup)") }
    }

    func testAnUnexpectedErrorFailsOnlyThatWorkout() async throws {
        let lookup: PlanLookup<String> = try await lookUpPlan {
            throw NSError(domain: "WorkoutKit.ImportError", code: 2)
        }
        guard case .failed(let error as NSError) = lookup else { return XCTFail("expected a failure, got \(lookup)") }
        XCTAssertEqual(error.code, 2)
    }

    func testALockedPhoneFailsThePass() async {
        do {
            let lookup: PlanLookup<String> = try await lookUpPlan { throw HKError(.errorDatabaseInaccessible) }
            XCTFail("expected a throw, got \(lookup)")
        } catch {
            XCTAssertTrue(isLocked(error))
        }
    }
}
