import XCTest

final class HistoryTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    // The recent run comes from the 14-day import in record-only mode, the old one from the history
    func testPastRunsAreReadAndSetRecords() {
        let app = readPastRuns(["oldRun", "outdoorRun"])
        let web = app.webViews
        XCTAssertTrue(web.staticTexts["10.00 km"].waitForExistence(timeout: 60), "The past run is not listed")
        XCTAssertTrue(web.staticTexts["5.00 km"].waitForExistence(timeout: 30), "The recent run is not listed")
        firstRunRow(app, containing: "10.00 km").tap()
        XCTAssertTrue(web.staticTexts["Splits"].waitForExistence(timeout: 10), "The past run's track did not load")
        XCTAssertTrue(web.staticTexts["HealthSeeder"].exists, "The source row does not name the seeder")
        screenshot("history-old-run")
        backToActivity(app)

        openRecordsWithTenK(app)
        XCTAssertTrue(web.staticTexts["No run this long yet"].exists, "The half marathon row should have no run yet")
        screenshot("history-old-run-record")
    }

    func testOverlappingCopiesShowOnce() {
        let app = readPastRuns(["oldRun", "oldRunCopy"])
        let web = app.webViews
        XCTAssertTrue(web.staticTexts["10.00 km"].waitForExistence(timeout: 60), "The past run is not listed")
        XCTAssertEqual(web.staticTexts.matching(identifier: "10.00 km").count, 1, "The run is listed more than once")
        XCTAssertFalse(web.staticTexts["9.95 km"].exists, "The shorter copy is listed")
        screenshot("history-copies")

        // Both copies come from one app, so Health adds their distance samples up
        openRecordsWithTenK(app)
        screenshot("history-copies-record")
    }

    // Such a run has no distance of its own, but its track is found by time
    func testRunWithoutLinkedSamplesSetsRecords() {
        let app = readPastRuns(["oldRunUnlinked"])
        openRecordsWithTenK(app)
        screenshot("history-unlinked-record")
    }

    func testWatchPermissionAlsoReadsHistory() {
        let app = importScenarios(["oldRun"])
        XCTAssertTrue(app.webViews.staticTexts["10.00 km"].waitForExistence(timeout: 60), "The past run is not listed")
        screenshot("history-watch-path")
    }

    private func openRecordsWithTenK(_ app: XCUIApplication) {
        let web = app.webViews
        let records = web.links["Records"]
        XCTAssertTrue(records.waitForExistence(timeout: 20), "The Records link did not appear")
        records.tap()

        // One link per record: its label holds the distance, the run and the time
        let tenK = web.links.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@ AND label MATCHES %@", "10K", "Run · HealthSeeder", ".*5[45]:[0-9]{2}.*")).firstMatch
        XCTAssertTrue(tenK.waitForExistence(timeout: 10), "The 10K record is not one link with its run and a time near 55:00")
    }

    // Skips the Watch sheet, then asks Health from the Activity card. Only the Health sheet follows; no notification alert.
    private func readPastRuns(_ names: [String]) -> XCUIApplication {
        Seeder.clear()
        for name in names { Seeder.run(name) }
        let app = launchWithPlan()
        app.webViews.buttons["Not now"].tap()

        let activity = app.webViews.links["Activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 20), "The Activity tab did not appear")
        activity.tap()
        tap(app, "Read my runs")

        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        var selectedAll = false
        var answered = false
        let deadline = Date().addingTimeInterval(40)
        while !answered, Date() < deadline {
            answered = HealthSheet.advance(app, selectedAll: &selectedAll)
                || HealthSheet.advance(springboard, selectedAll: &selectedAll)
            if !answered { Thread.sleep(forTimeInterval: 0.5) }
        }
        XCTAssertTrue(answered, "The Health sheet was not answered within 40 s")
        return app
    }
}
