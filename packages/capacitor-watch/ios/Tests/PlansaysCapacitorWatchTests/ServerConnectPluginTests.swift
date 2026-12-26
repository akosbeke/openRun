import Capacitor
import XCTest
@testable import PlansaysCapacitorWatch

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

    func testSignInRejectsAnAddressItCannotUse() throws {
        for url in ["file:///etc/hosts", "ftp://example.com/connect", "javascript:alert(1)", "https:///connect"] {
            let code = try rejectCode("signIn", ["url": url, "callbackScheme": "openrun"]) { $0.signIn($1) }
            XCTAssertEqual(code, "invalidUrl", url)
        }
    }

    func testSignInRejectsAMissingScheme() throws {
        let code = try rejectCode("signIn", ["url": "https://example.com/connect"]) { $0.signIn($1) }
        XCTAssertEqual(code, "invalidUrl")
    }

    func testSignInAcceptsAnUppercaseScheme() throws {
        // Past the address checks it fails for lack of a screen, with a message free of the URL
        let rejected = expectation(description: "rejected")
        let plugin = ServerConnectPlugin()
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: "signIn", methodName: "signIn",
            options: ["url": "HTTPS://example.com/connect?code=secret", "callbackScheme": "openrun"],
            success: { _, _ in XCTFail("signIn resolved") },
            error: {
                XCTAssertEqual($0?.code, "failed")
                XCTAssertFalse($0?.message.contains("secret") ?? true)
                rejected.fulfill()
            }))
        plugin.signIn(call)
        wait(for: [rejected], timeout: 5)
    }

    func testSetKeyRejectsAMissingOrEmptyKey() throws {
        for options in [[:], ["key": ""]] as [[String: Any]] {
            let code = try rejectCode("setKey", options) { $0.setKey($1) }
            XCTAssertEqual(code, "invalidKey")
        }
    }

    func testKeysRejectAnUnknownStore() throws {
        let options = ["of": "other", "key": "secret"]
        XCTAssertEqual(try rejectCode("getKey", options) { $0.getKey($1) }, "invalidStore")
        XCTAssertEqual(try rejectCode("setKey", options) { $0.setKey($1) }, "invalidStore")
        XCTAssertEqual(try rejectCode("deleteKey", options) { $0.deleteKey($1) }, "invalidStore")
    }

    func testTheServerAndIntervalsHaveKeysOfTheirOwn() throws {
        let server = try XCTUnwrap(KeyStore.named("server"))
        let intervals = try XCTUnwrap(KeyStore.named("intervals"))
        // A new name would leave the key of a connected phone behind
        XCTAssertEqual([server.service, server.account], ["org.openrun.server", "device-key"])
        XCTAssertEqual([intervals.service, intervals.account], ["run.plansays.intervals", "access"])
    }
}
