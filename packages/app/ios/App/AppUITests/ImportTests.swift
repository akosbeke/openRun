import XCTest

final class ImportTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testImportWaitsForHealthThenListsTheRun() {
        Seeder.clear()
        Seeder.run("outdoorRun")
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)

        XCTAssertTrue(
            app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 20),
            "The Apple Watch permission sheet did not appear")
        // Imports start on open, so give one time to fail before checking that none ran
        Thread.sleep(forTimeInterval: 3)
        XCTAssertFalse(
            app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Runs couldn't be imported")).firstMatch.exists,
            "An import ran before Health was asked")

        allowHealthAndNotifications(app)
        app.terminate()
        app.launch()

        let activity = app.webViews.links["Activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 20), "The Activity tab did not appear")
        activity.tap()
        XCTAssertTrue(app.webViews.staticTexts["5.00 km"].waitForExistence(timeout: 30), "The seeded run is not listed")
        XCTAssertTrue(app.webViews.staticTexts["27:30 · 5:30 /km"].exists, "The run's duration and pace are wrong")
        screenshot("import-activity")
    }

    func testNoImportBeforeHealthIsAsked() {
        Seeder.clear()
        Seeder.run("outdoorRun")
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)

        XCTAssertTrue(
            app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 20),
            "The Apple Watch permission sheet did not appear")
        app.webViews.buttons["Not now"].tap()

        // Imports start on open: reopen, let one run its course, then look for traces of it
        app.terminate()
        app.launch()
        let today = app.webViews.links["Today"]
        XCTAssertTrue(today.waitForExistence(timeout: 20), "Today did not appear after reopening")
        Thread.sleep(forTimeInterval: 5)
        XCTAssertFalse(
            app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "couldn't be imported")).firstMatch.exists,
            "An import failure shows although Health was never asked")

        app.webViews.links["Activity"].tap()
        XCTAssertTrue(app.webViews.staticTexts["No runs yet."].waitForExistence(timeout: 10), "Activity should be empty")
        screenshot("import-not-asked")
    }
}
