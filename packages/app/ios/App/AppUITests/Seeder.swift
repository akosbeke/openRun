import XCTest

// Drives the HealthSeeder app (installed by scripts/ios-simtest.sh) to write test runs into Health.
enum Seeder {
    static let bundleId = "run.plansays.healthseeder"

    static func run(_ scenario: String, file: StaticString = #filePath, line: UInt = #line) {
        launch(["-scenario", scenario], expecting: scenario, file: file, line: line)
    }

    static func clear(file: StaticString = #filePath, line: UInt = #line) {
        launch(["-clear"], expecting: "clear", file: file, line: line)
    }

    private static func launch(_ arguments: [String], expecting scenario: String, file: StaticString, line: UInt) {
        let seeder = XCUIApplication(bundleIdentifier: bundleId)
        seeder.launchArguments = arguments
        seeder.launch()
        defer { seeder.terminate() }

        let status = seeder.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Seeded: ' OR label BEGINSWITH 'Failed: '")).firstMatch
        var selectedAll = false
        let deadline = Date().addingTimeInterval(40)
        while !status.exists, Date() < deadline {
            HealthSheet.advance(seeder, selectedAll: &selectedAll)
            Thread.sleep(forTimeInterval: 0.5)
        }

        XCTAssertTrue(status.exists, "The seeder did not report a result within 40 s \(seeder.debugDescription)", file: file, line: line)
        XCTAssertEqual(status.label, "Seeded: \(scenario)", file: file, line: line)
    }
}

// The Health authorization sheet, hosted by the app that asks (or by SpringBoard).
enum HealthSheet {
    // One step through the sheet. On iOS 27 it has two pages: Select All, then the allow button
    // ("Continue") below the fold; then a data range choice and Allow. Returns true when it tapped the final Allow.
    @discardableResult
    static func advance(_ host: XCUIApplication, selectedAll: inout Bool) -> Bool {
        let selectAll = host.cells["UIA.Health.AuthSheet.AllCategoryButton"]
        if !selectedAll, selectAll.exists, selectAll.isHittable {
            selectAll.tap()
            selectedAll = true
        }
        let range = host.staticTexts["All Recorded Data and Future Data"]
        if range.exists, range.isHittable, !host.buttons["Allow"].isEnabled {
            range.tap()
        }
        let allow = host.buttons.matching(NSPredicate(
            format: "(label == 'Allow' OR identifier == 'UIA.Health.Allow.Button') AND enabled == true")).firstMatch
        if allow.exists {
            if allow.isHittable {
                // Page 1's button is also "Continue"; only the data range page's "Allow" ends the sheet.
                let finishes = allow.label == "Allow"
                allow.tap()
                return finishes
            }
            host.swipeUp()
        } else if selectedAll, selectAll.exists {
            host.swipeUp()
        }
        return false
    }
}
