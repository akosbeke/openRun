import XCTest

final class CalendarTests: XCTestCase {
    // A title only one session of the plan has
    private let session = "Long run, 13 km"
    private let calendar = XCUIApplication(bundleIdentifier: "com.apple.mobilecal")

    override func setUp() {
        continueAfterFailure = false
        // Answered by an earlier run on this simulator, iOS would not ask
        XCUIApplication().resetAuthorizationStatus(for: .calendar)
    }

    // A calendar that is left would change the next run. Asserts nothing, so the first failure stands
    override func tearDown() {
        let refuse = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons["Don’t Allow"]
        if refuse.exists { refuse.tap() }
        calendar.terminate()
        let app = XCUIApplication()
        guard app.state != .notRunning, app.state != .unknown else { return }
        app.activate()
        let row = app.webViews.switches["Sessions in a calendar"]
        guard row.waitForExistence(timeout: 10), isOn(row) else { return }
        tapSwitch(row)
        // The switch goes off before the calendar is removed
        _ = sub(app, "Plan Says Run adds a calendar of its own").waitForExistence(timeout: 10)
        Thread.sleep(forTimeInterval: 2)
    }

    func testTheCalendarComesWithTheSwitchAndGoesWithIt() {
        let app = openSettingsPage("Calendar")
        let row = app.webViews.switches["Sessions in a calendar"]
        XCTAssertTrue(row.waitForExistence(timeout: 10), "The Calendar page has no switch")
        XCTAssertFalse(isOn(row), "The calendar is on before it was turned on")
        tapSwitch(row)

        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons["Allow Full Access"]
        XCTAssertTrue(allow.waitForExistence(timeout: 10), "iOS did not ask for the calendars")
        allow.tap()
        expectSub(app, "Plan Says Run keeps your sessions up to date")
        XCTAssertTrue(isOn(row), "The switch went off after the access was given")
        screenshot("calendar-on")

        openCalendar()
        XCTAssertTrue(listed("Plan Says Run").waitForExistence(timeout: 10), "The Calendar app has no calendar Plan Says Run")
        let found = searchSession()
        screenshot("calendar-entries")
        calendar.terminate()

        // Coming back updates the calendar, which must not add the session again
        app.activate()
        expectSub(app, "Plan Says Run keeps your sessions up to date")
        openCalendar()
        XCTAssertEqual(searchSession(), found, "The session is there another number of times after coming back")
        calendar.terminate()

        app.activate()
        XCTAssertTrue(row.waitForExistence(timeout: 10), "The Calendar page did not come back")
        tapSwitch(row)
        expectSub(app, "Plan Says Run adds a calendar of its own")
        XCTAssertFalse(isOn(row), "The switch stayed on")

        openCalendar()
        XCTAssertTrue(listed("Plan Says Run").waitForNonExistence(timeout: 10), "The calendar is left after turning it off")
    }

    private func isOn(_ row: XCUIElement) -> Bool {
        (row.value as? String) == "1"
    }

    // iOS gives the title and the switch one frame, and tap() can land between them. The switch is in
    // its bottom right corner, 52 by 32
    private func tapSwitch(_ row: XCUIElement) {
        row.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 1)).withOffset(CGVector(dx: -26, dy: -16)).tap()
    }

    // The note under the switch says how the calendar stands
    private func expectSub(_ app: XCUIApplication, _ start: String) {
        XCTAssertTrue(sub(app, start).waitForExistence(timeout: 20), "The Calendar page does not say \"\(start)…\"")
    }

    private func sub(_ app: XCUIApplication, _ start: String) -> XCUIElement {
        app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", start)).firstMatch
    }

    // Opens the Calendar app with its list of calendars
    private func openCalendar() {
        calendar.launch()
        // Its page of news, on the first launch on a simulator
        let news = calendar.buttons["Continue"]
        if news.waitForExistence(timeout: 5) { news.tap() }
        let calendars = calendar.buttons["calendars-button"]
        XCTAssertTrue(calendars.waitForExistence(timeout: 10), "The Calendar app has no Calendars button")
        calendars.tap()
        XCTAssertTrue(calendar.navigationBars["Calendars"].waitForExistence(timeout: 10), "The list of calendars did not open")
    }

    private func closeList() {
        calendar.buttons["done-button"].tap()
    }

    private func listed(_ name: String) -> XCUIElement {
        calendar.cells.containing(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
    }

    // From the list of calendars. How many entries the session has
    private func searchSession() -> Int {
        closeList()
        calendar.buttons["searchbar-button"].tap()
        let search = calendar.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 10), "The Calendar app has no search field")
        search.tap()
        search.typeText(session)
        let entries = entries(session)
        XCTAssertTrue(
            entries.contains { $0.firstMatch.waitForExistence(timeout: 10) }, "The Calendar app has no session of the plan")
        return entries.map(\.count).reduce(0, +)
    }

    // The label is on the cell or button, or on a text inside a cell without one. Not the search field,
    // which holds the same words
    private func entries(_ title: String) -> [XCUIElementQuery] {
        let hasTitle = NSPredicate(format: "label CONTAINS %@", title)
        let labelled = calendar.descendants(matching: .any).matching(NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND label CONTAINS %@",
            XCUIElement.ElementType.cell.rawValue, XCUIElement.ElementType.button.rawValue, title))
        return [labelled, calendar.cells.containing(hasTitle)]
    }
}
