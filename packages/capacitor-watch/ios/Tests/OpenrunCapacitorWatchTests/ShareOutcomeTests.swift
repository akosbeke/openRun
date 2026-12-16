import XCTest
@testable import OpenrunCapacitorWatch

final class ShareOutcomeTests: XCTestCase {
    private struct Failure: Error {}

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
}
