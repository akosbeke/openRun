import UIKit
import XCTest
@testable import PlansaysCapacitorWatch

final class ThemeStoreTests: XCTestCase {
    private var suite: String!
    private var defaults: UserDefaults!

    override func setUp() {
        suite = "ThemeStoreTests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
    }

    func testStartsAsSystemWhenNothingStored() {
        let store = ThemeStore(defaults: defaults)
        XCTAssertEqual(store.theme, .system)
        XCTAssertEqual(store.interfaceStyle, .unspecified)
    }

    func testRemembersTheChoiceAcrossInstances() {
        ThemeStore(defaults: defaults).set(.dark)
        let store = ThemeStore(defaults: defaults)
        XCTAssertEqual(store.theme, .dark)
        XCTAssertEqual(store.interfaceStyle, .dark)
    }

    func testUnknownStoredValueIsSystem() {
        defaults.set("sepia", forKey: "openrun.theme")
        XCTAssertEqual(ThemeStore(defaults: defaults).theme, .system)
    }

    func testSystemAfterDarkClearsTheStyle() {
        let store = ThemeStore(defaults: defaults)
        store.set(.dark)
        store.set(.system)
        XCTAssertEqual(store.interfaceStyle, .unspecified)
    }
}
