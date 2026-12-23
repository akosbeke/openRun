import Capacitor
import XCTest
@testable import PlansaysCapacitorWatch

final class AppSettingsPluginTests: XCTestCase {
    func testReportsTheRegionOfThePhone() throws {
        let plugin = AppSettingsPlugin()
        XCTAssertTrue(plugin.pluginMethods.contains { $0.name == "region" })
        var resolved: PluginCallResultData?
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: "region", methodName: "region", options: [:],
            success: { result, _ in resolved = result?.data },
            error: { _ in XCTFail("region was rejected") }))
        plugin.region(call)
        let data = try XCTUnwrap(resolved)
        XCTAssertEqual(data["region"] as? String, Locale.current.region?.identifier)
    }

    func testRejectsASharedFileOutsideCaches() throws {
        let plugin = AppSettingsPlugin()
        XCTAssertTrue(plugin.pluginMethods.contains { $0.name == "shareFile" })
        var code: String?
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: "share", methodName: "shareFile",
            options: ["path": "file:///etc/hosts"],
            success: { _, _ in XCTFail("shareFile resolved") },
            error: { code = $0?.code }))
        plugin.shareFile(call)
        XCTAssertEqual(code, "invalidFile")
    }

    func testTapResolves() throws {
        let plugin = AppSettingsPlugin()
        XCTAssertTrue(plugin.pluginMethods.contains { $0.name == "tap" })
        let resolved = expectation(description: "tap resolved")
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: "tap", methodName: "tap", options: [:],
            success: { _, _ in resolved.fulfill() },
            error: { _ in XCTFail("tap was rejected") }))
        plugin.tap(call)
        wait(for: [resolved], timeout: 5)
    }

    func testStatusBarStylesMatchTheirNames() {
        XCTAssertEqual(StatusBarStyle(rawValue: "dark")?.uiStyle, .darkContent)
        XCTAssertEqual(StatusBarStyle(rawValue: "light")?.uiStyle, .lightContent)
        XCTAssertEqual(StatusBarStyle(rawValue: "default")?.uiStyle, .default)
    }

    func testRejectsAnUnknownStatusBarStyle() throws {
        let plugin = AppSettingsPlugin()
        XCTAssertTrue(plugin.pluginMethods.contains { $0.name == "setStatusBar" })
        var code: String?
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: "bar", methodName: "setStatusBar", options: ["style": "pink"],
            success: { _, _ in XCTFail("setStatusBar resolved") },
            error: { code = $0?.code }))
        plugin.setStatusBar(call)
        XCTAssertEqual(code, "invalidStyle")
    }

    func testRejectsAStatusBarStyleWithoutAScreen() throws {
        let plugin = AppSettingsPlugin()
        let rejected = expectation(description: "setStatusBar rejected")
        var code: String?
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: "bar", methodName: "setStatusBar", options: ["style": "dark"],
            success: { _, _ in XCTFail("setStatusBar resolved") },
            error: { code = $0?.code; rejected.fulfill() }))
        plugin.setStatusBar(call)
        wait(for: [rejected], timeout: 5)
        XCTAssertEqual(code, "failed")
    }
}
