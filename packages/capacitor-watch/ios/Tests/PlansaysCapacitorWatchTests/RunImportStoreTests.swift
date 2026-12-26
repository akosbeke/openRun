import XCTest
@testable import PlansaysCapacitorWatch

private let day: TimeInterval = 24 * 60 * 60
private let t0 = Date(timeIntervalSince1970: 1_000_000_000)

final class RunImportStoreTests: XCTestCase {
    private var directory: URL!

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    }

    override func tearDownWithError() throws {
        if FileManager.default.fileExists(atPath: directory.path) {
            try FileManager.default.removeItem(at: directory)
        }
    }

    func testPrunesHandledIdsOlderThan14Days() throws {
        let store = RunImportStore(directory: directory)
        try store.markHandled(["old": t0.addingTimeInterval(-10 * day), "recent": t0.addingTimeInterval(-1 * day)], now: t0)
        try store.markHandled(["new": t0.addingTimeInterval(5 * day)], now: t0.addingTimeInterval(5 * day))
        XCTAssertEqual(try RunImportStore(directory: directory).handledIds(), ["recent", "new"])
    }

    func testPersistsEnabledFlag() throws {
        XCTAssertTrue(try RunImportStore(directory: directory).enabled())
        try RunImportStore(directory: directory).setEnabled(false)
        XCTAssertFalse(try RunImportStore(directory: directory).enabled())
    }

    func testBirthDateIsReadOnlyWhileTheImportIsOnAndAllowed() throws {
        let store = RunImportStore(directory: directory)
        XCTAssertTrue(try store.birthDateReadable())
        try store.setEnabled(false)
        XCTAssertFalse(try store.birthDateReadable())
        try store.setEnabled(true)
        try store.reset()
        XCTAssertFalse(try store.birthDateReadable())
    }

    func testBirthDateIsReadableAgainOnceReadingBackIsAllowed() throws {
        let store = RunImportStore(directory: directory)
        try store.reset()
        try store.historyAllowed()
        XCTAssertEqual(try store.askAgain(), .readBack)
        XCTAssertFalse(try store.birthDateReadable())
        try store.readBackAllowed()
        XCTAssertTrue(try store.birthDateReadable())
    }

    func testKeepsHandledIdsWhenTheFlagChanges() throws {
        let store = RunImportStore(directory: directory)
        try store.markHandled(["a": t0], now: t0)
        try store.setEnabled(false)
        XCTAssertEqual(try store.handledIds(), ["a"])
    }

    func testDeletionAnchorStartsEmpty() throws {
        XCTAssertNil(try RunImportStore(directory: directory).deletionAnchor())
    }

    func testDeletionAnchorRoundTrips() throws {
        try RunImportStore(directory: directory).setDeletionAnchor(Data([1, 2, 3]))
        XCTAssertEqual(try RunImportStore(directory: directory).deletionAnchor(), Data([1, 2, 3]))
    }

    func testDeletionAnchorSurvivesMarkHandled() throws {
        let store = RunImportStore(directory: directory)
        try store.setDeletionAnchor(Data([4, 5]))
        try store.markHandled(["a": t0], now: t0)
        XCTAssertEqual(try RunImportStore(directory: directory).deletionAnchor(), Data([4, 5]))
        XCTAssertEqual(try store.handledIds(), ["a"])
    }

    func testTakesOverTheFolderOfAnOlderVersion() throws {
        let old = directory.appendingPathComponent("old", isDirectory: true)
        let new = directory.appendingPathComponent("new", isDirectory: true)
        try RunImportStore(directory: old, now: { t0 }).setEnabled(false)
        let store = RunImportStore(directory: new, oldDirectory: old, now: { t0 })
        XCTAssertFalse(try store.enabled())
        XCTAssertFalse(FileManager.default.fileExists(atPath: old.path))
        try store.setEnabled(true)

        // An older version was installed again: its record stays aside until a reset
        try RunImportStore(directory: old, now: { t0 }).setEnabled(false)
        XCTAssertTrue(try store.enabled())
        XCTAssertTrue(FileManager.default.fileExists(atPath: old.path))
        try store.reset()
        XCTAssertFalse(FileManager.default.fileExists(atPath: old.path))
    }

    func testSharedStoreLivesOutsideTheWebStorageFolder() {
        let path = RunImportStore.shared.file.path
        XCTAssertTrue(path.hasSuffix("/Library/plansays-native/run-import.json"), path)
    }

    private func writeFile(_ text: String) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try Data(text.utf8).write(to: directory.appendingPathComponent("run-import.json"))
    }

    func testACorruptFileIsMovedAsideAndTheImportStaysOn() throws {
        try writeFile("not json")
        let store = RunImportStore(directory: directory, now: { t0 })
        XCTAssertTrue(try store.enabled())
        let aside = try String(contentsOf: directory.appendingPathComponent("run-import.corrupt.json"), encoding: .utf8)
        XCTAssertEqual(aside, "not json")
        XCTAssertTrue(try RunImportStore(directory: directory).enabled())
    }

    func testACorruptFileReplacesAnOlderOneMovedAside() throws {
        try writeFile("older")
        _ = try RunImportStore(directory: directory).enabled()
        try writeFile("newer")
        _ = try RunImportStore(directory: directory).enabled()
        let aside = try String(contentsOf: directory.appendingPathComponent("run-import.corrupt.json"), encoding: .utf8)
        XCTAssertEqual(aside, "newer")
    }

    func testWorkoutsEndingBeforeTheRecoveryCountAsHandled() throws {
        try writeFile("{")
        XCTAssertEqual(try RunImportStore(directory: directory, now: { t0 }).handledBefore(), t0)
        XCTAssertEqual(try RunImportStore(directory: directory).handledBefore(), t0)
    }

    func testRecoveryIsReportedOnce() throws {
        try writeFile("{\"enabled\": 1}")
        var reported: [Date] = []
        let store = RunImportStore(directory: directory, now: { t0 }, onRecover: { reported.append($0) })
        XCTAssertTrue(try store.enabled())
        XCTAssertEqual(try store.handledIds(), [])
        XCTAssertEqual(reported, [t0])
    }

    func testRecoveryReportMayUseTheStore() throws {
        try writeFile("{")
        var store: RunImportStore!
        var enabledWhenReported: Bool?
        store = RunImportStore(directory: directory, now: { t0 }, onRecover: { _ in
            enabledWhenReported = try? store.enabled()
        })
        _ = try store.enabled()
        XCTAssertEqual(enabledWhenReported, true)
    }

    func testAnExistingFileWithoutHandledBeforeStillLoads() throws {
        try writeFile("{\"enabled\": false, \"handled\": {\"a\": \"2001-09-09T01:46:40Z\"}}")
        var reported = false
        let store = RunImportStore(directory: directory, onRecover: { _ in reported = true })
        XCTAssertFalse(try store.enabled())
        XCTAssertEqual(try store.handledIds(), ["a"])
        XCTAssertNil(try store.handledBefore())
        XCTAssertFalse(reported)
    }

    func testAnUnreadableFileStillThrows() throws {
        try FileManager.default.createDirectory(
            at: directory.appendingPathComponent("run-import.json"), withIntermediateDirectories: true)
        XCTAssertThrowsError(try RunImportStore(directory: directory).enabled())
    }

    func testAFailedRecoveryKeepsTheBrokenFileAndIsRetried() throws {
        struct DiskFull: Error {}
        try writeFile("{")
        var reported: [Date] = []
        let failing = RunImportStore(
            directory: directory, now: { t0 }, onRecover: { reported.append($0) }, writeData: { _, _ in throw DiskFull() })
        XCTAssertThrowsError(try failing.enabled())
        let original = try String(contentsOf: directory.appendingPathComponent("run-import.json"), encoding: .utf8)
        XCTAssertEqual(original, "{")
        XCTAssertEqual(reported, [])

        let store = RunImportStore(directory: directory, now: { t0 }, onRecover: { reported.append($0) })
        XCTAssertEqual(try store.handledBefore(), t0)
        XCTAssertEqual(try store.handledBefore(), t0)
        XCTAssertEqual(reported, [t0])
    }

    func testOnlyWorkoutsEndingBeforeTheRecoveryAreSkipped() {
        XCTAssertTrue(endedBeforeRecovery(t0.addingTimeInterval(-1), handledBefore: t0))
        XCTAssertFalse(endedBeforeRecovery(t0, handledBefore: t0))
        XCTAssertFalse(endedBeforeRecovery(t0.addingTimeInterval(-day), handledBefore: nil))
    }

    func testRecoveryNoticeNamesTheTimeAndDay() {
        // 2026-12-13 13:02 UTC is 14:02 in Berlin.
        let before = Date(timeIntervalSince1970: 1_797_166_920)
        let berlin = TimeZone(identifier: "Europe/Berlin")!
        let english = recoveryNotice(before: before, timeZone: berlin, words: .english)
        XCTAssertEqual(english.title, "Check your run log")
        XCTAssertEqual(
            english.body, "Plan Says Run may have missed runs before 14:02 on Sunday 13 December. Check your log.")

        let hungarian = recoveryNotice(before: before, timeZone: berlin, words: .hungarian)
        XCTAssertEqual(hungarian.title, "Nézd át a naplódat")
        XCTAssertEqual(
            hungarian.body,
            "Lehet, hogy néhány futásod hiányzik a Plan Says Runból. Ellenőrizd a naplódat eddig az időpontig: december 13., vasárnap, 14:02.")
    }

    func testRecoveryNoticeWritesAMorningHourAsTheWordsSay() {
        // 2026-12-13 08:05 UTC is 9:05 in Berlin.
        let before = Date(timeIntervalSince1970: 1_797_149_100)
        let berlin = TimeZone(identifier: "Europe/Berlin")!
        let body = { (words: NativeLanguage) in recoveryNotice(before: before, timeZone: berlin, words: words).body }
        XCTAssertTrue(body(.english).contains("before 09:05 on"), body(.english))
        XCTAssertTrue(body(.hungarian).contains(", 9:05."), body(.hungarian))
    }

    func testAResetForgetsEverythingAndAsksAgain() throws {
        let store = RunImportStore(directory: directory)
        try store.markHandled(["a": t0], now: t0)
        try store.setDeletionAnchor(Data([1]))
        try store.setEnabled(false)
        try store.reset()
        let after = RunImportStore(directory: directory)
        XCTAssertEqual(try after.handledIds(), [])
        XCTAssertNil(try after.deletionAnchor())
        XCTAssertTrue(try after.enabled())
        XCTAssertEqual(try after.askAgain(), .all)
    }

    func testAResetReplacesABrokenRecordWithoutReportingIt() throws {
        try writeFile("older")
        _ = try RunImportStore(directory: directory).enabled() // leaves a corrupt copy
        try writeFile("not json")
        var reported = false
        let store = RunImportStore(directory: directory, onRecover: { _ in reported = true })
        try store.reset()
        XCTAssertEqual(try store.askAgain(), .all)
        XCTAssertFalse(reported)
        XCTAssertFalse(FileManager.default.fileExists(
            atPath: directory.appendingPathComponent("run-import.corrupt.json").path))
    }

    func testAResetWorksWithoutARecordAndTwice() throws {
        let store = RunImportStore(directory: directory)
        try store.reset()
        try store.reset()
        XCTAssertEqual(try store.askAgain(), .all)
    }

    func testAllowingLiftsOnlyWhatWasAllowed() throws {
        let store = RunImportStore(directory: directory)
        XCTAssertEqual(try store.askAgain(), .no)
        try store.historyAllowed()
        XCTAssertEqual(try store.askAgain(), .no) // never moves back up
        try store.reset()
        try store.setEnabled(true)
        XCTAssertEqual(try store.askAgain(), .all) // the switch is not consent
        try store.historyAllowed()
        XCTAssertEqual(try store.askAgain(), .readBack)
        try store.readBackAllowed()
        XCTAssertEqual(try RunImportStore(directory: directory).askAgain(), .no)
    }

    func testHealthLooksUnaskedUntilAllowedAgain() {
        XCTAssertTrue(askedStatus(.no, readBack: true, history: true) == (true, true))
        XCTAssertTrue(askedStatus(.readBack, readBack: true, history: true) == (false, true))
        XCTAssertTrue(askedStatus(.all, readBack: true, history: true) == (false, false))
        XCTAssertTrue(askedStatus(.no, readBack: false, history: true) == (false, true))
    }

    func testALateAcknowledgementAfterAResetIsIgnored() throws {
        let store = RunImportStore(directory: directory)
        try store.reset()
        try store.markHandled(["a": t0], now: t0)
        try store.setDeletionAnchor(Data([1]))
        XCTAssertEqual(try store.handledIds(), [])
        XCTAssertNil(try store.deletionAnchor())
    }

    func testAResetKeepsItsTimeWhateverIsAllowedLater() throws {
        let store = RunImportStore(directory: directory, now: { t0 })
        XCTAssertNil(try store.resetAt())
        try store.reset()
        XCTAssertEqual(try store.resetAt(), t0)
        try store.historyAllowed()
        try store.readBackAllowed()
        try store.setEnabled(false)
        XCTAssertEqual(try store.resetAt(), t0)
        XCTAssertEqual(try RunImportStore(directory: directory).resetAt(), t0)
    }

    func testARecordWithoutAResetTimeStillLoads() throws {
        try writeFile("{\"enabled\": true, \"handled\": {}, \"askAgain\": \"all\"}")
        var reported = false
        let store = RunImportStore(directory: directory, onRecover: { _ in reported = true })
        XCTAssertNil(try store.resetAt())
        XCTAssertEqual(try store.askAgain(), .all)
        XCTAssertFalse(reported)
    }

    func testOnlyWorkoutsStartedBeforeTheResetLoseTheirPlan() {
        XCTAssertTrue(startedBeforeReset(t0.addingTimeInterval(-1), resetAt: t0))
        XCTAssertFalse(startedBeforeReset(t0, resetAt: t0))
        XCTAssertFalse(startedBeforeReset(t0.addingTimeInterval(1), resetAt: t0))
        XCTAssertFalse(startedBeforeReset(t0.addingTimeInterval(-day), resetAt: nil))
    }
}
