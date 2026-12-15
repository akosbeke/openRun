import XCTest

final class ThemeTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
        // System follows the phone's appearance, so fix it to light.
        XCUIDevice.shared.appearance = .light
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
        XCTAssertTrue(app.webViews.links["Settings"].waitForExistence(timeout: 20), "Today did not load after the relaunch")
        Thread.sleep(forTimeInterval: 1)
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
        // The styled radio is exposed as a generic element carrying the option's label.
        let radio = app.webViews.descendants(matching: .other)
            .matching(NSPredicate(format: "label == %@", name)).firstMatch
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
