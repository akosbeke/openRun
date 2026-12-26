import Capacitor
import JavaScriptCore
import XCTest
@testable import PlansaysCapacitorWatch

extension NativeLanguage {
    // As the app hands it over
    static let hungarian = NativeLanguage(
        language: "hu", chosen: "hu",
        missedRuns: MissedRuns(
            title: "Nézd át a naplódat",
            body: "Lehet, hogy néhány futásod hiányzik a Plan Says Runból. Ellenőrizd a naplódat eddig az időpontig: {day}, {time}.",
            dayFormat: "MMMM d., EEEE", timeFormat: "H:mm"))
}

final class LanguageStoreTests: XCTestCase {
    private var suite: String!
    private var defaults: UserDefaults!

    override func setUp() {
        suite = "LanguageStoreTests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
    }

    func testSpeaksEnglishUntilTheAppHandsOverItsWords() {
        XCTAssertEqual(LanguageStore(defaults: defaults).words, .english)
    }

    func testKeepsTheWordsAcrossLaunches() throws {
        try LanguageStore(defaults: defaults).set(.hungarian)
        XCTAssertEqual(LanguageStore(defaults: defaults).words, .hungarian)
        try LanguageStore(defaults: defaults).set(.english)
        XCTAssertEqual(LanguageStore(defaults: defaults).words, .english)
    }

    func testTakesOverTheWordsStoredUnderTheOldName() throws {
        defaults.set(try JSONEncoder().encode(NativeLanguage.hungarian), forKey: "openrun.language")
        XCTAssertEqual(LanguageStore(defaults: defaults).words, .hungarian)
        XCTAssertNil(defaults.object(forKey: "openrun.language"))
    }

    func testSpeaksEnglishWhenTheStoredWordsCannotBeRead() {
        defaults.set(Data("{\"language\":\"hu\"}".utf8), forKey: "plansays.language")
        XCTAssertEqual(LanguageStore(defaults: defaults).words, .english)
    }

    func testRefusesWhatIsNotJSON() {
        XCTAssertThrowsError(try NativeLanguage(["language": "hu", "missedRuns": Date()]))
    }

    func testTellsThePageTheLanguagesOfThePhoneAndTheChosenOne() throws {
        let store = LanguageStore(defaults: defaults)
        let page = try XCTUnwrap(JSContext())
        page.evaluateScript("var window = this")
        page.evaluateScript(try store.pageScript(phone: ["de-DE", "hu-HU"]))
        XCTAssertEqual(
            page.evaluateScript("JSON.stringify(plansaysPhone)").toString(), #"{"languages":["de-DE","hu-HU"]}"#)

        try store.set(.hungarian)
        page.evaluateScript(try store.pageScript(phone: ["en-IE"]))
        XCTAssertEqual(page.evaluateScript("plansaysPhone.chosen").toString(), "hu")
        XCTAssertEqual(page.evaluateScript("plansaysPhone.languages.join()").toString(), "en-IE")
        XCTAssertNil(page.exception)
    }

    func testRejectsWordsThatAreNotWhole() throws {
        let plugin = AppSettingsPlugin()
        XCTAssertTrue(plugin.pluginMethods.contains { $0.name == "setLanguage" })
        for options in [[:], ["language": "hu", "missedRuns": ["title": "Nézd át a naplódat"]]] as [[String: Any]] {
            var code: String?
            let call = try XCTUnwrap(CAPPluginCall(
                callbackId: "language", methodName: "setLanguage", options: options,
                success: { _, _ in XCTFail("setLanguage resolved") },
                error: { code = $0?.code }))
            plugin.setLanguage(call)
            XCTAssertEqual(code, "invalidLanguage")
        }
    }

    func testReadsTheWordsOfTheApp() throws {
        let words = ["title": "T", "body": "B {day} {time}", "dayFormat": "EEEE", "timeFormat": "H:mm"]
        let sent: [String: Any] = ["language": "hu", "missedRuns": words]
        XCTAssertEqual(
            try NativeLanguage(sent),
            NativeLanguage(
                language: "hu", chosen: nil,
                missedRuns: .init(title: "T", body: "B {day} {time}", dayFormat: "EEEE", timeFormat: "H:mm")))
    }
}
