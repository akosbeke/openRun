import XCTest

// The plugin settles shareFile only when UIKit reports the share sheet gone. These tests drive the
// real sheet: the Settings row must come back, with no failure note, whichever way the sheet ends.
final class ExportTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
        XCUIDevice.shared.appearance = .light
    }

    func testClosingTheShareSheetEnablesTheRowAgain() {
        let app = openSettings()
        tap(app, "Export everything")
        waitForSheet(app)
        screenshot("Share sheet")
        closeSheet(app)
        expectRowBack(app)
    }

    func testCancellingTheFilePickerEnablesTheRowAgain() {
        let app = openSettings()
        tap(app, "Export everything")
        waitForSheet(app)
        chooseSaveToFiles(app)
        let browse = app.buttons["BackButton"].firstMatch
        XCTAssertTrue(browse.waitForExistence(timeout: 10), "The file picker did not open")
        screenshot("File picker")
        browse.tap()
        let cancel = app.buttons["Cancel"].firstMatch
        XCTAssertTrue(cancel.waitForExistence(timeout: 10), "The file picker has no Cancel")
        screenshot("File picker locations")
        cancel.tap()
        // The sheet may be left open or closed after the picker is cancelled
        if sheetIsUp(app) { closeSheet(app) }
        expectRowBack(app)
    }

    func testSavingToOnMyIPhoneEnablesTheRowAgain() {
        let app = openSettings()
        tap(app, "Export everything")
        waitForSheet(app)
        chooseSaveToFiles(app)
        let save = app.buttons["DOCPicker.actionButton"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 10), "The file picker has no Save")
        save.tap()
        // Saved files outlive the app. When the name is taken, iOS 27 cancels the save without a word
        // and leaves the picker open, so save under another name, as the runner would have to
        if !save.waitForNonExistence(timeout: 5) {
            screenshot("File picker when the name is taken")
            let name = app.textFields["DOCPicker.filenameTextField"]
            name.tap() // selects the whole name
            name.typeText("openrun-test-\(Int(Date().timeIntervalSince1970))")
            screenshot("File picker with another name")
            save.tap()
        }
        expectRowBack(app)
    }

    private func openSettings() -> XCUIApplication {
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)
        let notNow = app.webViews.buttons["Not now"]
        if notNow.waitForExistence(timeout: 20) { notNow.tap() }
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Today has no Settings link")
        settings.tap()
        return app
    }

    private func chooseSaveToFiles(_ app: XCUIApplication) {
        let saveToFiles = app.cells["Save to Files"].firstMatch
        XCTAssertTrue(saveToFiles.waitForExistence(timeout: 10), "The sheet has no Save to Files")
        saveToFiles.tap()
    }

    private func sheetIsUp(_ app: XCUIApplication) -> Bool {
        app.otherElements["ActivityListView"].exists
    }

    private func waitForSheet(_ app: XCUIApplication) {
        let sheet = app.otherElements["ActivityListView"]
        XCTAssertTrue(sheet.waitForExistence(timeout: 20), "The share sheet did not open")
    }

    // The compact sheet has no Close button; a tap on the dimmed page above it closes it.
    private func closeSheet(_ app: XCUIApplication) {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap()
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: app.otherElements["ActivityListView"])
        waitForExpectations(timeout: 10)
    }

    // The row is enabled again, nothing says Preparing or failed, and the page still responds.
    private func expectRowBack(_ app: XCUIApplication) {
        let row = app.webViews.buttons["Export everything JSON"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "The Export everything row did not come back")
        let enabled = expectation(for: NSPredicate(format: "isEnabled == true"), evaluatedWith: row)
        wait(for: [enabled], timeout: 20)
        XCTAssertFalse(app.webViews.staticTexts["Preparing…"].exists)
        XCTAssertFalse(app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Couldn't make the file")).firstMatch.exists)
        app.swipeUp()
        screenshot("Settings Your data after the sheet closed")
        app.swipeDown()
        let today = app.webViews.links["Today"].firstMatch
        XCTAssertTrue(today.waitForExistence(timeout: 10), "Settings has no Today link")
        today.tap()
        XCTAssertTrue(app.webViews.links["Settings"].waitForExistence(timeout: 10), "The page did not respond to a tap")
    }
}
