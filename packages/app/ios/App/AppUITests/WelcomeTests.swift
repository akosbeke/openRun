import XCTest

// The script starts these without a plan, on a fresh install, so the welcome shows
final class WelcomeTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testContinueAsksThenOpensTodayOnce() {
        let app = launchWelcome()
        // Taps page 1's Continue and answers what iOS asks next: the Watch, Health and notifications
        allowHealthAndNotifications(app)
        // Today opens only once the app has saved that the welcome was seen, so the relaunch finds it
        thisPhoneOnly(app)
        screenshot("welcome-today")

        app.terminate()
        app.launch()
        XCTAssertTrue(
            app.webViews.buttons["Start a plan"].waitForExistence(timeout: 20),
            "The second launch did not open on Today")
        XCTAssertFalse(app.webViews.staticTexts["How openRun works"].exists, "The welcome showed again")
        XCTAssertFalse(app.webViews.staticTexts["Where should your training live?"].exists, "The welcome showed again")
    }

    func testNotNowAsksNothingAndOpensToday() {
        let app = launchWelcome()
        tap(app, "Not now")
        let title = app.webViews.staticTexts["Continue without access?"]
        XCTAssertTrue(title.waitForExistence(timeout: 10), "The Not now sheet did not open")
        _ = restingY(of: title)
        // The sheet's button comes after page 1's button of the same name
        let notNow = app.webViews.buttons.matching(NSPredicate(format: "label == %@", "Not now"))
        XCTAssertTrue(notNow.count >= 1, "The Not now sheet has no Not now")
        notNow.element(boundBy: notNow.count - 1).tap()
        XCTAssertTrue(title.waitForNonExistence(timeout: 10), "The Not now sheet did not close")
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        XCTAssertFalse(springboard.alerts.firstMatch.exists, "iOS asked for a permission after Not now")
        thisPhoneOnly(app)
        XCTAssertFalse(app.webViews.staticTexts["Runs on your Apple Watch"].exists, "The Apple Watch sheet showed")
    }

    private func launchWelcome() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = OpenRunApp.arguments(skipWelcome: false)
        app.launch()
        XCTAssertTrue(
            app.webViews.staticTexts["How openRun works"].waitForExistence(timeout: 20),
            "The first launch did not open on the welcome")
        return app
    }

    // From page 2, where This phone only is chosen first
    private func thisPhoneOnly(_ app: XCUIApplication) {
        XCTAssertTrue(
            app.webViews.staticTexts["Where should your training live?"].waitForExistence(timeout: 20),
            "Page 2 of the welcome did not open")
        tap(app, "Continue")
        XCTAssertTrue(app.webViews.buttons["Start a plan"].waitForExistence(timeout: 20), "Today did not open")
    }
}
