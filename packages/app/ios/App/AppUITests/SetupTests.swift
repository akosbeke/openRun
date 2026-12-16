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

    // WebKit decides between a scroll and a pull on the first moves, which Chromium's tests don't show
    func testASheetIsPulledAway() {
        let app = launchWithPlan()
        let title = app.webViews.staticTexts["Runs on your Apple Watch"]
        let resting = restingY(of: title)

        pull(app.webViews.buttons["Not now"], by: 60)
        XCTAssertTrue(title.exists, "A short pull closed the sheet or pressed the button under the finger")
        XCTAssertEqual(title.frame.minY, resting, accuracy: 1, "The sheet did not spring back")

        pull(title, by: 250)
        XCTAssertTrue(title.waitForNonExistence(timeout: 5), "Pulling the sheet down did not close it")
    }

    // The sheet slides in, so its place counts only once it stays the same
    private func restingY(of element: XCUIElement) -> CGFloat {
        var last = element.frame.minY
        for _ in 0..<20 {
            Thread.sleep(forTimeInterval: 0.3)
            let now = element.frame.minY
            if now == last { return now }
            last = now
        }
        XCTFail("The sheet did not come to rest")
        return last
    }

    // Rests before it lifts, so it is never a flick
    private func pull(_ element: XCUIElement, by dy: CGFloat) {
        let start = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(
            forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: dy)), withVelocity: .default,
            thenHoldForDuration: 0.3)
        Thread.sleep(forTimeInterval: 1)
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
