import XCTest

final class LaunchTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testTheAppOpensThroughTheLoadingScreen() {
        let app = XCUIApplication()
        app.launchArguments = PlanSaysRunApp.arguments(skipSplash: false)
        app.launch()
        // It waits for the end of the loading screen
        let notNow = app.webViews.buttons["Not now"]
        // Through the native cover's 10 s fallback it would take more than 11 s
        XCTAssertTrue(notNow.waitForExistence(timeout: 9), "The Apple Watch sheet did not appear in time")
        XCTAssertFalse(app.images["LaunchLogo"].exists, "The launch screen still covers the page")
        closeWatchSheet(app)
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Today has no Settings link")
        settings.tap()
        XCTAssertTrue(app.webViews.staticTexts["Appearance"].waitForExistence(timeout: 10), "Settings did not open")
    }
}
