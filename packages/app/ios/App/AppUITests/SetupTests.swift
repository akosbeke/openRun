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
        closeWatchSheet(app)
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

    // A synthetic drag can't complete an edge swipe, so this reads the switches instead; the swipe
    // itself is checked on the phone
    func testTheSwipeBackIsOnOnlyWhereBackGoesBack() {
        let app = XCUIApplication()
        app.launchArguments = OpenRunApp.arguments() + ["-showSwipeBack", "YES"]
        app.launch()
        let swipe = app.otherElements["swipeBack"]
        XCTAssertTrue(swipe.waitForExistence(timeout: 20), "The app shows no swipe state")
        // The Apple Watch sheet is up over Today. With no edge swipe found the state reads on, which fails here
        expectSwipe(swipe, "back off, forward off")
        closeWatchSheet(app)
        expectSwipe(swipe, "back off, forward off")

        app.webViews.links["Settings"].tap()
        expectSwipe(swipe, "back on, forward off")
        openSubpage(app, "Your data")
        expectSwipe(swipe, "back on, forward off")
        tap(app, "Delete my data")
        let cancel = app.webViews.buttons["Cancel"]
        XCTAssertTrue(cancel.waitForExistence(timeout: 10), "The delete sheet did not open")
        expectSwipe(swipe, "back off, forward off")
        cancel.tap()
        XCTAssertTrue(cancel.waitForNonExistence(timeout: 10), "The delete sheet did not close")
        expectSwipe(swipe, "back on, forward off")

        app.webViews.links["Back to Settings"].tap()
        expectSwipe(swipe, "back on, forward off")
        app.webViews.links["Back to Today"].tap()
        expectSwipe(swipe, "back off, forward off")
    }

    private func expectSwipe(_ swipe: XCUIElement, _ state: String, file: StaticString = #filePath, line: UInt = #line) {
        let shown = expectation(for: NSPredicate(format: "value == %@", state), evaluatedWith: swipe)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 10), .completed,
                       "The swipe is \(swipe.value ?? "unknown"), not \(state)", file: file, line: line)
    }

    // The sheet slides in, so its place counts only once it stays the same
    // Rests before it lifts, so it is never a flick
    private func pull(_ element: XCUIElement, by dy: CGFloat) {
        let start = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(
            forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: dy)), withVelocity: .default,
            thenHoldForDuration: 0.3)
        Thread.sleep(forTimeInterval: 1)
    }

    // Also shows that the locale launchFresh() sets reaches the app's region
    func testTheRegionPicksTheUnitTheAppStartsIn() {
        let app = OpenRunApp.launchFresh(locale: "en_US")
        expectUnit(app, "miles")

        app.launchArguments = OpenRunApp.arguments()
        app.launch()
        expectUnit(app, "km")
    }

    // Opens Settings from Today without a plan, where the units are
    private func expectUnit(_ app: XCUIApplication, _ name: String) {
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 20), "Today has no Settings link")
        settings.tap()
        // A button that is pressed or not is exposed as a switch, with the value "1" when pressed
        let chosen = app.webViews.switches
            .matching(NSPredicate(format: "label == %@ AND value == '1'", name)).firstMatch
        XCTAssertTrue(chosen.waitForExistence(timeout: 20), "Settings did not start in \(name)")
    }
}
