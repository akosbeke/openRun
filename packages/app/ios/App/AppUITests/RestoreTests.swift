import XCTest

// What the web tests cannot cover: the web view's file input with the real file picker, the files a
// restore stages on disk, and the reload that puts them in place.
final class RestoreTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
        // The exported theme is System, which follows the phone's appearance
        XCUIDevice.shared.appearance = .light
    }

    func testAFileSavedToFilesRestoresThePlanAndSettings() {
        let app = openSettings()
        let name = "openrun-restore-\(Int(Date().timeIntervalSince1970))"
        saveExport(app, as: name)

        // Changed after the export, so only a restore brings the light page back
        app.swipeDown()
        chooseTheme(app, "Dark")
        XCTAssertLessThan(backgroundLuminance(), 0.2)

        tap(app, "Restore from a file")
        pickFile(app, named: name)
        let restore = app.webViews.buttons["Restore"]
        XCTAssertTrue(restore.waitForExistence(timeout: 20), "The preview did not open")
        screenshot("Restore preview")
        let plan = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Base plan")).firstMatch
        XCTAssertTrue(plan.waitForExistence(timeout: 10), "The preview does not name the plan")
        restore.tap()

        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 30), "Today did not open after the restore")
        screenshot("Today after the restore")
        app.webViews.links["Plan"].firstMatch.tap()
        XCTAssertTrue(app.webViews.staticTexts["Base plan"].firstMatch.waitForExistence(timeout: 10), "The plan is not there after the restore")
        app.webViews.links["Today"].firstMatch.tap()
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Today has no Settings link")
        settings.tap()
        XCTAssertTrue(app.webViews.buttons["Restore from a file"].waitForExistence(timeout: 10), "Settings did not open")
        XCTAssertGreaterThan(backgroundLuminance(), 0.8)
    }

    private func saveExport(_ app: XCUIApplication, as name: String) {
        tap(app, "Export everything")
        waitForSheet(app)
        chooseSaveToFiles(app)
        let save = app.buttons["DOCPicker.actionButton"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 20), "The file picker has no Save")
        let field = app.textFields["DOCPicker.filenameTextField"]
        field.tap() // selects the whole name
        field.typeText(name)
        screenshot("File picker with the export's name")
        save.tap()
        XCTAssertTrue(save.waitForNonExistence(timeout: 20), "The file was not saved")
        let row = app.webViews.buttons["Export everything JSON"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "The Export everything row did not come back")
    }

    private func pickFile(_ app: XCUIApplication, named name: String) {
        let file = app.cells.matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
        XCTAssertTrue(file.waitForExistence(timeout: 20), "The file picker does not show the saved file")
        screenshot("File picker with the saved file")
        file.tap()
    }
}
