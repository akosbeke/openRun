import Security
import XCTest
@testable import PlansaysCapacitorWatch

// Apart from the tests below, which are skipped where the Keychain is closed
final class KeyStoreNameTests: XCTestCase {
    func testKeepsTheNameThatStoredKeysHave() {
        XCTAssertEqual(KeyStore().service, "run.plansays.server")
        XCTAssertEqual(KeyStore().oldService, "org.openrun.server")
    }
}

final class KeyStoreTests: XCTestCase {
    private let store = KeyStore(
        service: "run.plansays.server.tests", account: "device-key", oldService: "org.openrun.server.tests")
    // As version 1.0.1 used it
    private let old = KeyStore(service: "org.openrun.server.tests", account: "device-key", oldService: nil)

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

    func testTakesOverAKeyStoredUnderTheOldName() throws {
        try old.set("key-one")
        XCTAssertEqual(try store.get(), "key-one")
        XCTAssertNil(try old.get())
        XCTAssertEqual(try store.get(), "key-one")
    }

    func testAKeyUnderTheNewNameWins() throws {
        try store.set("new")
        try old.set("old")
        XCTAssertEqual(try store.get(), "new")
        XCTAssertNil(try old.get())
    }

    func testDeletesAKeyStoredUnderTheOldName() throws {
        try old.set("key-one")
        try store.delete()
        XCTAssertNil(try old.get())
        XCTAssertNil(try store.get())
    }

    func testGetWhenAbsentIsNil() throws {
        XCTAssertNil(try store.get())
    }
}
