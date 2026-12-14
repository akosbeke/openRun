import XCTest

final class SetupTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testFreshInstallReachesToday() {
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)

        XCTAssertTrue(
            app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 20),
            "The Apple Watch permission sheet did not appear")
        screenshot("setup-today")

        // The sheet hides the page from accessibility, so dismiss it to check Today underneath
        app.webViews.buttons["Not now"].tap()
        let easyRun = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Easy")).firstMatch
        XCTAssertTrue(easyRun.waitForExistence(timeout: 10), "Today did not show an easy run after creating the plan")
    }
}
