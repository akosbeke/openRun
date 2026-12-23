import UIKit
import XCTest
@testable import PlansaysCapacitorWatch

final class ShareOutcomeTests: XCTestCase {
    private struct Failure: Error {}

    func testTheAnswerHoldsCompletedUnderThatKey() {
        XCTAssertEqual(ShareOutcome.payload(completed: true), ["completed": true])
        XCTAssertEqual(ShareOutcome.payload(completed: false), ["completed": false])
    }

    func testTheSheetExcludesActivitiesThatSaveNoFile() {
        XCTAssertEqual(
            Set(exportExcludedActivities),
            [.copyToPasteboard, .print, .assignToContact, .addToReadingList])
    }

    func testNothingSettlesWhileTheSheetIsOpen() {
        let outcome = ShareOutcome()
        XCTAssertNil(outcome.report(error: nil, completed: true, sheetGone: false))
        XCTAssertNil(outcome.report(error: nil, completed: false, sheetGone: false))
    }

    func testResolvesOnceWhenTheSheetIsGone() {
        let outcome = ShareOutcome()
        XCTAssertNil(outcome.report(error: nil, completed: true, sheetGone: false))
        guard case .resolved? = outcome.report(error: nil, completed: false, sheetGone: true) else {
            return XCTFail("did not resolve")
        }
    }

    func testResolvesNotCompletedWhenTheRunnerClosedTheSheetWithoutSharing() {
        let outcome = ShareOutcome()
        guard case .resolved(let completed)? = outcome.report(error: nil, completed: false, sheetGone: true) else {
            return XCTFail("did not resolve")
        }
        XCTAssertFalse(completed)
    }

    func testResolvesCompletedWhenAnyHandlerCallCompleted() {
        let outcome = ShareOutcome()
        XCTAssertNil(outcome.report(error: nil, completed: true, sheetGone: false))
        guard case .resolved(let completed)? = outcome.report(error: nil, completed: false, sheetGone: true) else {
            return XCTFail("did not resolve")
        }
        XCTAssertTrue(completed)
    }

    func testRejectsWithAnErrorReportedWhileOpenOnceTheSheetIsGone() {
        let outcome = ShareOutcome()
        XCTAssertNil(outcome.report(error: Failure(), completed: false, sheetGone: false))
        guard case .failed(let error)? = outcome.report(error: nil, completed: false, sheetGone: true) else {
            return XCTFail("did not reject")
        }
        XCTAssertTrue(error is Failure)
    }

    func testResolvesWhenAnActivityCompletedAfterTheError() {
        let outcome = ShareOutcome()
        XCTAssertNil(outcome.report(error: Failure(), completed: false, sheetGone: false))
        XCTAssertNil(outcome.report(error: nil, completed: true, sheetGone: false))
        guard case .resolved? = outcome.report(error: nil, completed: false, sheetGone: true) else {
            return XCTFail("did not resolve")
        }
    }

    func testRejectsWhenTheErrorArrivesAsTheSheetCloses() {
        let outcome = ShareOutcome()
        guard case .failed? = outcome.report(error: Failure(), completed: false, sheetGone: true) else {
            return XCTFail("did not reject")
        }
    }

    func testDoesNothingAfterSettling() {
        let outcome = ShareOutcome()
        XCTAssertNotNil(outcome.report(error: nil, completed: true, sheetGone: true))
        XCTAssertNil(outcome.report(error: Failure(), completed: false, sheetGone: true))
        XCTAssertNil(outcome.report(error: nil, completed: true, sheetGone: true))
    }

    func testSettlesWhenTheSheetGoesAfterTheLastHandlerCall() {
        let outcome = ShareOutcome()
        var gone = false
        var results = 0
        let settled = expectation(description: "settled")
        let finish: (ShareOutcome.Result) -> Void = { result in
            results += 1
            if case .failed = result { settled.fulfill() }
        }
        outcome.settle(error: Failure(), completed: false, sheetGone: { gone }, finish)
        outcome.settle(error: nil, completed: false, sheetGone: { gone }, finish)
        XCTAssertEqual(results, 0)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { gone = true }
        wait(for: [settled], timeout: 5)
        RunLoop.main.run(until: .now + 0.6)
        XCTAssertEqual(results, 1)
    }

    func testOnlyOneLoopChecksTheSheet() {
        let outcome = ShareOutcome()
        var gone = false
        var checks = 0
        let sheetGone = { checks += 1; return gone }
        for _ in 1...3 {
            outcome.settle(error: nil, completed: false, sheetGone: sheetGone) { _ in }
        }
        checks = 0
        RunLoop.main.run(until: .now + 0.6)
        XCTAssertGreaterThan(checks, 0)
        XCTAssertLessThanOrEqual(checks, 2)
        gone = true
        RunLoop.main.run(until: .now + 0.6)
    }

    func testStopsCheckingOnceAHandlerCallSettles() {
        let outcome = ShareOutcome()
        var checks = 0
        var results = 0
        outcome.settle(error: nil, completed: false, sheetGone: { checks += 1; return false }) { _ in results += 1 }
        outcome.settle(error: nil, completed: true, sheetGone: { true }) { _ in results += 1 }
        RunLoop.main.run(until: .now + 0.8)
        XCTAssertEqual(results, 1)
        XCTAssertLessThanOrEqual(checks, 2)
    }
}
