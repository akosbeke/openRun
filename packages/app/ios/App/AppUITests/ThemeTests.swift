import XCTest

final class ThemeTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
        // System follows the phone's appearance, so fix it to light.
        XCUIDevice.shared.appearance = .light
    }

    func testDarkThemeTurnsThePageDark() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        XCTAssertLessThan(backgroundLuminance(), 0.2)
    }

    func testDarkThemeSurvivesARelaunch() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        app.terminate()
        app.launch()
        XCTAssertTrue(app.webViews.links["Settings"].waitForExistence(timeout: 20), "Today did not load after the relaunch")
        Thread.sleep(forTimeInterval: 1)
        XCTAssertLessThan(backgroundLuminance(), 0.2)
    }

    func testSystemAfterDarkFollowsThePhoneAgain() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        chooseTheme(app, "System")
        XCTAssertGreaterThan(backgroundLuminance(), 0.8)
    }
}
