import Capacitor
import XCTest
@testable import OpenrunCapacitorWatch

final class ServerConnectPluginTests: XCTestCase {
    private func rejectCode(_ method: String, _ options: [String: Any], _ run: (ServerConnectPlugin, CAPPluginCall) -> Void) throws -> String? {
        let plugin = ServerConnectPlugin()
        XCTAssertTrue(plugin.pluginMethods.contains { $0.name == method })
        var code: String?
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: method, methodName: method, options: options,
            success: { _, _ in XCTFail("\(method) resolved") },
            error: { code = $0?.code }))
        run(plugin, call)
        return code
    }

    func testSignInRejectsAnAddressThatIsNotHttp() throws {
        let code = try rejectCode("signIn", ["url": "file:///etc/hosts", "callbackScheme": "openrun"]) { $0.signIn($1) }
        XCTAssertEqual(code, "invalidUrl")
    }

    func testSignInRejectsAMissingScheme() throws {
        let code = try rejectCode("signIn", ["url": "https://example.com/connect"]) { $0.signIn($1) }
        XCTAssertEqual(code, "invalidUrl")
    }

    func testSetKeyRejectsAnEmptyKey() throws {
        let code = try rejectCode("setKey", ["key": ""]) { $0.setKey($1) }
        XCTAssertEqual(code, "invalidKey")
    }
}
