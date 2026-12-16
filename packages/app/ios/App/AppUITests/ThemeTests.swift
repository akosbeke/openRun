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

    func testClockIsDarkOverAColouredWorkoutInTheDarkTheme() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        XCTAssertLessThan(backgroundLuminance(), 0.2)
        app.webViews.links["Today"].tap()
        Thread.sleep(forTimeInterval: 1)
        XCTAssertGreaterThan(clockLuminance().max, 0.8, "The clock is not white on Today")
        // Every Sunday has a run
        tap(app, "Sunday")
        app.webViews.links.matching(NSPredicate(format: "label CONTAINS %@", " km")).firstMatch.tap()
        XCTAssertTrue(app.webViews.links["Back to Today"].waitForExistence(timeout: 10), "The workout did not open")
        Thread.sleep(forTimeInterval: 1)
        let overColour = clockLuminance()
        XCTAssertLessThan(overColour.min, 0.15, "The clock is not dark over the workout's colour")
        XCTAssertGreaterThan(overColour.max, 0.6, "The workout's colour is darkened behind the clock")
        app.webViews.links["Back to Today"].tap()
        Thread.sleep(forTimeInterval: 1)
        XCTAssertGreaterThan(clockLuminance().max, 0.8, "The clock did not turn white again")
    }

    private func openToday() -> XCUIApplication {
        let app = OpenRunApp.launchFresh()
        createBasePlan(app)
        let notNow = app.webViews.buttons["Not now"]
        if notNow.waitForExistence(timeout: 20) { notNow.tap() }
        XCTAssertTrue(app.webViews.links["Settings"].waitForExistence(timeout: 10), "Today has no Settings link")
        return app
    }

    private func openSettings() -> XCUIApplication {
        let app = openToday()
        app.webViews.links["Settings"].tap()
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
        let x = image.size.width / 2
        let y = image.size.height - 40 / image.scale
        return luminances(image, in: CGRect(x: x, y: y, width: 1 / image.scale, height: 1 / image.scale))[0]
    }

    // The darkest and the lightest pixel around the clock, beside the Dynamic Island
    private func clockLuminance() -> (min: Double, max: Double) {
        let all = luminances(XCUIScreen.main.screenshot().image, in: CGRect(x: 50, y: 22, width: 50, height: 20))
        return (all.min() ?? -1, all.max() ?? -1)
    }

    // rect is in points
    private func luminances(_ image: UIImage, in rect: CGRect) -> [Double] {
        let width = Int((rect.width * image.scale).rounded()), height = Int((rect.height * image.scale).rounded())
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let context = CGContext(
            data: &bytes, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        let part = image.cgImage!.cropping(to: CGRect(
            x: rect.minX * image.scale, y: rect.minY * image.scale, width: CGFloat(width), height: CGFloat(height)))!
        context.draw(part, in: CGRect(x: 0, y: 0, width: width, height: height))
        return stride(from: 0, to: bytes.count, by: 4).map {
            (0.2126 * Double(bytes[$0]) + 0.7152 * Double(bytes[$0 + 1]) + 0.0722 * Double(bytes[$0 + 2])) / 255
        }
    }
}
