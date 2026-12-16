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

    // Also shows that the locale launchFresh() sets reaches the app's region
    func testTheRegionPicksTheUnitSetupStartsIn() {
        let app = OpenRunApp.launchFresh(locale: "en_US")
        expectUnit(app, "miles")

        app.launchArguments = OpenRunApp.arguments()
        app.launch()
        expectUnit(app, "km")
    }

    private func expectUnit(_ app: XCUIApplication, _ name: String) {
        // The styled radio is exposed as a generic element, with the value "1" when chosen
        let chosen = app.webViews.descendants(matching: .other)
            .matching(NSPredicate(format: "label == %@ AND value == '1'", name)).firstMatch
        XCTAssertTrue(chosen.waitForExistence(timeout: 20), "Setup did not start in \(name)")
    }
}
