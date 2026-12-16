import XCTest

// Fresh state comes from scripts/ios-simtest.sh, which reinstalls App before
// each test method. Keep to one launchFresh() per test.
enum OpenRunApp {
    // The region decides the unit setup starts in, and the tests expect km whatever the simulator's region.
    static func arguments(locale: String = "en_IE") -> [String] {
        ["-AppleLocale", locale]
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

    // A seeded run has no plan, so its row's name starts with its grey effort shape
    func firstRunRow(_ app: XCUIApplication, containing text: String? = nil) -> XCUIElement {
        let row = NSPredicate(format: "label BEGINSWITH %@", "No effort shape Run")
        let predicate = text.map {
            NSCompoundPredicate(andPredicateWithSubpredicates: [row, NSPredicate(format: "label CONTAINS %@", $0)])
        } ?? row
        return app.webViews.links.matching(predicate).firstMatch
    }

    func createBasePlan(_ app: XCUIApplication) {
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

    // Answers the permission prompts after the web sheet's Continue: Health, then notifications.
    // Each step only if present, so a prompt answered earlier on this simulator does not break the test.
    func allowHealthAndNotifications(_ app: XCUIApplication) {
        let continueButton = app.webViews.buttons["Continue"]
        if continueButton.waitForExistence(timeout: 5) { continueButton.tap() }

        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        var selectedAll = false
        var healthAnsweredAt: Date?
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

    // Seeds the scenarios into Health, creates a plan, answers the prompts and opens Activity after the import.
    func importScenarios(_ names: [String]) -> XCUIApplication {
        Seeder.clear()
        for name in names { Seeder.run(name) }
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)

        XCTAssertTrue(
            app.webViews.staticTexts["Runs on your Apple Watch"].waitForExistence(timeout: 20),
            "The Apple Watch permission sheet did not appear")

        allowHealthAndNotifications(app)
        app.terminate()
        app.launch()

        let activity = app.webViews.links["Activity"]
        XCTAssertTrue(activity.waitForExistence(timeout: 20), "The Activity tab did not appear")
        activity.tap()
        return app
    }

    func screenshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
