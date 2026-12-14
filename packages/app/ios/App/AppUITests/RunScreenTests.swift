import XCTest

final class RunScreenTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testOutdoorRunShowsSplitsHeartRateAndZones() {
        let app = importScenarios(["outdoorRun"])
        let web = app.webViews
        let row = web.links.matching(NSPredicate(format: "label BEGINSWITH %@", "Run")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 30), "The seeded run is not listed")
        row.tap()

        XCTAssertTrue(web.staticTexts["Run"].waitForExistence(timeout: 10), "The run title is missing")
        XCTAssertFalse(web.staticTexts["Plan vs actual"].exists, "A Workout-app run has no plan")
        XCTAssertTrue(web.staticTexts["Splits"].exists, "The Splits heading is missing")
        XCTAssertEqual(web.staticTexts.matching(identifier: "5:30").count, 5, "Expected five 5:30 splits")
        XCTAssertTrue(web.staticTexts["175 bpm"].exists, "The max heart rate is missing")
        XCTAssertTrue(web.staticTexts["6 /10"].exists, "The effort is missing")
        screenshot("run-outdoor-top")

        let setMax = web.links["Set your max heart rate"]
        XCTAssertTrue(setMax.waitForExistence(timeout: 10), "The max heart rate link is missing")
        setMax.tap()
        let field = web.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10), "The max heart rate field is missing")
        field.tap()
        let current = (field.value as? String) ?? ""
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count) + "190")
        app.buttons["Done"].tap()
        web.links["Run"].firstMatch.tap()

        let zones = web.images.matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Zone 1", "percent")).firstMatch
        XCTAssertTrue(zones.waitForExistence(timeout: 10), "The zone bar is missing")
        app.swipeUp()
        screenshot("run-outdoor-zones")
    }

    func testIndoorRunHasNoSplits() {
        let app = importScenarios(["indoorRun"])
        let web = app.webViews
        XCTAssertTrue(web.staticTexts["6.00 km"].waitForExistence(timeout: 30), "The seeded run is not listed")
        XCTAssertTrue(web.staticTexts["36:00 · 6:00 /km"].exists, "The run's duration and pace are wrong")
        web.links.matching(NSPredicate(format: "label BEGINSWITH %@", "Run")).firstMatch.tap()

        XCTAssertTrue(web.staticTexts["Heart rate"].waitForExistence(timeout: 10), "The run screen did not open")
        XCTAssertFalse(web.staticTexts["Splits"].exists, "An indoor run has no splits")
        screenshot("run-indoor")
    }

    func testRunWithoutHeartRateHasNoHeartRateSection() {
        let app = importScenarios(["noHeartRate"])
        let web = app.webViews
        XCTAssertTrue(web.staticTexts["4.00 km"].waitForExistence(timeout: 30), "The seeded run is not listed")
        web.links.matching(NSPredicate(format: "label BEGINSWITH %@", "Run")).firstMatch.tap()

        XCTAssertTrue(web.staticTexts["Splits"].waitForExistence(timeout: 10), "The run screen did not open")
        XCTAssertFalse(web.staticTexts["Heart rate"].exists, "A run without heart rate data has no heart rate section")
        screenshot("run-no-hr")
    }
}
