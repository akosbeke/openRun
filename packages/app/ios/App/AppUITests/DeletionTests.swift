import XCTest

final class DeletionTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testRunDeletedInHealthDisappears() {
        let app = importScenarios(["outdoorRun"])
        XCTAssertTrue(app.webViews.staticTexts["5.00 km"].waitForExistence(timeout: 30), "The seeded run is not listed")

        app.terminate()
        Seeder.run("deleteLast")
        app.launch()
        let activity = app.webViews.links["Activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 20), "The Activity tab did not appear")
        activity.tap()

        XCTAssertTrue(
            app.webViews.staticTexts["No runs yet."].waitForExistence(timeout: 30),
            "The run deleted in Health is still listed")
        screenshot("deleted-in-health")
    }

    func testDeleteRunInOpenRun() {
        let app = importScenarios(["outdoorRun"])
        let web = app.webViews
        let row = web.links.matching(NSPredicate(format: "label BEGINSWITH %@", "Run")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 30), "The seeded run is not listed")
        row.tap()

        let delete = web.buttons["Delete run"]
        XCTAssertTrue(delete.waitForExistence(timeout: 10), "The Delete run button is missing")
        delete.tap()
        XCTAssertTrue(web.staticTexts["Delete this run?"].waitForExistence(timeout: 10), "The delete sheet did not open")
        screenshot("delete-sheet")
        web.buttons["Delete"].tap()

        XCTAssertTrue(web.staticTexts["No runs yet."].waitForExistence(timeout: 10), "The run is still listed after deleting")

        app.terminate()
        app.launch()
        let activity = web.links["Activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 20), "The Activity tab did not appear after reopening")
        activity.tap()
        XCTAssertTrue(web.staticTexts["No runs yet."].waitForExistence(timeout: 10), "The deleted run came back after reopening")
        // The import must not bring a run back that was deleted here
        Thread.sleep(forTimeInterval: 5)
        XCTAssertTrue(web.staticTexts["No runs yet."].exists, "The deleted run was imported again")
    }
}
