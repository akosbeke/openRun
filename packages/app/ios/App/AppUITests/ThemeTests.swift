import XCTest

final class ThemeTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
        // The Settings theme options are relative to the phone's appearance, which these tests fix to light.
        let result = Process()
        result.executableURL = URL(fileURLWithPath: "/usr/bin/xcrun")
        result.arguments = ["simctl", "ui", "booted", "appearance", "light"]
        try? result.run()
        result.waitUntilExit()
    }

    func testDarkThemeTurnsThePageDark() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        XCTAssertLessThan(backgroundLuminance(), 0.2)
    }

    func testDarkThemeSurvivesARelaunch() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        app.terminate()
        app.launch()
        XCTAssertLessThan(backgroundLuminance(), 0.2)
    }

    func testSystemAfterDarkFollowsThePhoneAgain() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        chooseTheme(app, "System")
        XCTAssertGreaterThan(backgroundLuminance(), 0.8)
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

    private func chooseTheme(_ app: XCUIApplication, _ name: String) {
        let radio = app.webViews.radioButtons[name]
        XCTAssertTrue(radio.waitForExistence(timeout: 10), "No theme option \"\(name)\"")
        radio.tap()
        Thread.sleep(forTimeInterval: 1)
    }

    // Luminance of the page background, sampled in a blank strip near the bottom of the screen.
    private func backgroundLuminance() -> Double {
        let image = XCUIScreen.main.screenshot().image
        guard let cgImage = image.cgImage else {
            XCTFail("The screenshot has no bitmap")
            return -1
        }
        let x = cgImage.width / 2
        let y = cgImage.height - 40
        guard let pixel = cgImage.cropping(to: CGRect(x: x, y: y, width: 1, height: 1)),
              let data = pixel.dataProvider?.data, let bytes = CFDataGetBytePtr(data) else {
            XCTFail("Could not read a pixel")
            return -1
        }
        return (0.2126 * Double(bytes[0]) + 0.7152 * Double(bytes[1]) + 0.0722 * Double(bytes[2])) / 255
    }
}
