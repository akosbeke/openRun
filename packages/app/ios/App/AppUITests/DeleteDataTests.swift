import XCTest

// What the web tests cannot cover: the files deleted at the next load, and the native side that keeps
// Health shut until it is allowed again. The script checks the files afterwards.
final class DeleteDataTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testADeleteKeepsHealthRunsAwayUntilAllowed() {
        let app = importScenarios(["outdoorRun"])
        let run = app.webViews.staticTexts["5.00 km"]
        XCTAssertTrue(run.waitForExistence(timeout: 30), "The seeded run is not listed")

        app.webViews.links["Today"].tap()
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Today has no Settings link")
        settings.tap()
        openSubpage(app, "Your data")
        tap(app, "Delete my data")
        let delete = app.webViews.buttons["Delete everything"]
        XCTAssertTrue(delete.waitForExistence(timeout: 10), "The delete sheet did not open")
        screenshot("Delete sheet")
        delete.tap()

        // With the Watch permission denied the message goes on about the Watch
        let deleted = NSPredicate(format: "label BEGINSWITH %@", "Your data is deleted from this iPhone.")
        XCTAssertTrue(
            app.webViews.staticTexts.matching(deleted).firstMatch.waitForExistence(timeout: 30),
            "Today does not say the data is deleted")
        XCTAssertTrue(app.webViews.buttons["Start a plan"].exists, "Today does not offer to start a plan")
        screenshot("Today after the delete")

        createBasePlan(app)
        XCTAssertTrue(
            app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 20),
            "Health was not asked again after the delete")
        // Not now turns the import off as well, so give a wrong one time to run first
        Thread.sleep(forTimeInterval: 5)
        closeWatchSheet(app)

        // Imports start on open: reopen and let one run its course
        app.terminate()
        app.launch()
        let activity = app.webViews.links["Activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 20), "The Activity tab did not appear")
        Thread.sleep(forTimeInterval: 5)
        activity.tap()
        XCTAssertTrue(app.webViews.staticTexts["No runs yet."].waitForExistence(timeout: 10), "Activity should be empty")
        XCTAssertFalse(run.exists, "The run came back from Health before it was allowed")
        screenshot("Activity before Health is allowed again")
    }
}
