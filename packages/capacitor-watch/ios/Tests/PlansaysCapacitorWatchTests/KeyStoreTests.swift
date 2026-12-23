import Security
import XCTest
@testable import PlansaysCapacitorWatch

// Apart from the tests below, which are skipped where the Keychain is closed
final class KeyStoreNameTests: XCTestCase {
    func testKeepsTheNameThatStoredKeysHave() {
        XCTAssertEqual(KeyStore().service, "org.openrun.server")
    }
}

final class KeyStoreTests: XCTestCase {
    private let store = KeyStore(service: "run.plansays.server.tests", account: "device-key")

    override func setUpWithError() throws {
        do {
            try store.delete()
        } catch let error as KeychainError where error.status == errSecMissingEntitlement {
            throw XCTSkip("The Keychain needs an entitlement this test host does not have (-34018)")
        }
    }

    override func tearDownWithError() throws {
        try? store.delete()
    }

    func testSetThenGetReturnsKey() throws {
        try store.set("key-one")
        XCTAssertEqual(try store.get(), "key-one")
    }

    func testSetTwiceKeepsLatest() throws {
        try store.set("key-one")
        try store.set("key-two")
        XCTAssertEqual(try store.get(), "key-two")
    }

    func testDeleteThenGetIsNil() throws {
        try store.set("key-one")
        try store.delete()
        XCTAssertNil(try store.get())
    }

    func testDeleteWhenAbsentSucceeds() throws {
        XCTAssertNoThrow(try store.delete())
        XCTAssertNoThrow(try store.delete())
    }

    func testGetWhenAbsentIsNil() throws {
        XCTAssertNil(try store.get())
    }
}
