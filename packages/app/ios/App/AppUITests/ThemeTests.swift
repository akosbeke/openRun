import XCTest

final class ThemeTests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
        // System follows the phone's appearance, so fix it to light.
        XCUIDevice.shared.appearance = .light
    }

    func testDarkThemeSurvivesARelaunch() {
        let app = openSettings()
        chooseTheme(app, "Dark")
        XCTAssertLessThan(backgroundLuminance(), 0.2)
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
        app.webViews.links["Back to Today"].tap()
        Thread.sleep(forTimeInterval: 1)
        XCTAssertGreaterThan(clockLuminance().max, 0.8, "The clock is not white on Today")
        // A first week has a run on Saturday, unless the plan starts on the Sunday
        tap(app, Calendar.current.component(.weekday, from: Date()) == 1 ? "Sunday" : "Saturday")
        // "." for the no-break space between a number and its unit, which a label may show as a plain one
        app.webViews.links.matching(NSPredicate(format: "label MATCHES %@", ".*[0-9].km.*")).firstMatch.tap()
        XCTAssertTrue(app.webViews.links["Back to Today"].waitForExistence(timeout: 10), "The workout did not open")
        Thread.sleep(forTimeInterval: 1)
        let overColour = clockLuminance()
        XCTAssertLessThan(overColour.min, 0.15, "The clock is not dark over the workout's colour")
        XCTAssertGreaterThan(overColour.max, 0.6, "The workout's colour is darkened behind the clock")
        app.webViews.links["Back to Today"].tap()
        Thread.sleep(forTimeInterval: 1)
        XCTAssertGreaterThan(clockLuminance().max, 0.8, "The clock did not turn white again")
    }

    func testTextFollowsTheSizeSetOnThePhone() {
        let app = openSettings()
        let normal = settingsTextHeight(app, size: "UICTContentSizeCategoryL")
        let large = settingsTextHeight(app, size: "UICTContentSizeCategoryAccessibilityL")
        XCTAssertGreaterThan(large, normal * 1.5, "The text is \(large) high at the large size and \(normal) at the normal one")
    }

    // Opens the app again as on a phone with this text size
    private func settingsTextHeight(_ app: XCUIApplication, size: String) -> CGFloat {
        app.terminate()
        app.launchArguments = PlanSaysRunApp.arguments() + ["-UIPreferredContentSizeCategoryName", size]
        app.launch()
        let settings = app.webViews.links["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 20), "Today did not load after the relaunch")
        settings.tap()
        let text = app.webViews.staticTexts["Appearance"]
        XCTAssertTrue(text.waitForExistence(timeout: 10), "Settings has no Appearance")
        screenshot(size)
        return text.frame.height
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
