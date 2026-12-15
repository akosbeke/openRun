import XCTest

final class HistoryTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    // The recent run comes from the 14-day import in record-only mode, the old one from the history
    func testProgressCardReadsPastRunsWithoutTheWatch() {
        let app = readPastRuns(["oldRun", "outdoorRun"])
        let web = app.webViews
        XCTAssertTrue(web.staticTexts["10.00 km"].waitForExistence(timeout: 60), "The past run is not listed")
        XCTAssertTrue(web.staticTexts["5.00 km"].waitForExistence(timeout: 30), "The recent run is not listed")
        web.links.matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Run", "10.00 km"))
            .firstMatch.tap()

        XCTAssertTrue(web.staticTexts["Splits"].waitForExistence(timeout: 10), "The past run's track did not load")
        XCTAssertTrue(web.staticTexts["HealthSeeder"].exists, "The source row does not name the seeder")
        screenshot("history-old-run")
    }

    func testOldRunSetsItsRecord() {
        let app = readPastRuns(["oldRun"])
        let web = app.webViews
        XCTAssertTrue(web.staticTexts["10.00 km"].waitForExistence(timeout: 60), "The past run is not listed")
        let allRecords = web.links["All records"]
        XCTAssertTrue(allRecords.waitForExistence(timeout: 20), "The All records link did not appear")
        allRecords.tap()

        XCTAssertTrue(web.staticTexts["Run · HealthSeeder"].waitForExistence(timeout: 10), "The 10K record does not name its run")
        // XCUITest exposes no row elements for the web table, so the time must share the row label's line
        let row = web.staticTexts["10K"]
        XCTAssertTrue(row.exists, "There is no 10K row")
        let time = web.staticTexts.matching(NSPredicate(format: "label MATCHES %@", "^5[45]:[0-9]{2}$")).firstMatch
        XCTAssertTrue(time.exists, "No record has a time near 55:00")
        XCTAssertTrue(
            time.frame.minY < row.frame.maxY && time.frame.maxY > row.frame.minY,
            "The time near 55:00 is not in the 10K row")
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
    }

    func testWatchPermissionAlsoReadsHistory() {
        let app = importScenarios(["oldRun"])
        XCTAssertTrue(app.webViews.staticTexts["10.00 km"].waitForExistence(timeout: 60), "The past run is not listed")
        screenshot("history-watch-path")
    }

    // Skips the Watch sheet, then asks Health from the Activity card. Only the Health sheet follows; no notification alert.
    private func readPastRuns(_ names: [String]) -> XCUIApplication {
        Seeder.clear()
        for name in names { Seeder.run(name) }
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)

        XCTAssertTrue(
            app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 20),
            "The Apple Watch permission sheet did not appear")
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
