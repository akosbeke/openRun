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

    func testTakesOverTheChoiceStoredUnderTheOldName() {
        defaults.set("dark", forKey: "openrun.theme")
        XCTAssertEqual(ThemeStore(defaults: defaults).theme, .dark)
        XCTAssertNil(defaults.object(forKey: "openrun.theme"))
        XCTAssertEqual(ThemeStore(defaults: defaults).theme, .dark)
        defaults.set("light", forKey: "openrun.theme")
        XCTAssertEqual(ThemeStore(defaults: defaults).theme, .dark)
    }

    func testUnknownStoredValueIsSystem() {
        defaults.set("sepia", forKey: "plansays.theme")
        XCTAssertEqual(ThemeStore(defaults: defaults).theme, .system)
    }

    func testSystemAfterDarkClearsTheStyle() {
        let store = ThemeStore(defaults: defaults)
        store.set(.dark)
        store.set(.system)
        XCTAssertEqual(store.interfaceStyle, .unspecified)
    }
}
