import XCTest

// Fresh state comes from scripts/ios-simtest.sh, which reinstalls App before
// each test method. Keep to one launchFresh() per test.
enum PlanSaysRunApp {
    // The region decides the unit the app starts in, and the tests expect km whatever the simulator's region.
    // They read the English texts, whatever the simulator's language.
    // The tests tap right after the launch, and a tap would only end the loading screen.
    static func arguments(locale: String = "en_IE", skipSplash: Bool = true, skipWelcome: Bool = true) -> [String] {
        ["-AppleLanguages", "(en)", "-AppleLocale", locale, "-skipSplash", skipSplash ? "YES" : "NO", "-skipWelcome", skipWelcome ? "YES" : "NO"]
    }

    // Relaunching the returned app keeps its arguments.
    static func launchFresh(locale: String = "en_IE") -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = arguments(locale: locale)
        app.launch()
        return app
    }
}

extension XCTestCase {
    // Option rows are switches or buttons whose accessible name is their label plus a detail line.
    func tap(_ app: XCUIApplication, _ label: String, file: StaticString = #filePath, line: UInt = #line) {
        let match = NSPredicate(
            format: "(elementType == %d OR elementType == %d) AND (label == %@ OR label BEGINSWITH %@)",
            XCUIElement.ElementType.button.rawValue, XCUIElement.ElementType.switch.rawValue, label, label + " ")
        let element = app.webViews.descendants(matching: .any).matching(match).firstMatch
        XCTAssertTrue(element.waitForExistence(timeout: 10), "No button or option \"\(label)\"", file: file, line: line)
        // The Continue footer covers the bottom of the page, so scroll lower rows clear of it.
        if label != "Continue", element.frame.midY > app.frame.height - 170 {
            app.swipeUp()
        }
        element.tap()
    }

    // The fields start filled with defaults, so clear them before typing.
    func enterNumber(_ app: XCUIApplication, field index: Int, _ value: String) {
        replaceText(in: app.webViews.textFields.element(boundBy: index), with: value)
    }

    func replaceText(in field: XCUIElement, with value: String) {
        field.tap()
        let current = (field.value as? String) ?? ""
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count) + value)
    }

    // A seeded run has no plan, so its row's name starts with "Run"
    func firstRunRow(_ app: XCUIApplication, containing text: String? = nil) -> XCUIElement {
        let row = NSPredicate(format: "label BEGINSWITH %@", "Run ")
        let predicate = text.map {
            NSCompoundPredicate(andPredicateWithSubpredicates: [row, NSPredicate(format: "label CONTAINS %@", $0)])
        } ?? row
        return app.webViews.links.matching(predicate).firstMatch
    }

    // From a run's page
    func backToActivity(_ app: XCUIApplication) {
        app.webViews.links["Back to Activity"].tap()
        XCTAssertTrue(firstRunRow(app).waitForExistence(timeout: 10), "Activity did not open again")
    }

    // The script put a plan into the app, so it opens on Today with the Apple Watch sheet up
    func launchWithPlan() -> XCUIApplication {
        let app = PlanSaysRunApp.launchFresh()
        XCTAssertTrue(
            watchSheetTitle(app).waitForExistence(timeout: 20),
            "The Apple Watch permission sheet did not appear; was the plan written by scripts/ios-simtest.sh?")
        return app
    }

    // From Today without a plan. packages/app/scripts/simtestPlan.ts writes the same plan
    func createBasePlan(_ app: XCUIApplication) {
        tap(app, "Start a plan")
        tap(app, "Build a base")
        tap(app, "Continue")
        tap(app, "8 weeks")
        tap(app, "Continue")
        tap(app, "Regular")
        tap(app, "No")
        tap(app, "Continue")
        for day in ["Tuesday", "Thursday", "Saturday", "Sunday"] { tap(app, day) }
        // The second Sunday switch belongs to the long run day picker
        app.webViews.switches.matching(NSPredicate(format: "label == %@", "Sunday")).element(boundBy: 1).tap()
        tap(app, "Continue")
        tap(app, "No recent time")
        enterNumber(app, field: 0, "30")
        enterNumber(app, field: 1, "12")
        app.buttons["Done"].tap()
        tap(app, "Continue")
        tap(app, "Today")
        tap(app, "Continue")
        tap(app, "Off")
        tap(app, "Continue")
        tap(app, "Continue")
        tap(app, "Create plan")
    }

    // Answers the permission prompts after the web sheet's Continue: Watch, Health, then notifications.
    // Each step only if present, so a prompt answered earlier on this simulator does not break the test.
    func allowHealthAndNotifications(_ app: XCUIApplication) {
        let continueButton = app.webViews.buttons["Continue"]
        if continueButton.waitForExistence(timeout: 5) { continueButton.tap() }

        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        var selectedAll = false
        var healthAnsweredAt: Date?
        // Since macOS 27.3 the simulator asks for the Watch before Health; deny it, as the simulator did before.
        // Answer it before the loop: its Allow button would pass for Health's or the notifications' one.
        let watchAlert = springboard.alerts["Connect “Plan Says Run”?"]
        if watchAlert.waitForExistence(timeout: 10) {
            watchAlert.buttons["Don’t Allow"].tap()
            XCTAssertTrue(watchAlert.waitForNonExistence(timeout: 5), "The Watch alert did not close")
        }
        let started = Date()
        while true {
            let notificationAllow = springboard.alerts.buttons["Allow"]
            if notificationAllow.exists {
                notificationAllow.tap()
                return
            }
            if healthAnsweredAt == nil {
                let answered = HealthSheet.advance(app, selectedAll: &selectedAll)
                    || HealthSheet.advance(springboard, selectedAll: &selectedAll)
                if answered { healthAnsweredAt = Date() }
            }
            // The Health sheet takes several seconds to appear; the notification alert follows it closely.
            let waited = healthAnsweredAt.map { -$0.timeIntervalSinceNow > 10 } ?? (-started.timeIntervalSinceNow > 40)
            if waited { return }
            Thread.sleep(forTimeInterval: 0.5)
        }
    }

    // Seeds the scenarios into Health, opens the app with a plan, answers the prompts and opens Activity after the import.
    func importScenarios(_ names: [String]) -> XCUIApplication {
        Seeder.clear()
        for name in names { Seeder.run(name) }
        let app = launchWithPlan()
        allowHealthAndNotifications(app)
        app.terminate()
        app.launch()

        let activity = app.webViews.links["Activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 20), "The Activity tab did not appear")
        activity.tap()
        return app
    }

    // The sheet that asks for the Watch and Health; without a paired Watch it asks for Health alone.
    func watchSheetTitle(_ app: XCUIApplication) -> XCUIElement {
        app.webViews.staticTexts.matching(
            NSPredicate(format: "label IN %@", ["Runs on your Apple Watch", "Your finished runs"])
        ).firstMatch
    }

    // A tap while the sheet still slides in can miss "Not now", so wait for it to rest and check it closed.
    func closeWatchSheet(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let title = watchSheetTitle(app)
        XCTAssertTrue(title.waitForExistence(timeout: 20), "The Apple Watch sheet did not appear", file: file, line: line)
        _ = restingY(of: title)
        app.webViews.buttons["Not now"].tap()
        XCTAssertTrue(title.waitForNonExistence(timeout: 10), "The Apple Watch sheet did not close", file: file, line: line)
    }

    func restingY(of element: XCUIElement) -> CGFloat {
        var last = element.frame.minY
        for _ in 0..<20 {
            Thread.sleep(forTimeInterval: 0.3)
            let now = element.frame.minY
            if now == last { return now }
            last = now
        }
        XCTFail("The sheet did not come to rest")
        return last
    }

    // Opens the app with a plan, then Settings from Today
    func openSettings() -> XCUIApplication {
        let app = launchWithPlan()
        closeWatchSheet(app)
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10), "Today has no Settings link")
        settings.tap()
        return app
    }

    // Opens a Settings subpage ("Your data", "Your server") from Settings. The row's name includes its value,
    // after a space, or after line breaks when the value has a status dot.
    func openSubpage(_ app: XCUIApplication, _ name: String) {
        let row = app.webViews.links.matching(NSPredicate(
            format: "label == %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@", name, name + " ", name + "\n")).firstMatch
        XCTAssertTrue(
            row.waitForExistence(timeout: 10),
            "Settings has no \"\(name)\" row; links: \(app.webViews.links.allElementsBoundByIndex.map(\.label))")
        if !row.isHittable { app.swipeUp() }
        row.tap()
    }

    func openSettingsPage(_ name: String) -> XCUIApplication {
        let app = openSettings()
        openSubpage(app, name)
        return app
    }

    func chooseSaveToFiles(_ app: XCUIApplication) {
        let saveToFiles = app.cells["Save to Files"].firstMatch
        XCTAssertTrue(saveToFiles.waitForExistence(timeout: 10), "The sheet has no Save to Files")
        saveToFiles.tap()
    }

    func sheetIsUp(_ app: XCUIApplication) -> Bool {
        app.otherElements["ActivityListView"].exists
    }

    func waitForSheet(_ app: XCUIApplication) {
        let sheet = app.otherElements["ActivityListView"]
        XCTAssertTrue(sheet.waitForExistence(timeout: 20), "The share sheet did not open")
    }

    // The row is enabled again, and nothing says Preparing or failed.
    func expectExportRowBack(_ app: XCUIApplication) {
        let row = app.webViews.buttons["Export everything JSON"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "The Export everything row did not come back")
        let enabled = expectation(for: NSPredicate(format: "isEnabled == true"), evaluatedWith: row)
        wait(for: [enabled], timeout: 20)
        XCTAssertFalse(app.webViews.staticTexts["Preparing…"].exists)
        XCTAssertFalse(app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Couldn't make the file")).firstMatch.exists)
    }

    func chooseTheme(_ app: XCUIApplication, _ name: String) {
        // A button that is pressed or not is exposed as a switch
        let option = app.webViews.switches.matching(NSPredicate(format: "label == %@", name)).firstMatch
        XCTAssertTrue(option.waitForExistence(timeout: 10), "No theme option \"\(name)\"")
        option.tap()
        Thread.sleep(forTimeInterval: 1)
    }

    // Luminance of the page background, sampled in the margin beside the rows, near the bottom of the screen.
    func backgroundLuminance() -> Double {
        let image = XCUIScreen.main.screenshot().image
        guard let cgImage = image.cgImage else {
            XCTFail("The screenshot has no bitmap")
            return -1
        }
        let x = 12
        let y = cgImage.height - 40
        guard let pixel = cgImage.cropping(to: CGRect(x: x, y: y, width: 1, height: 1)),
              let data = pixel.dataProvider?.data, let bytes = CFDataGetBytePtr(data) else {
            XCTFail("Could not read a pixel")
            return -1
        }
        return (0.2126 * Double(bytes[0]) + 0.7152 * Double(bytes[1]) + 0.0722 * Double(bytes[2])) / 255
    }

    func screenshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
