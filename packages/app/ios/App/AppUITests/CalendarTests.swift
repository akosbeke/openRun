import XCTest

final class CalendarTests: XCTestCase {
    private let calendar = XCUIApplication(bundleIdentifier: "com.apple.mobilecal")

    override func setUp() {
        continueAfterFailure = false
        // Answered by an earlier run on this simulator, iOS would not ask
        XCUIApplication().resetAuthorizationStatus(for: .calendar)
    }

    func testTheCalendarComesWithTheSwitchAndGoesWithIt() {
        let app = openSettings()
        let row = app.webViews.switches["Calendar"]
        XCTAssertTrue(row.waitForExistence(timeout: 10), "Settings has no Calendar switch")
        XCTAssertFalse(isOn(row), "The calendar is on before it was turned on")
        row.tap()

        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons["Allow Full Access"]
        XCTAssertTrue(allow.waitForExistence(timeout: 10), "iOS did not ask for the calendars")
        allow.tap()
        expectSub(app, "Plan Says Run keeps your sessions up to date")
        XCTAssertTrue(isOn(row), "The switch went off after the access was given")
        screenshot("calendar-on")

        openCalendar()
        XCTAssertTrue(listed("Plan Says Run").waitForExistence(timeout: 10), "The Calendar app has no calendar Plan Says Run")
        closeList()
        calendar.buttons["Search"].firstMatch.tap()
        let search = calendar.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 10), "The Calendar app has no search field")
        search.tap()
        search.typeText("Easy run")
        XCTAssertTrue(entry("Easy run").waitForExistence(timeout: 20), "The Calendar app has no session of the plan")
        screenshot("calendar-entries")
        calendar.terminate()

        app.activate()
        XCTAssertTrue(row.waitForExistence(timeout: 10), "Settings did not come back")
        row.tap()
        expectSub(app, "Plan Says Run adds a calendar of its own")
        XCTAssertFalse(isOn(row), "The switch stayed on")

        openCalendar()
        XCTAssertTrue(listed("Plan Says Run").waitForNonExistence(timeout: 10), "The calendar is left after turning it off")
    }

    private func isOn(_ row: XCUIElement) -> Bool {
        (row.value as? String) == "1"
    }

    // The line under the switch says how the calendar stands
    private func expectSub(_ app: XCUIApplication, _ start: String) {
        let sub = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", start)).firstMatch
        XCTAssertTrue(sub.waitForExistence(timeout: 20), "The Calendar row does not say \"\(start)…\"")
    }

    // Opens the Calendar app with its list of calendars
    private func openCalendar() {
        calendar.launch()
        // Its page of news, on the first launch on a simulator
        let news = calendar.buttons["Continue"]
        if news.waitForExistence(timeout: 5) { news.tap() }
        let calendars = calendar.buttons["Calendars"].firstMatch
        XCTAssertTrue(calendars.waitForExistence(timeout: 10), "The Calendar app has no Calendars button")
        calendars.tap()
        XCTAssertTrue(calendar.navigationBars["Calendars"].waitForExistence(timeout: 10), "The list of calendars did not open")
    }

    private func closeList() {
        calendar.navigationBars["Calendars"].buttons["Done"].tap()
    }

    private func listed(_ name: String) -> XCUIElement {
        calendar.cells.containing(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
    }

    private func entry(_ title: String) -> XCUIElement {
        calendar.descendants(matching: .any).matching(NSPredicate(format: "elementType != %d AND label CONTAINS %@", XCUIElement.ElementType.searchField.rawValue, title)).firstMatch
    }
}
