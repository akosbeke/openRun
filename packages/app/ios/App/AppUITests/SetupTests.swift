import XCTest

final class SetupTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testFreshInstallReachesToday() {
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)

        XCTAssertTrue(app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 20))
        screenshot("setup-today")
    }
}
