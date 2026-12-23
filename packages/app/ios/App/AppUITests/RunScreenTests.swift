import XCTest

final class RunScreenTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    // Three runs in one import: without heart rate, indoor, and outdoor with everything
    func testRunScreensShowWhatHealthHas() {
        let app = importScenarios(["noHeartRate", "outdoorRun", "indoorRun"])
        let web = app.webViews
        XCTAssertTrue(web.staticTexts["5.00 km"].waitForExistence(timeout: 30), "The outdoor run is not listed")
        // "." for the no-break space between a number and its unit, which a label may show as a plain one
        XCTAssertTrue(web.staticTexts.matching(NSPredicate(format: "label MATCHES %@", "27:30 · 5:30./km")).firstMatch.exists, "The outdoor run's duration and pace are wrong")
        XCTAssertTrue(web.staticTexts["6.00 km"].waitForExistence(timeout: 10), "The indoor run is not listed")
        XCTAssertTrue(web.staticTexts.matching(NSPredicate(format: "label MATCHES %@", "36:00 · 6:00./km")).firstMatch.exists, "The indoor run's duration and pace are wrong")
        XCTAssertTrue(web.staticTexts["4.00 km"].waitForExistence(timeout: 10), "The run without heart rate is not listed")
        let climbs = web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "climb"))
        XCTAssertTrue(
            web.staticTexts.matching(NSPredicate(format: "label MATCHES %@", ".*120.m climb.*")).firstMatch.exists,
            "The outdoor run's climb is missing from its row")
        XCTAssertEqual(climbs.count, 1, "Only the outdoor run has a climb")
        screenshot("import-activity")

        openRun(app, "6.00 km")
        XCTAssertTrue(web.staticTexts["Heart rate"].waitForExistence(timeout: 10), "The indoor run did not open")
        XCTAssertFalse(web.staticTexts["Splits"].exists, "An indoor run has no splits")
        XCTAssertFalse(web.staticTexts["Climb"].exists, "A run without climb data has no climb figure")
        screenshot("run-indoor")
        backToActivity(app)

        openRun(app, "4.00 km")
        XCTAssertTrue(web.staticTexts["Splits"].waitForExistence(timeout: 10), "The run without heart rate did not open")
        XCTAssertFalse(web.staticTexts["Heart rate"].exists, "A run without heart rate data has no heart rate section")
        screenshot("run-no-hr")
        backToActivity(app)

        openRun(app, "5.00 km")
        XCTAssertTrue(web.staticTexts["175 bpm"].waitForExistence(timeout: 10), "The max heart rate is missing")
        XCTAssertTrue(web.staticTexts["Run"].exists, "The run title is missing")
        XCTAssertFalse(web.staticTexts["Plan vs actual"].exists, "A Workout-app run has no plan")
        XCTAssertTrue(web.staticTexts["Splits"].exists, "The Splits heading is missing")
        XCTAssertTrue(web.staticTexts["Best efforts"].exists, "The Best efforts heading is missing")
        XCTAssertEqual(web.staticTexts.matching(identifier: "5:30").count, 6, "Expected five 5:30 splits and a 5:30 1K best effort")
        XCTAssertFalse(web.staticTexts["1.00"].exists, "The last split is labelled 1.00, not 5")
        XCTAssertTrue(web.staticTexts["6 /10"].exists, "The effort is missing")
        XCTAssertTrue(web.staticTexts["120 m"].exists, "The climb is missing")
        XCTAssertTrue(web.staticTexts["118 m"].exists, "The descent is missing")
        screenshot("run-outdoor-top")

        let setMax = web.links["Set your max heart rate"]
        XCTAssertTrue(setMax.waitForExistence(timeout: 10), "The max heart rate link is missing")
        setMax.tap()
        let field = web.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10), "The max heart rate field is missing")
        replaceText(in: field, with: "190")
        app.buttons["Done"].tap()
        web.links["Back to Run"].firstMatch.tap()

        let zones = web.staticTexts["Zone 1"]
        XCTAssertTrue(zones.waitForExistence(timeout: 10), "The time in zones is missing")
        app.swipeUp()
        screenshot("run-outdoor-zones")
    }

    private func openRun(_ app: XCUIApplication, _ distance: String) {
        let row = firstRunRow(app, containing: distance)
        XCTAssertTrue(row.waitForExistence(timeout: 10), "There is no row for the \(distance) run")
        row.tap()
    }
}
