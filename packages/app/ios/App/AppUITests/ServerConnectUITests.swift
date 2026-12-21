import XCTest

// Connects to the openRun server scripts/ios-simtest.sh starts in Docker, with the address and the
// runner's sign-in it passes. The script then checks that the server holds the skip. The relaunch
// proves the key comes back from the Keychain: a sync without it ends in "Disconnected".
final class ServerConnectUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testConnectAndSendAChange() throws {
        let env = ProcessInfo.processInfo.environment
        let server = try XCTUnwrap(env["OPENRUN_TEST_SERVER"], "Run this through scripts/ios-simtest.sh, which starts the server")
        let runner = try XCTUnwrap(env["OPENRUN_TEST_RUNNER"])
        let password = try XCTUnwrap(env["OPENRUN_TEST_PASSWORD"])
        let host = try XCTUnwrap(URLComponents(string: server).flatMap { c in c.host.map { "\($0):\(c.port ?? 80)" } })

        let app = openSettingsPage("Your server")
        tap(app, "Connect a server")
        let address = app.webViews.textFields["Server address"]
        XCTAssertTrue(address.waitForExistence(timeout: 10), "The connect sheet did not open")
        address.tap()
        address.typeText(server)
        if app.buttons["Done"].waitForExistence(timeout: 2) { app.buttons["Done"].tap() }
        tap(app, "Continue")
        signIn(app, as: runner, password: password)
        expectUpToDate(app)
        XCTAssertTrue(app.webViews.staticTexts["Signed in as \(runner)"].exists, "Settings does not name the account")
        screenshot("Settings connected")

        scrollUpAndFollow(app, "Back to Settings", leaving: "Back to Settings")
        scrollUpAndFollow(app, "Back to Today", leaving: "Appearance")
        skipAMissedRun(app)
        scrollUpAndFollow(app, "Settings", leaving: "Week")
        openSubpage(app, "Your server")
        expectUpToDate(app)
        screenshot("Settings after the skip")

        app.terminate()
        app.launch()
        if app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 5) { closeWatchSheet(app) }
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 20), "Today did not open after the relaunch")
        settings.tap()
        openSubpage(app, "Your server")
        let syncNow = app.webViews.buttons["Sync now"]
        XCTAssertTrue(syncNow.waitForExistence(timeout: 20), "Settings shows no Sync now after the relaunch")
        reveal(app, syncNow)
        syncNow.tap()
        XCTAssertFalse(app.webViews.staticTexts["Disconnected"].waitForExistence(timeout: 5), "The key did not survive the relaunch")
        expectUpToDate(app)
        screenshot("Settings after the relaunch")

        let disconnectRow = app.webViews.buttons["Disconnect"]
        reveal(app, disconnectRow)
        disconnectRow.tap()
        XCTAssertTrue(app.webViews.staticTexts["Disconnect from \(host)?"].waitForExistence(timeout: 10), "The disconnect sheet did not open")
        // The sheet's button comes after the row of the same name
        let disconnect = app.webViews.buttons.matching(NSPredicate(format: "label == %@", "Disconnect"))
        disconnect.element(boundBy: disconnect.count - 1).tap()
        let connectRow = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Connect a server")).firstMatch
        XCTAssertTrue(connectRow.waitForExistence(timeout: 20), "Settings does not offer Connect a server after the disconnect")
        screenshot("Settings disconnected")
    }

    // The system asks first, then the server's pages open in the sign-in sheet: sign in (skipped when
    // Safari still holds a session), then Connect.
    private func signIn(_ app: XCUIApplication, as runner: String, password: String) {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = springboard.alerts.buttons["Continue"]
        XCTAssertTrue(allow.waitForExistence(timeout: 20), "The system did not ask to use localhost to sign in")
        screenshot("Sign-in prompt")
        allow.tap()

        let first = sheetElement(app, [(.textField, "Username"), (.button, "Connect")], timeout: 30)
        guard var page = first else { return XCTFail("The sign-in sheet did not show the server's page") }
        if page.elementType == .textField {
            screenshot("Sign-in page")
            page.tap()
            page.typeText(runner)
            guard let field = sheetElement(app, [(.secureTextField, "Password")], timeout: 5),
                  let submit = sheetElement(app, [(.button, "Sign in")], timeout: 5)
            else { return XCTFail("The sign-in page has no password field or Sign in") }
            field.tap()
            field.typeText(password)
            submit.tap()
            guard let connect = sheetElement(app, [(.button, "Connect")], timeout: 20) else {
                return XCTFail("The server did not ask to connect the device")
            }
            page = connect
        }
        screenshot("Connect page")
        page.tap()
    }

    // The first of the candidates to show up. The sheet's page belongs to Safari's view service, which
    // some iOS versions show in openRun's tree.
    private func sheetElement(
        _ app: XCUIApplication, _ candidates: [(XCUIElement.ElementType, String)], timeout: TimeInterval
    ) -> XCUIElement? {
        let hosts = [app, XCUIApplication(bundleIdentifier: "com.apple.SafariViewService")]
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            for (type, label) in candidates {
                for host in hosts {
                    let element = host.descendants(matching: type).matching(NSPredicate(format: "label == %@", label)).firstMatch
                    if element.exists { return element }
                }
            }
            Thread.sleep(forTimeInterval: 0.5)
        } while Date() < deadline
        return nil
    }

    private func expectUpToDate(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let status = app.webViews.staticTexts["Up to date"]
        XCTAssertTrue(status.waitForExistence(timeout: 30), "Settings does not show Up to date", file: file, line: line)
        reveal(app, status)
    }

    // The plan started a week ago, so the week before holds runs missed since it started. On a phone
    // the week buttons are hidden, so a swipe on the strip shows the week before
    private func skipAMissedRun(_ app: XCUIApplication) {
        let week = app.webViews.otherElements["Week"]
        XCTAssertTrue(week.waitForExistence(timeout: 10), "Today has no week strip")
        week.swipeRight()
        let missed = app.webViews.switches.matching(NSPredicate(format: "label ENDSWITH %@", ", missed"))
        var day: XCUIElement?
        let deadline = Date().addingTimeInterval(10)
        while day == nil, Date() < deadline {
            day = missed.allElementsBoundByIndex.first(where: \.isHittable)
            if day == nil { Thread.sleep(forTimeInterval: 0.5) }
        }
        guard let day else { return XCTFail("The week before shows no missed run") }
        day.tap()
        tap(app, "Log run")
        sheetButton(app, "Skipped").tap()
        sheetButton(app, "No time").tap()
        screenshot("Skip log")
        sheetButton(app, "Save").tap()
        XCTAssertTrue(app.webViews.staticTexts["Log run"].waitForNonExistence(timeout: 10), "The log sheet did not close")
    }

    // A pressed-or-not button is exposed as a switch
    private func sheetButton(_ app: XCUIApplication, _ label: String) -> XCUIElement {
        let match = NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND label == %@",
            XCUIElement.ElementType.button.rawValue, XCUIElement.ElementType.switch.rawValue, label)
        let element = app.webViews.descendants(matching: .any).matching(match).firstMatch
        XCTAssertTrue(element.waitForExistence(timeout: 10), "The log sheet has no \"\(label)\"")
        return element
    }

    // A tap while the page still scrolls only stops the scroll, so the link is followed once it rests
    private func scrollUpAndFollow(_ app: XCUIApplication, _ link: String, leaving marker: String) {
        app.swipeDown()
        let element = app.webViews.links[link]
        XCTAssertTrue(element.waitForExistence(timeout: 10), "There is no \(link) link")
        _ = restingY(of: element)
        element.tap()
        let left = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", marker)).firstMatch
        XCTAssertTrue(left.waitForNonExistence(timeout: 10), "\(link) did not open")
    }

    private func reveal(_ app: XCUIApplication, _ element: XCUIElement) {
        for _ in 0..<3 where !element.isHittable || element.frame.maxY > app.frame.height - 100 {
            app.swipeUp()
        }
    }
}
