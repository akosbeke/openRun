import XCTest

final class LaunchTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testTheAppOpensThroughTheLoadingScreen() {
        let app = XCUIApplication()
        app.launchArguments = OpenRunApp.arguments(skipSplash: false)
        app.launch()
        // It waits for the end of the loading screen
        let notNow = app.webViews.buttons["Not now"]
        XCTAssertTrue(notNow.waitForExistence(timeout: 20), "The Apple Watch sheet did not appear")
        notNow.tap()
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Today has no Settings link")
        settings.tap()
        XCTAssertTrue(app.webViews.staticTexts["Appearance"].waitForExistence(timeout: 10), "Settings did not open")
    }
}
