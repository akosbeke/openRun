import XCTest

// The plugin settles shareFile only when UIKit reports the share sheet gone. These tests drive the
// real sheet: the Settings row must come back, with no failure note, whichever way the sheet ends.
// RestoreTests saves a file through it.
final class ExportTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
        XCUIDevice.shared.appearance = .light
    }

    func testClosingTheSheetOrThePickerEnablesTheRowAgain() {
        let app = openSettingsPage("Your data")
        tap(app, "Export everything")
        waitForSheet(app)
        screenshot("Share sheet")
        closeSheet(app)
        expectRowBack(app, after: "sheet")

        openSubpage(app, "Your data")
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
        expectRowBack(app, after: "picker")
    }

    // The compact sheet has no Close button; a tap on the dimmed page above it closes it.
    private func closeSheet(_ app: XCUIApplication) {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap()
        let gone = NSPredicate(format: "exists == false")
        expectation(for: gone, evaluatedWith: app.otherElements["ActivityListView"])
        waitForExpectations(timeout: 10)
    }

    // The page must also still respond.
    private func expectRowBack(_ app: XCUIApplication, after closed: String) {
        expectExportRowBack(app)
        app.swipeUp()
        screenshot("Settings Your data after the \(closed) closed")
        app.swipeDown()
        let back = app.webViews.links["Back to Settings"].firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 10), "Your data has no link back to Settings")
        back.tap()
        XCTAssertTrue(app.webViews.links["Back to Today"].waitForExistence(timeout: 10), "The page did not respond to a tap")
    }
}
