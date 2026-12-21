import XCTest
@testable import OpenrunCapacitorWatch

final class KeyStoreTests: XCTestCase {
    private let store = KeyStore(service: "org.openrun.server.tests", account: "device-key")

    override func setUpWithError() throws {
        try store.delete()
    }

    override func tearDownWithError() throws {
        try store.delete()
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
