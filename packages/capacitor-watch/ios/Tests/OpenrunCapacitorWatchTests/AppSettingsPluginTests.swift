import Capacitor
import XCTest
@testable import OpenrunCapacitorWatch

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
}
