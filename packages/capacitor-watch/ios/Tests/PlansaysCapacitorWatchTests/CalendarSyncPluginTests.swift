import Capacitor
import EventKit
import XCTest
@testable import PlansaysCapacitorWatch

private let day: TimeInterval = 86400

private func wanted(
    _ id: String, _ title: String = "Easy run", notes: String? = nil, _ date: String = "2026-12-28", time: String? = "18:00"
) -> WantedEvent {
    let when = time.map { WantedTime.local(date: date, time: $0, durationS: 3600) } ?? .day(date: date)
    return WantedEvent(id: id, title: title, notes: notes, when: when)
}

// The phone's calendars in memory. Changes to events wait for commit(), as in EventKit
private final class FakeCalendarStore: CalendarStore {
    struct Item {
        var calendar: String
        var event: ExistingEvent
        var repeatsEvery: TimeInterval?
    }
    struct Content {
        var calendars: [StoredCalendar] = []
        var items: [String: Item] = [:]
    }

    var content = Content()
    private var pending: Content?
    var status = EKAuthorizationStatus.fullAccess
    var accountIds = ["default", "icloud", "phone"]
    var refusing: Set<String> = []
    var triedAccounts: [String] = []
    var saveError: Error?
    var commitError: Error?
    var accessError: Error?
    // What an account makes of an event when it is stored
    var rewrite: (ExistingEvent) -> ExistingEvent = { $0 }
    var hasAvailability = true
    // Events there are but a search doesn't return
    var missedBySearch: Set<String> = []
    var searchError: Error?
    var unsearchable: Set<String> = []
    var makeError: Error?
    // An account that lets no calendar go: says so when it is removed, or only at the commit
    var removalError: Error?
    var removalErrorAtCommit: Error?
    // Events that can't be removed, by title
    var fixed: Set<String> = []
    var onRemoveEvent: () -> Void = {}
    var onCommitted: () -> Void = {}
    var saves = 0
    var commits = 0
    var resets = 0
    var ranges: [DateInterval] = []
    var onWork: () -> Void = {}
    private var count = 0

    private var current: Content {
        get { pending ?? content }
        set { pending = newValue }
    }

    func authorization() -> EKAuthorizationStatus { status }

    func requestAccess() async throws {
        if let accessError { throw accessError }
    }

    func reset() {
        pending = nil
        resets += 1
    }

    func calendars() -> [StoredCalendar] {
        onWork()
        return content.calendars
    }

    func accounts() -> [String] { accountIds }

    func makeCalendar(titled title: String, in account: String) throws -> String {
        triedAccounts.append(account)
        if let makeError { throw makeError }
        if refusing.contains(account) { throw EKError(.sourceDoesNotAllowCalendarAddDelete) }
        return addCalendar("calendar-\(account)", title)
    }

    func removeCalendar(_ id: String) throws {
        if let removalError { throw removalError }
        current.calendars.removeAll { $0.id == id }
        current.items = current.items.filter { $0.value.calendar != id }
    }

    // iOS can be set to download no older events. They are still in the account
    var downloadsFrom = Date.distantPast
    private func isDownloaded(_ item: Item) -> Bool { item.event.times.start >= downloadsFrom }

    func events(in calendar: String, _ range: DateInterval) throws -> [ExistingEvent] {
        ranges.append(range)
        if let searchError { throw searchError }
        if unsearchable.contains(calendar) { throw CalendarStoreError.noDates }
        let overlaps = { (event: ExistingEvent) in
            event.times.start < range.end && event.times.end >= range.start
        }
        return content.items.values.filter {
            $0.calendar == calendar && !missedBySearch.contains($0.event.itemId) && isDownloaded($0)
        }.flatMap { item in
            guard let step = item.repeatsEvery else { return overlaps(item.event) ? [item.event] : [] }
            let later = (1...600).map { item.event.moved(by: Double($0) * step) }
            return [item.event] + later.filter(overlaps)
        }
    }

    func event(_ itemId: String) throws -> (calendar: String, event: ExistingEvent)? {
        content.items[itemId].flatMap { isDownloaded($0) ? ($0.calendar, $0.event) : nil }
    }

    func save(
        _ event: WantedEvent, at times: EventTimes, in timeZone: TimeZone, calendar: String, itemId: String?
    ) throws -> () -> ExistingEvent {
        if let saveError { throw saveError }
        if let itemId, current.items[itemId] == nil { throw CalendarStoreError.noSuchEvent }
        saves += 1
        let id = itemId ?? newId()
        current.items[id] = Item(calendar: calendar, event: rewrite(ExistingEvent(
            itemId: id, url: markerURL(event.id), title: event.title, notes: event.notes, times: times,
            isFree: hasAvailability ? times.allDay : nil)))
        return { self.content.items[id]!.event }
    }

    func removeEvent(_ itemId: String) throws {
        onRemoveEvent()
        if let title = current.items[itemId]?.event.title, fixed.contains(title) { throw EKError(.eventNotMutable) }
        guard current.items.removeValue(forKey: itemId) != nil else { throw CalendarStoreError.noSuchEvent }
    }

    func commit() throws {
        if let commitError { throw commitError }
        if let removalErrorAtCommit, current.calendars.count < content.calendars.count { throw removalErrorAtCommit }
        commits += 1
        if let pending { content = pending }
        pending = nil
        onCommitted()
    }

    // MARK: What the runner or an account does

    @discardableResult
    func addCalendar(_ id: String, _ title: String, isWritable: Bool = true) -> String {
        content.calendars.append(StoredCalendar(id: id, title: title, isWritable: isWritable))
        return id
    }

    @discardableResult
    func addEvent(_ title: String, _ start: String, in calendar: String, url: URL? = nil, every: TimeInterval? = nil) -> String {
        let id = newId()
        let times = EventTimes(start: instant(start), end: instant(start).addingTimeInterval(3600), allDay: false)
        content.items[id] = Item(
            calendar: calendar,
            event: ExistingEvent(itemId: id, url: url, title: title, notes: nil, times: times, isFree: false),
            repeatsEvery: every)
        return id
    }

    // A full sync gives new ids, and can drop the URLs
    func fullSync(dropURLs: Bool, calendars: [String: String] = [:]) {
        content.calendars = content.calendars.map {
            StoredCalendar(id: calendars[$0.id] ?? $0.id, title: $0.title, isWritable: $0.isWritable)
        }
        content.items = Dictionary(uniqueKeysWithValues: content.items.values.map { item in
            var item = item
            item.event = item.event.with(itemId: newId(), url: dropURLs ? .some(nil) : nil)
            item.calendar = calendars[item.calendar] ?? item.calendar
            return (item.event.itemId, item)
        })
    }

    func change(_ title: String, _ change: (inout Item) -> Void) {
        for (id, item) in content.items where item.event.title == title { change(&content.items[id]!) }
    }

    private func newId() -> String {
        count += 1
        return "item-\(count)"
    }

    var titles: [String] { content.items.values.map(\.event.title).sorted() }
    func events(_ title: String) -> [ExistingEvent] {
        content.items.values.map(\.event).filter { $0.title == title }
    }
}

final class CalendarSyncPluginTests: XCTestCase {
    private var suite: String!
    private var defaults: UserDefaults!
    private var store: FakeCalendarStore!
    private var zone = budapest
    private var logged: [String] = []
    private var now = instant("2026-12-24T10:00:00Z")

    private let run = wanted("p/run", notes: "8 km")
    private let strength = wanted("p/strength", "Strength", "2026-12-29", time: nil)
    private let week = (1...5).map { wanted("p/\($0)", "Run \($0)", "2026-12-2\($0 + 3)") }
    // Enough entries to know a calendar by
    private var plan: [WantedEvent] { [run] + week }

    override func setUp() {
        suite = "CalendarSyncPluginTests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
        store = FakeCalendarStore()
        zone = budapest
        logged = []
        now = instant("2026-12-24T10:00:00Z")
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
    }

    // A new one for each call, as after a launch: what it needs is in the record
    private var sync: CalendarSync {
        CalendarSync(
            store: store, defaults: defaults, now: { [now] in now }, timeZone: { [zone] in zone },
            logLine: { self.logged.append($0) })
    }

    private var storedRecord: Data? {
        get { defaults.data(forKey: "plansays.calendar.record") }
        set {
            defaults.set(newValue, forKey: "plansays.calendar.record")
            defaults.removeObject(forKey: "plansays.calendar.id")
        }
    }
    private var record: CalendarRecord { try! CalendarRecordStore(defaults: defaults).read() }

    private func result(_ start: (@escaping (Result<Void, CalendarSyncError>) -> Void) -> Void) -> CalendarSyncError? {
        let done = expectation(description: "done")
        var error: CalendarSyncError?
        start {
            if case .failure(let failure) = $0 { error = failure }
            done.fulfill()
        }
        wait(for: [done], timeout: 5)
        return error
    }

    @discardableResult
    private func replaceAll(_ events: [WantedEvent]) -> CalendarSyncError? {
        result { sync.replaceAll(events, done: $0) }
    }

    @discardableResult
    private func remove() -> CalendarSyncError? {
        result { sync.remove(done: $0) }
    }

    // MARK: The calendar

    func testTheFirstCallMakesTheCalendarInTheFirstAccount() {
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.triedAccounts, ["default"])
        XCTAssertEqual(store.content.calendars.map(\.title), ["Plan Says Run"])
        XCTAssertEqual(store.titles, ["Easy run", "Strength"])
        XCTAssertEqual(record.calendarId, "calendar-default")
    }

    func testTriesTheNextAccountWhenOneRefuses() {
        store.refusing = ["default", "icloud"]
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.triedAccounts, ["default", "icloud", "phone"])
        XCTAssertEqual(store.content.items.values.map(\.calendar), ["calendar-phone"])
    }

    func testAnotherErrorThanARefusalTriesNoOtherAccount() {
        store.makeError = EKError(.internalFailure)
        XCTAssertEqual(replaceAll([run]), .failed(step: "making the calendar", domain: EKErrorDomain, code: 5))
        XCTAssertEqual(store.triedAccounts, ["default"])
        XCTAssertNil(record.calendarId)
        for refusal in [
            EKError.Code.sourceDoesNotAllowCalendarAddDelete, .sourceDoesNotAllowEvents, .calendarIsImmutable,
            .calendarReadOnly,
        ] {
            store.makeError = EKError(refusal)
            XCTAssertEqual(replaceAll([run]), .noAccount)
        }
    }

    func testSaysWhenNoAccountTakesTheCalendar() {
        store.refusing = ["default", "icloud", "phone"]
        XCTAssertEqual(replaceAll([run]), .noAccount)
        XCTAssertNil(record.calendarId)
        store.accountIds = []
        XCTAssertEqual(replaceAll([run]), .noAccount)
    }

    // Two phones on one account would empty each other's
    func testMakesNoCalendarWhileThereIsNothingToWrite() {
        XCTAssertNil(replaceAll([]))
        XCTAssertTrue(store.triedAccounts.isEmpty)
        XCTAssertNil(record.calendarId)
        store.status = .denied
        XCTAssertEqual(replaceAll([]), .notAuthorized)
        store.status = .fullAccess
        replaceAll([run])
        XCTAssertNil(replaceAll([]))
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertTrue(store.content.items.isEmpty)
    }

    func testUsesItsCalendarAgainAlsoRenamed() {
        replaceAll([run])
        store.content.calendars = [StoredCalendar(id: "calendar-default", title: "Runs", isWritable: true)]
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.titles, ["Easy run", "Strength"])
    }

    func testAdoptsItsEarlierCalendarAfterAReinstall() {
        store.addCalendar("own", "Plan Says Run")
        replaceAll(plan)
        defaults.removePersistentDomain(forName: suite)
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertEqual(store.content.calendars.count, 2)
        XCTAssertEqual(store.commits, 1)
        XCTAssertEqual(Set(record.entries.keys), Set(plan.map(\.id)))
    }

    func testFindsItsCalendarByItsEventsWhenAFullSyncGaveNewIds() {
        replaceAll(plan)
        store.fullSync(dropURLs: false, calendars: ["calendar-default": "new"])
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(record.calendarId, "new")
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.saves, plan.count)
    }

    // As version 1.0.1 left it, when the app was called openRun
    private func useOldNames() {
        for (id, item) in store.content.items {
            let url = item.event.url!.absoluteString
                .replacingOccurrences(of: "run.plansays.app://", with: "openrun://")
            store.content.items[id]!.event = item.event.with(url: .some(URL(string: url)))
        }
        for name in ["calendar.record", "calendar.id"] {
            defaults.set(defaults.object(forKey: "plansays.\(name)"), forKey: "openrun.\(name)")
            defaults.removeObject(forKey: "plansays.\(name)")
        }
    }

    func testMarksTheEventsOfAnOlderVersionAgainOnce() {
        replaceAll(plan)
        let ids = Set(store.content.items.keys)
        useOldNames()
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(Set(store.content.items.keys), ids)
        XCTAssertFalse(store.content.items.values.contains { hasOldMarker($0.event.url) })
        XCTAssertNil(defaults.object(forKey: "openrun.calendar.record"))
        XCTAssertNil(defaults.object(forKey: "openrun.calendar.id"))
        let saves = store.saves
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(store.saves, saves)
    }

    func testRemovesTheCalendarOfAnOlderVersion() {
        replaceAll(plan)
        useOldNames()
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    func testFindsItsRenamedCalendarWhenAFullSyncGaveNewIds() {
        replaceAll(plan)
        store.content.calendars = [StoredCalendar(id: "calendar-default", title: "Runs", isWritable: true)]
        replaceAll(plan)
        store.fullSync(dropURLs: false, calendars: ["calendar-default": "new"])
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(record.calendarId, "new")
        XCTAssertEqual(store.saves, plan.count)
        store.fullSync(dropURLs: false, calendars: ["new": "newer"])
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    func testACalendarWithNeitherItsIdNorAMarkerIsGone() {
        replaceAll([run])
        store.fullSync(dropURLs: true, calendars: ["calendar-default": "new"])
        XCTAssertEqual(replaceAll([run]), .calendarGone)
        XCTAssertEqual(store.titles, ["Easy run"])
    }

    // A partner's, with their plan
    func testLeavesASharedCalendarOfAnotherPlanAlone() {
        store.addCalendar("shared", "Plan Says Run")
        store.addEvent("Easy run", "2026-12-28T17:00:00Z", in: "shared", url: markerURL("theirs/run"))
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertNil(replaceAll([strength]))
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.map(\.id), ["shared"])
        XCTAssertEqual(store.titles, ["Easy run"])
        // Nor when ours is gone
        replaceAll([run])
        store.content.calendars.removeAll { $0.id == "calendar-default" }
        XCTAssertEqual(replaceAll([run]), .calendarGone)
    }

    // MARK: Two calendars

    // As another device, or an account that came back, leaves it
    private func addSecond(id: String = "a-second", with more: [WantedEvent] = []) {
        store.addCalendar(id, "Plan Says Run")
        store.addEvent("Easy run", "2026-12-28T17:00:00Z", in: id, url: markerURL("p/run"))
        store.addEvent("Old run", "2020-05-01T17:00:00Z", in: id, url: markerURL("p/old"))
        for event in more { store.addEvent(event.title, "2026-12-28T17:00:00Z", in: id, url: markerURL(event.id)) }
    }

    // Its account may still be downloading events of the runner
    func testEmptiesASecondCalendarAndDeletesItOnlyWithItsOwn() {
        replaceAll(plan)
        addSecond(with: week)
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(store.content.calendars.map(\.id), ["calendar-default", "a-second"])
        XCTAssertEqual(Set(store.content.items.values.map(\.calendar)), ["calendar-default"])
        XCTAssertEqual(store.commits, 2)
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(store.commits, 2)
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    // Each iPhone of one account made a calendar before iCloud brought it the other's. The second one's
    // record is under `other`
    private func onTwoPhones(_ body: (_ other: UserDefaults) -> Void) {
        let name = "\(suite!)-other"
        let other = UserDefaults(suiteName: name)!
        defer { other.removePersistentDomain(forName: name) }
        replaceAll(plan)
        let first = store.content
        store.content = .init()
        store.accountIds = ["icloud"]
        onPhone(other) { XCTAssertNil(replaceAll(plan)) }
        store.content.calendars += first.calendars
        store.content.items.merge(first.items) { _, item in item }
        body(other)
    }

    private func onPhone(_ record: UserDefaults, _ body: () -> Void) {
        let own = defaults
        defaults = record
        body()
        defaults = own
    }

    private var calendarsInUse: Set<String> { Set(store.content.items.values.map(\.calendar)) }

    func testTwoPhonesOfOneAccountSettleOnOneCalendar() {
        onTwoPhones { other in
            XCTAssertNil(replaceAll(plan))
            XCTAssertEqual(calendarsInUse, ["calendar-default"])
            let saves = store.saves
            for _ in 0..<2 {
                onPhone(other) {
                    XCTAssertNil(replaceAll(plan))
                    XCTAssertEqual(record.calendarId, "calendar-default")
                }
                XCTAssertNil(replaceAll(plan))
                XCTAssertEqual(record.calendarId, "calendar-default")
                XCTAssertEqual(calendarsInUse, ["calendar-default"])
            }
            XCTAssertEqual(store.saves, saves)
            XCTAssertEqual(store.titles, plan.map(\.title).sorted())
            // The one it left goes too
            onPhone(other) { XCTAssertNil(remove()) }
            XCTAssertTrue(store.content.calendars.isEmpty)
        }
    }

    func testAPhoneThatMovesToTheOtherCalendarLeavesWhatTheRunnerPutInItsOwn() {
        onTwoPhones { other in
            store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "calendar-icloud")
            XCTAssertNil(replaceAll(plan))
            onPhone(other) {
                XCTAssertNil(replaceAll(plan))
                XCTAssertEqual(record.calendarId, "calendar-default")
                XCTAssertNil(remove())
            }
            XCTAssertEqual(store.content.calendars.map(\.id), ["calendar-icloud"])
            XCTAssertEqual(store.titles, ["Dentist"])
        }
    }

    // The runner deleted every entry by hand
    func testAnEmptiedCalendarIsFilledAgainWithoutAnotherThatHoldsThePlan() {
        replaceAll(plan)
        store.content.items = [:]
        addPart([week[0]])
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertEqual(calendarsInUse, ["calendar-default"])
        XCTAssertEqual(store.titles, plan.map(\.title).sorted())
    }

    func testKeepsAnEmptiedCalendarThatGotAnEventOfTheRunner() {
        replaceAll(plan)
        addSecond(with: week)
        replaceAll(plan)
        store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "a-second")
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"])
        XCTAssertEqual(store.titles, ["Dentist"])
    }

    // The runner copied one of our sessions into it
    private func addShared(with more: [WantedEvent] = []) {
        store.addCalendar("a-shared", "Plan Says Run")
        store.addEvent("Their run", "2026-12-28T17:00:00Z", in: "a-shared", url: markerURL("theirs/run"))
        store.addEvent("Easy run", "2026-12-28T17:00:00Z", in: "a-shared", url: markerURL("p/run"))
        for event in more { store.addEvent(event.title, "2026-12-28T17:00:00Z", in: "a-shared", url: markerURL(event.id)) }
    }

    func testNeverTakesOverACalendarWithMarkersOfAnotherPlan() {
        replaceAll(plan)
        store.content = .init()
        addShared(with: week)
        for _ in 0..<2 { XCTAssertEqual(replaceAll(plan), .calendarGone) }
        XCTAssertEqual(record.calendarId, "calendar-default")
        // Turning off takes the copies out of it, and turning on makes our own beside it
        XCTAssertNil(remove())
        XCTAssertEqual(store.titles, ["Their run"])
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertEqual(store.content.calendars.map(\.id), ["a-shared", "calendar-default"])
        XCTAssertEqual(store.titles, (plan.map(\.title) + ["Their run"]).sorted())
    }

    func testCleansACopyInASharedCalendarOnceTheMissingOneIsBack() {
        replaceAll([run])
        let account = store.content
        store.content = .init()
        addShared()
        XCTAssertEqual(replaceAll([run]), .calendarGone)
        store.content.calendars += account.calendars
        store.content.items.merge(account.items) { shared, _ in shared }
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.titles, ["Easy run", "Their run"])
        XCTAssertEqual(store.events("Easy run").map(\.itemId), Array(account.items.keys))
    }

    func testUpdatesItsCalendarWhenCleaningAnotherFails() {
        replaceAll([run])
        addSecond()
        addSecond(id: "b-second")
        store.change("Old run") { if $0.calendar == "a-second" { $0.event = $0.event.with(title: "Fixed") } }
        store.fixed = ["Fixed"]
        for _ in 0..<2 {
            XCTAssertNil(replaceAll([run, strength]))
            XCTAssertEqual(record.entries.count, 2)
            XCTAssertEqual(store.events("Strength").count, 1)
            let left = store.content.items.values.filter { $0.calendar != "calendar-default" }
            XCTAssertEqual(left.map(\.calendar), ["a-second", "a-second"])
        }
        store.fixed = []
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.titles, ["Easy run", "Strength"])
    }

    func testAnUnsearchableOtherCalendarDoesNotFailTheUpdate() {
        replaceAll([run])
        addSecond()
        store.unsearchable = ["a-second"]
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.events("Strength").count, 1)
    }

    // The next plan doesn't know the old one
    func testAStopBeforeOrAfterCleaningAnotherCalendarLosesNothing() throws {
        for afterCommit in [false, true] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            replaceAll([wanted("old/run", "Old plan")])
            store.addCalendar("a-second", "Plan Says Run")
            store.addEvent("Second", "2026-12-28T17:00:00Z", in: "a-second", url: markerURL("old/run"))
            var stopped: (FakeCalendarStore.Content, Data?)?
            let isStop = { self.store.content.items.values.contains { $0.event.title == "Second" } != afterCommit
                && self.store.events("Easy run").count == 1 }
            let stop = {
                if stopped == nil && isStop() {
                    stopped = (self.store.content, self.storedRecord)
                }
            }
            if afterCommit { store.onCommitted = stop } else { store.onRemoveEvent = stop }
            replaceAll([run])
            store.onCommitted = {}
            store.onRemoveEvent = {}

            let (content, data) = try XCTUnwrap(stopped)
            store.content = content
            storedRecord = data
            XCTAssertNil(replaceAll([run]))
            XCTAssertEqual(store.titles, ["Easy run"])
            XCTAssertNil(remove())
            // It held none of the entries recorded now, so it stays, empty
            XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"])
        }
    }

    func testTriesACleaningOfAnOldPlanAgainAfterAFailure() {
        replaceAll([wanted("old/run", "Old plan")])
        store.addCalendar("a-second", "Plan Says Run")
        store.addEvent("Second", "2026-12-28T17:00:00Z", in: "a-second", url: markerURL("old/run"))
        store.fixed = ["Second"]
        XCTAssertNil(replaceAll([run]))
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.titles, ["Easy run", "Second"])
        store.fixed = []
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.titles, ["Easy run"])
    }

    func testNeverDeletesACalendarThatHeldAnEventOfTheRunner() {
        replaceAll(plan)
        addSecond(with: week)
        store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "a-second")
        replaceAll(plan)
        store.change("Dentist") { $0.calendar = "elsewhere" }
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"])
    }

    func testRemovesItsOwnWhenCleaningASharedCalendarFails() {
        replaceAll([run])
        addShared()
        store.change("Easy run") { if $0.calendar == "a-shared" { $0.event = $0.event.with(title: "Copy") } }
        store.fixed = ["Copy"]
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.map(\.id), ["a-shared"])
        XCTAssertNil(record.calendarId)
    }

    func testAFailedRemovalOfASecondCalendarCanBeTriedAgain() {
        replaceAll([run])
        addSecond()
        store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "a-second")
        store.fixed = ["Old run"]
        XCTAssertEqual(remove(), .failed(step: "removing an event", domain: EKErrorDomain, code: 0))
        XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"])
        XCTAssertNotNil(record.calendarId)
        store.fixed = []
        XCTAssertNil(remove())
        XCTAssertEqual(store.titles, ["Dentist"])
        XCTAssertNil(record.calendarId)
    }

    func testReadsARecordOfAnEarlierVersion() throws {
        replaceAll([run])
        let data = try XCTUnwrap(storedRecord)
        var stored = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        for key in ["emptied", "plans"] { stored[key] = nil }
        stored["items"] = ["item-1"] // no longer written
        storedRecord = try JSONSerialization.data(withJSONObject: stored)
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertEqual(Array(record.entries.keys), ["p/run"])
    }

    func testPrefersACalendarWithoutMarkersOfAnotherPlan() {
        replaceAll(plan)
        store.content = .init()
        addShared(with: week)
        addSecond(id: "b", with: week)
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(record.calendarId, "b")
        XCTAssertEqual(store.content.items.values.filter { $0.calendar == "a-shared" }.map(\.event.title), ["Their run"])
    }

    // The partner removed their events: it is still theirs
    func testNeverDeletesACalendarThatHeldMarkersOfAnotherPlan() {
        replaceAll(plan)
        addShared(with: week)
        replaceAll(plan)
        store.change("Their run") { $0.calendar = "elsewhere" }
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.map(\.id), ["a-shared"])
    }

    func testRemovesOnlyMarkedEventsFromASecondCalendar() {
        replaceAll([run, strength])
        addSecond()
        // Equal to ours, but not marked
        store.addEvent("Easy run", "2026-12-28T17:00:00Z", in: "a-second")
        store.addEvent("Theirs", "2026-12-28T17:00:00Z", in: "a-second", url: markerURL("theirs/run"))
        // Recorded, but its marker is gone
        store.change("Strength") { $0.calendar = "a-second"; $0.event = $0.event.with(url: .some(nil)) }
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.content.calendars.count, 2)
        let left = store.content.items.values.filter { $0.calendar == "a-second" }.map(\.event)
        XCTAssertEqual(left.map(\.title).sorted(), ["Easy run", "Strength", "Theirs"])
        XCTAssertNil(left.first { $0.title == "Easy run" }?.url)
        XCTAssertEqual(store.events("Strength").count, 2)
    }

    func testTakesOverAnotherCalendarWhenTheRecordedOneIsGone() {
        replaceAll(plan)
        store.content = .init()
        addSecond(id: "c", with: week)
        addSecond(id: "b", with: week)
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(record.calendarId, "b")
        XCTAssertEqual(store.content.calendars.map(\.id), ["c", "b"])
        XCTAssertEqual(store.content.items.values.filter { $0.calendar == "c" }.count, 0)
        XCTAssertEqual(store.events("Easy run").count, 1)
    }

    // Which events of the week are in a calendar that turns up while ours is missing
    private func addPart(_ events: [WantedEvent], in id: String = "a-second") {
        store.addCalendar(id, "Plan Says Run")
        for event in events {
            store.addEvent(event.title, "2026-12-28T17:00:00Z", in: id, url: markerURL(event.id))
        }
    }

    // A partner's calendar can hold one we were copied into, before its own sessions are downloaded
    func testDoesNotTakeOverACalendarWithLessThanHalfOfTheRecordedEntries() {
        replaceAll(week)
        store.content = .init()
        addPart([week[0], week[1], week[1], week[1]])
        let (before, saves) = (store.titles, store.saves)
        XCTAssertEqual(replaceAll(week), .calendarGone)
        store.addEvent("Their run", "2026-12-28T17:00:00Z", in: "a-second", url: markerURL("theirs/run"))
        XCTAssertEqual(replaceAll(week), .calendarGone)
        XCTAssertEqual(store.titles, (before + ["Their run"]).sorted())
        XCTAssertEqual(store.saves, saves)
        XCTAssertEqual(record.calendarId, "calendar-default")
    }

    func testTakesOverACalendarWithHalfOfTheRecordedEntriesOrMore() {
        for (recorded, held) in [(4, 2), (5, 3), (4, 4)] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            let events = Array(week.prefix(recorded))
            replaceAll(events)
            store.content = .init()
            addPart(Array(events.prefix(held)))
            XCTAssertNil(replaceAll(events), "\(held) of \(recorded)")
            XCTAssertEqual(record.calendarId, "a-second")
            XCTAssertEqual(store.titles, events.map(\.title))
        }
    }

    // A full sync gave new ids, and the events come after the calendar
    func testWaitsForACalendarThatIsPartlyDownloaded() {
        replaceAll(week)
        store.fullSync(dropURLs: false, calendars: ["calendar-default": "new"])
        let all = store.content.items
        for (downloaded, error) in [(0, CalendarSyncError.calendarGone), (2, .calendarGone), (3, nil), (5, nil)] {
            let own = Set(week.prefix(downloaded).map(\.title))
            // What was written meanwhile stays
            store.content.items = store.content.items.filter { all[$0.key] == nil }
                .merging(all.filter { own.contains($0.value.event.title) }) { _, item in item }
            XCTAssertEqual(replaceAll(week), error, "\(downloaded) downloaded")
        }
        XCTAssertEqual(record.calendarId, "new")
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.titles, week.map(\.title))
    }

    func testTakesNoCalendarOverWithoutRecordedOrWantedEntries() {
        replaceAll(week)
        replaceAll([])
        store.content = .init()
        addPart(week)
        XCTAssertEqual(replaceAll([]), .calendarGone)
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertNil(replaceAll(week))
        XCTAssertEqual(record.calendarId, "a-second")
    }

    // A partner's, of which only our copied session is downloaded yet
    func testNeverDeletesACalendarForACopiedSession() {
        for (name, isMissing, updates) in [
            ("turned off", false, 0), ("missing", true, 0), ("updated before", false, 1), ("missing, updated before", true, 1),
        ] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            replaceAll(week)
            if isMissing { store.content = .init() }
            addPart([week[0]])
            for _ in 0..<updates { XCTAssertEqual(replaceAll(week), isMissing ? .calendarGone : nil, name) }
            XCTAssertEqual(record.emptied ?? [], [], name)
            XCTAssertNil(remove(), name)
            XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"], name)
            XCTAssertEqual(store.titles, [], name)
            XCTAssertNil(storedRecord, name)
        }
    }

    // After a reinstall, or with a record that can't be read
    private let noRecords = [nil, Data("no JSON".utf8)]

    func testNeverAdoptsACalendarForACopiedSession() {
        for noRecord in noRecords {
            store = FakeCalendarStore()
            storedRecord = noRecord
            addPart([week[0]])
            XCTAssertNil(replaceAll(week))
            XCTAssertEqual(record.calendarId, "calendar-default")
            XCTAssertEqual(store.titles, week.map(\.title))
            XCTAssertEqual(Set(store.content.items.values.map(\.calendar)), ["calendar-default"])
            XCTAssertNil(remove())
            XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"])
        }
    }

    func testAdoptsItsEarlierCalendarWithHalfOfTheWantedEntriesOrMore() {
        for noRecord in noRecords {
            for (wanted, held) in [(4, 2), (5, 4)] {
                store = FakeCalendarStore()
                storedRecord = noRecord
                let events = Array(week.prefix(wanted))
                addPart(Array(events.prefix(held)) + [run])
                for _ in 0..<2 { XCTAssertNil(replaceAll(events)) }
                XCTAssertEqual(record.calendarId, "a-second")
                XCTAssertEqual(store.content.calendars.count, 1)
                XCTAssertEqual(store.titles, events.map(\.title))
            }
        }
    }

    // As after a changed plan
    func testMovesToANewCalendarWhenItsEarlierOneHoldsLessThanHalfOfTheWantedEntries() {
        for noRecord in noRecords {
            store = FakeCalendarStore()
            storedRecord = noRecord
            addPart([week[0], week[1], run, strength])
            for _ in 0..<2 { XCTAssertNil(replaceAll(week)) }
            XCTAssertEqual(record.calendarId, "calendar-default")
            XCTAssertEqual(store.content.calendars.map(\.id), ["a-second", "calendar-default"])
            XCTAssertEqual(store.titles, week.map(\.title))
        }
    }

    // From 95 days ago to 15 days ahead
    private var longPlan: [WantedEvent] { (-95..<16).map { entry($0) } }

    private func entry(_ offset: Int, id: String? = nil, title: String? = nil) -> WantedEvent {
        let date = instant("2026-12-24T12:00:00Z").addingTimeInterval(Double(offset) * day)
        return wanted(
            id ?? "p/\(offset)", title ?? "Run \(offset)", String(date.ISO8601Format().prefix(10)))
    }

    private func downloadOnlyTheLastMonth() {
        store.downloadsFrom = now.addingTimeInterval(-30 * day)
    }

    // On a new iPhone, from a backup or not
    func testFindsItsCalendarLateInAPlanWithOnlyTheLastMonthThere() {
        for hasRecord in [true, false] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            replaceAll(longPlan)
            store.fullSync(dropURLs: false, calendars: ["calendar-default": "new"])
            downloadOnlyTheLastMonth()
            let before = hasRecord ? storedRecord : nil
            for _ in 0..<2 {
                // The second time as after a stop before the record was written
                storedRecord = before
                for _ in 0..<2 { XCTAssertNil(replaceAll(longPlan)) }
                XCTAssertEqual(record.calendarId, "new")
                XCTAssertEqual(Set(record.entries.keys), Set(longPlan.map(\.id)))
            }
            // It downloads all again
            store.downloadsFrom = .distantPast
            for _ in 0..<2 { XCTAssertNil(replaceAll(longPlan)) }
            XCTAssertEqual(store.saves, longPlan.count)
            XCTAssertEqual(store.titles, longPlan.map(\.title).sorted())
            XCTAssertEqual(store.content.calendars.count, 1)
            // Known again, so it takes a change
            let changed = longPlan.map { $0.id == "p/-90" ? entry(-90, title: "Renamed") : $0 }
            XCTAssertNil(replaceAll(changed))
            XCTAssertEqual(store.titles, changed.map(\.title).sorted())
        }
    }

    func testWritesNothingAgainThatPassesOutOfTheLastMonth() {
        replaceAll(longPlan)
        let changed = longPlan.map { $0.id == "p/-28" ? entry(-28, title: "Renamed") : $0 }
        for (days, plan) in [(0, longPlan), (5, longPlan), (5, changed), (10, changed)] {
            now += Double(days) * day
            downloadOnlyTheLastMonth()
            XCTAssertNil(replaceAll(plan))
            XCTAssertEqual(store.saves, longPlan.count)
            XCTAssertEqual(store.titles, longPlan.map(\.title).sorted())
            XCTAssertEqual(record.entries.count, longPlan.count)
        }
        store.downloadsFrom = .distantPast
        for _ in 0..<2 { XCTAssertNil(replaceAll(changed)) }
        XCTAssertEqual(store.titles, changed.map(\.title).sorted())
        XCTAssertEqual(store.saves, longPlan.count + 1)
    }

    func testANewCalendarGetsOldEntriesTooAlsoAfterAFailedFirstWrite() {
        for fails in [false, true] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            downloadOnlyTheLastMonth()
            if fails {
                store.saveError = EKError(.calendarReadOnly)
                XCTAssertNotNil(replaceAll(longPlan))
                store.saveError = nil
            }
            for _ in 0..<2 { XCTAssertNil(replaceAll(longPlan)) }
            XCTAssertEqual(store.titles, longPlan.map(\.title).sorted())
        }
    }

    func testWritesAnOldRunThatIsNewOnce() {
        replaceAll(longPlan)
        downloadOnlyTheLastMonth()
        let imported = longPlan + [entry(-80, id: "run/1", title: "Imported")]
        for _ in 0..<3 { XCTAssertNil(replaceAll(imported)) }
        XCTAssertEqual(store.events("Imported").count, 1)
        XCTAssertEqual(store.titles.count, imported.count)
    }

    func testForgetsAnOldEntryThatIsNoLongerWanted() {
        replaceAll(longPlan)
        downloadOnlyTheLastMonth()
        let left = longPlan.filter { $0.id != "p/-90" }
        XCTAssertNil(replaceAll(left))
        XCTAssertNil(record.entries["p/-90"])
        store.downloadsFrom = .distantPast
        XCTAssertNil(replaceAll(left))
        XCTAssertEqual(store.titles, left.map(\.title).sorted())
    }

    // Each ends at 19:00 in Budapest
    func testPutsBackOnlyEntriesThatEndedInTheLastFourteenDays() {
        replaceAll(longPlan)
        now = instant("2026-12-24T18:00:00Z")
        store.content.items = store.content.items.filter { !["Run -15", "Run -14", "Run 3"].contains($0.value.event.title) }
        XCTAssertNil(replaceAll(longPlan))
        XCTAssertEqual([-15, -14, 3].map { store.events("Run \($0)").count }, [0, 1, 1])
        now += 1
        store.content.items = store.content.items.filter { $0.value.event.title != "Run -14" }
        XCTAssertNil(replaceAll(longPlan))
        XCTAssertEqual(store.events("Run -14").count, 0)
    }

    // What is taken to be there was never seen, so nothing without a marker is known by it
    func testAnUnseenEntryClaimsNoEqualEventOfTheRunner() {
        let old = wanted("p/old", "Old run", "2026-11-01")
        addPart(week)
        store.addEvent("Old run", "2026-11-01T17:00:00Z", in: "a-second")
        for _ in 0..<2 { XCTAssertNil(replaceAll(week + [old])) }
        XCTAssertNil(replaceAll(week))
        XCTAssertEqual(store.events("Old run").map(\.url), [nil])
    }


    // One copy would be half of two
    func testACopyProvesNothingForAPlanOfFewEntries() {
        for entries in [Array(week.prefix(2)), Array(week.prefix(3))] {
            let copies = Array(entries.dropLast())
            for start in ["ours is there", "ours is missing", "no record"] {
                store = FakeCalendarStore()
                defaults.removePersistentDomain(forName: suite)
                if start != "no record" { replaceAll(entries) }
                if start == "ours is missing" { store.content = .init() }
                addPart(copies)
                let isGone = start == "ours is missing"
                XCTAssertEqual(replaceAll(entries), isGone ? .calendarGone : nil, start)
                XCTAssertEqual(record.calendarId, "calendar-default", start)
                XCTAssertEqual(store.titles, (isGone ? copies : entries).map(\.title), start)
                XCTAssertNil(remove(), start)
                XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"], start)
                XCTAssertEqual(store.titles, [], start)
            }
        }
    }

    // As from a backup
    func testFindsACalendarThatIsNewerThanTheRecord() {
        replaceAll((1...5).map { wanted("p/old-\($0)", "Old \($0)") })
        store.content = .init()
        addPart(week)
        XCTAssertNil(replaceAll(week))
        XCTAssertEqual(record.calendarId, "a-second")
        XCTAssertEqual(store.titles, week.map(\.title))
    }

    // It is 11:00 in Budapest
    func testCountsOnlyEntriesFromFourteenDaysAgoOnwards() {
        let before = wanted("p/before", "Before", "2026-12-10", time: "10:59")
        let after = wanted("p/after", "After", "2026-12-10", time: "11:00")
        for (held, error) in [([after, week[0]], nil), ([before, week[0]], CalendarSyncError.calendarGone)] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            let entries = [before, after] + week.prefix(3)
            replaceAll(entries)
            store.content = .init()
            addPart(held)
            XCTAssertEqual(replaceAll(entries), error)
        }
    }

    func testCountsAllEntriesWhenNoneIsRecent() {
        let entries = (1...5).map { wanted("p/\($0)", "Run \($0)", "2026-11-0\($0)") }
        for (held, error) in [(3, nil), (2, CalendarSyncError.calendarGone)] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            replaceAll(entries)
            store.content = .init()
            addPart(Array(entries.prefix(held)))
            XCTAssertEqual(replaceAll(entries), error)
        }
    }

    func testAdoptsNothingWhenNothingIsWanted() {
        for noRecord in noRecords {
            store = FakeCalendarStore()
            storedRecord = noRecord
            addPart(week)
            // With a record that can't be read, old entries can be left
            XCTAssertEqual(replaceAll([])?.code, noRecord == nil ? nil : "failed")
            XCTAssertEqual(storedRecord, noRecord)
            XCTAssertEqual(store.titles, week.map(\.title))
        }
    }

    func testDeletesASecondCalendarWithHalfOfTheRecordedEntries() {
        for isMissing in [false, true] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            replaceAll(week)
            if isMissing { store.content = .init() }
            addPart(Array(week.prefix(3)))
            addPart(Array(week.prefix(2)), in: "b-less")
            addPart(week, in: "c-dentist")
            store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "c-dentist")
            XCTAssertNil(remove())
            XCTAssertEqual(store.content.calendars.map(\.id), ["b-less", "c-dentist"])
            XCTAssertEqual(store.titles, ["Dentist"])
        }
    }

    // Emptied by an update on good evidence, also by an earlier version
    func testDeletesAnEmptiedCalendarOnlyWhileItIsEmpty() {
        for isMissing in [false, true] {
            for gotACopy in [false, true] {
                store = FakeCalendarStore()
                defaults.removePersistentDomain(forName: suite)
                replaceAll(week)
                addPart(week)
                replaceAll(week)
                XCTAssertEqual(record.emptied, ["a-second"])
                if isMissing { store.content.calendars.removeAll { $0.id == "calendar-default" } }
                if gotACopy {
                    store.addEvent("Copy", "2026-12-28T17:00:00Z", in: "a-second", url: markerURL("p/1"))
                }
                XCTAssertNil(remove())
                XCTAssertEqual(store.content.calendars.map(\.id), gotACopy ? ["a-second"] : [])
                XCTAssertEqual(store.events("Copy").count, 0)
            }
        }
    }

    func testDeletesOnlyTheRecordedCalendarWithoutRecordedEntries() {
        replaceAll(week)
        addPart(week)
        replaceAll(week)
        XCTAssertEqual(record.emptied, ["a-second"])
        replaceAll([])
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.map(\.id), ["a-second"])
    }

    func testRemovesEveryCalendarOfItsOwn() {
        replaceAll(plan)
        addSecond(with: week)
        store.addCalendar("b-third", "Plan Says Run")
        store.addEvent("Easy run", "2026-12-28T17:00:00Z", in: "b-third", url: markerURL("p/run"))
        store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "b-third")
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.map(\.id), ["b-third"])
        XCTAssertEqual(store.titles, ["Dentist"])
    }

    func testRemovesASecondCalendarWhenTheRecordedOneIsGone() {
        replaceAll(plan)
        store.content = .init()
        addSecond(with: week)
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    func testDoesNotAdoptACalendarOfTheRunnerWithItsTitle() {
        store.addCalendar("own", "Plan Says Run")
        store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "own")
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertEqual(store.content.items.values.filter { $0.calendar == "own" }.count, 1)
    }

    func testDoesNotAdoptACalendarItCannotWriteTo() {
        store.addCalendar("shared", "Plan Says Run", isWritable: false)
        store.addEvent("Easy run", "2026-12-28T17:00:00Z", in: "shared", url: markerURL("p/run"))
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(record.calendarId, "calendar-default")
    }

    // MARK: A missing calendar

    func testGoesOnWithAMissingCalendarOnceItIsBack() throws {
        replaceAll([run])
        let (account, before) = (store.content, try XCTUnwrap(storedRecord))
        store.content = .init()
        for _ in 0..<2 { XCTAssertEqual(replaceAll([run]), .calendarGone) }
        XCTAssertTrue(store.content.calendars.isEmpty)
        XCTAssertEqual(storedRecord, before)
        store.content = account
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.saves, 1)
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.content.calendars.map(\.id), ["calendar-default"])
        XCTAssertEqual(store.titles, ["Easy run", "Strength"])
    }

    // On a new iPhone the account gives new ids, and the events can come after the calendar
    func testAMissingCalendarThatComesBackTakesTheChangedPlan() {
        replaceAll(plan)
        let account = store.content
        store.content = .init()
        XCTAssertEqual(replaceAll([wanted("q/run", "Second plan")]), .calendarGone)
        XCTAssertEqual(replaceAll([wanted("r/run", "Third plan")]), .calendarGone)
        store.content = account
        store.fullSync(dropURLs: false, calendars: ["calendar-default": "new"])
        let events = store.content.items
        store.content.items = [:]
        XCTAssertEqual(replaceAll([wanted("r/run", "Third plan")]), .calendarGone)
        store.content.items = events
        XCTAssertNil(replaceAll([wanted("r/run", "Third plan")]))
        XCTAssertEqual(record.calendarId, "new")
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.titles, ["Third plan"])
    }

    // Removing is also what a delete of everything does
    func testRemovingAMissingCalendarLetsTheNextCallMakeANewOne() {
        replaceAll([run])
        let account = store.content
        store.content = .init()
        XCTAssertEqual(replaceAll([run]), .calendarGone)
        XCTAssertNil(remove())
        XCTAssertNil(storedRecord)
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.titles, ["Easy run"])
        // The earlier one comes back as well
        store.content.calendars.append(StoredCalendar(id: "earlier", title: "Plan Says Run", isWritable: true))
        for (id, item) in account.items {
            store.content.items["earlier-\(id)"] = .init(calendar: "earlier", event: item.event.with(itemId: "earlier-\(id)"))
        }
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.content.items.values.map(\.calendar), ["calendar-default"])
    }

    // MARK: Its events

    func testWritesNothingWhenNothingChanged() {
        replaceAll([run, strength])
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.saves, 2)
        XCTAssertEqual(store.commits, 1)
    }

    func testCommitsAllChangesTogetherAndLeavesTheRunnersEvents() {
        replaceAll([run, strength])
        store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "calendar-default")
        let moved = wanted("p/run", notes: "8 km", "2026-12-30")
        XCTAssertNil(replaceAll([moved, wanted("p/race", "Race", "2027-01-10")]))
        XCTAssertEqual(store.commits, 2)
        XCTAssertEqual(store.titles, ["Dentist", "Easy run", "Race"])
        XCTAssertEqual(store.events("Easy run").first?.times.start, instant("2026-12-30T17:00:00Z"))
    }

    func testAFailedCommitChangesNothing() throws {
        replaceAll([run])
        let before = try XCTUnwrap(storedRecord)
        store.commitError = EKError(.internalFailure)
        let resets = store.resets
        XCTAssertEqual(
            replaceAll([strength]), .failed(step: "saving the calendar", domain: EKErrorDomain, code: 5))
        XCTAssertEqual(store.resets, resets + 2) // before the work and after the failure
        XCTAssertEqual(store.titles, ["Easy run"])
        XCTAssertEqual(storedRecord, before)
        store.commitError = nil
        XCTAssertNil(replaceAll([strength]))
        XCTAssertEqual(store.titles, ["Strength"])
    }

    func testAFailedFirstWriteLeavesOneCalendarForTheNext() {
        store.saveError = EKError(.calendarReadOnly)
        XCTAssertEqual(replaceAll([run]), .failed(step: "saving an event", domain: EKErrorDomain, code: 6))
        store.saveError = nil
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.titles, ["Easy run"])
    }

    func testPutsBackAnEntryTheRunnerMovedYearsAway() {
        replaceAll([run])
        store.change("Easy run") { $0.event = $0.event.with(url: .some(nil)).moved(by: 4000 * day) }
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.events("Easy run").map(\.times.start), [instant("2026-12-28T17:00:00Z")])
    }

    func testLeavesAnEntryTheRunnerMovedToAnotherCalendar() {
        replaceAll([run])
        store.addCalendar("own", "Home")
        store.change("Easy run") { $0.calendar = "own" }
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.events("Easy run").count, 2)
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.items.values.map(\.calendar), ["own"])
    }

    func testAFailedSearchChangesNothing() {
        replaceAll([run])
        store.searchError = CalendarStoreError.noSuchEvent
        XCTAssertEqual(replaceAll([strength])?.message.hasPrefix("searching the calendar failed"), true)
        XCTAssertEqual(remove()?.code, "failed")
        XCTAssertEqual(store.titles, ["Easy run"])
        XCTAssertEqual(record.calendarId, "calendar-default")
    }

    func testAnEntryTheRunnerMadeRepeatIsOneEventAgain() {
        replaceAll([run])
        store.change("Easy run") { $0.repeatsEvery = 7 * day }
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.content.items.values.map(\.repeatsEvery), [nil])
        store.change("Easy run") { $0.repeatsEvery = 7 * day }
        XCTAssertNil(replaceAll([]))
        XCTAssertTrue(store.content.items.isEmpty)
    }

    func testLeavesASeriesThatOnlyPassesItsSlotAlone() {
        replaceAll([run])
        store.content.items = [:]
        // Began long before the range that is searched
        store.addEvent("Easy run", "2020-12-28T17:00:00Z", in: "calendar-default", every: 7 * day)
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.events("Easy run").count, 2)
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.items.values.map(\.repeatsEvery), [7 * day])
    }

    func testMovesPlannedTimesToTheZoneOfThePhone() {
        replaceAll([run, strength])
        zone = newYork
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.events("Easy run").first?.times.start, instant("2026-12-28T23:00:00Z"))
        XCTAssertEqual(record.entries["p/run"]?.timeZone, "America/New_York")
        XCTAssertEqual(record.entries["p/run"]?.times.start, instant("2026-12-28T23:00:00Z"))
    }

    // MARK: The record

    func testTheRecordTakesTheCurrentItemIds() {
        replaceAll([run, strength])
        let before = record.entries
        store.fullSync(dropURLs: true)
        zone = newYork // Changes the timed entry only
        store.change("Strength") { item in
            let times = try! eventTimes(self.strength.when, in: newYork)
            item.event = item.event.with(times: times)
        }
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.content.items.count, 2)
        for (id, title) in [("p/run", "Easy run"), ("p/strength", "Strength")] {
            XCTAssertEqual(record.entries[id]?.itemId, store.events(title).first?.itemId)
        }
        XCTAssertEqual(record.entries["p/strength"]?.times, before["p/strength"]?.times)
        XCTAssertEqual(record.entries["p/strength"]?.timeZone, "Europe/Budapest")
    }

    func testARemovedEntryClaimsNoEqualEventOfTheRunner() {
        replaceAll([run, strength])
        replaceAll([strength])
        XCTAssertEqual(Set(record.entries.keys), ["p/strength"])
        store.addEvent("Easy run", "2026-12-28T17:00:00Z", in: "calendar-default")
        XCTAssertNil(replaceAll([strength]))
        XCTAssertEqual(store.titles, ["Easy run", "Strength"])
    }

    func testTheRecordHoldsNoNotes() throws {
        replaceAll([run])
        let data = try XCTUnwrap(storedRecord)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("8 km"))
    }

    private func breakRecord() {
        defaults.set(Data("no JSON".utf8), forKey: "plansays.calendar.record")
    }

    func testABrokenRecordStillKnowsItsCalendar() {
        for events in [plan, []] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            replaceAll(plan)
            breakRecord()
            logged = []
            XCTAssertNil(replaceAll(events))
            XCTAssertEqual(logged.map { $0.hasPrefix("reading the record failed") }, [true])
            XCTAssertEqual(store.content.calendars.count, 1)
            XCTAssertEqual(store.titles, events.map(\.title))
            XCTAssertEqual(record.calendarId, "calendar-default")
        }
    }

    func testABrokenRecordLetsTheCalendarGo() {
        replaceAll(plan)
        breakRecord()
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
        XCTAssertNil(storedRecord)
        // Nothing is left of it either
        XCTAssertNil(replaceAll([]))
    }

    // Without the record nothing tells the entries from the runner's own events
    func testABrokenRecordRemovesNothingWhenTheAccountDroppedTheMarkers() {
        replaceAll(plan)
        store.fullSync(dropURLs: true)
        breakRecord()
        XCTAssertEqual(remove()?.code, "failed")
        XCTAssertEqual(store.titles, plan.map(\.title))
        XCTAssertNotNil(storedRecord)
    }

    // Neither is written twice nor called up to date
    func testABrokenRecordUpdatesNothingWhenTheAccountDroppedTheMarkers() {
        for events in [plan, []] {
            store = FakeCalendarStore()
            defaults.removePersistentDomain(forName: suite)
            replaceAll(plan)
            store.fullSync(dropURLs: true)
            breakRecord()
            let broken = storedRecord
            XCTAssertEqual(replaceAll(events)?.code, "failed")
            XCTAssertEqual(store.titles, plan.map(\.title))
            XCTAssertEqual(storedRecord, broken)
        }
    }

    // An earlier version kept the calendar in the record only
    func testABrokenRecordOfAnEarlierVersionCountsAsNoneForAnUpdateWithEntriesOnly() {
        replaceAll(plan)
        storedRecord = Data("no JSON".utf8)
        XCTAssertEqual(remove()?.message.hasPrefix("reading the record failed"), true)
        XCTAssertEqual(replaceAll([])?.message.hasPrefix("reading the record failed"), true)
        XCTAssertEqual(store.titles, plan.map(\.title))
        XCTAssertNotNil(storedRecord)
        XCTAssertNil(replaceAll(plan))
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.titles, plan.map(\.title))
    }

    // MARK: Accounts that change what they store

    func testDoesNotWriteAgainWhatTheAccountChangedAsItWasSaved() {
        let run = wanted("p/run", notes: "8 km\n9 km", time: "18:07")
        store.rewrite = { $0.with(notes: "8 km 9 km").moved(by: -20) }
        replaceAll([run])
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.saves, 1)
        // The runner's edit is still put back, and so is a change of the entry
        store.change("Easy run") { $0.event = $0.event.with(notes: "Bring water") }
        replaceAll([run])
        XCTAssertEqual(store.saves, 2)
        replaceAll([wanted("p/run", notes: "10 km", time: "18:07")])
        XCTAssertEqual(store.saves, 3)
    }

    func testWritesNothingAgainForAnAccountWithoutURLsOrAvailability() {
        store.hasAvailability = false
        store.rewrite = { $0.with(url: .some(nil)) }
        replaceAll([run, strength])
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(store.saves, 2)
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    func testPutsBackTheSameEditOfAvailabilityEveryTime() {
        replaceAll([run])
        for saves in 2...4 {
            store.change("Easy run") { $0.event = $0.event.with(isFree: true) }
            replaceAll([run])
            XCTAssertEqual(store.saves, saves)
        }
    }

    func testWritesOnlyOnceMoreWhatTheAccountChangedAfterTheSync() {
        let server = { self.store.change("Easy run") { $0.event = $0.event.with(notes: "8  km") } }
        for _ in 0..<4 {
            replaceAll([run])
            server()
        }
        XCTAssertEqual(store.saves, 2)
    }

    func testPutsBackTheSameEditOfATitleOrADayEveryTime() {
        replaceAll([run])
        for saves in 2...4 {
            store.change("Easy run") { $0.event = $0.event.with(title: "Run with Anna") }
            replaceAll([run])
            XCTAssertEqual(store.saves, saves)
        }
        for saves in 5...7 {
            store.change("Easy run") { $0.event = $0.event.moved(by: day) }
            replaceAll([run])
            XCTAssertEqual(store.saves, saves)
        }
    }

    // MARK: Removing

    func testRemovesTheCalendarWhenOnlyItsEventsAreInIt() {
        replaceAll([run, strength])
        XCTAssertEqual(store.titles, ["Easy run", "Strength"])
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
        XCTAssertNil(record.calendarId)
        XCTAssertNil(replaceAll([run])) // Not calendarGone
    }

    func testKeepsTheCalendarWithEventsOfTheRunner() {
        replaceAll([run, strength])
        // Also when that is years away
        store.addEvent("Marathon", "2034-04-02T07:00:00Z", in: "calendar-default")
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.titles, ["Marathon"])
        XCTAssertNil(record.calendarId)
    }

    // Without a record it can't tell its calendar from a partner's
    func testRemovesNothingAfterAReinstallUntilItWroteAgain() {
        replaceAll([run, wanted("p/old", "Old run", "2022-05-01")])
        defaults.removePersistentDomain(forName: suite)
        XCTAssertNil(remove())
        XCTAssertEqual(store.titles, ["Easy run", "Old run"])
        XCTAssertNil(replaceAll([run]))
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    func testKeepsTheCalendarWhenTheSearchMissedItsEvents() {
        replaceAll([run])
        store.missedBySearch = Set(store.content.items.keys)
        XCTAssertEqual(remove()?.message.hasPrefix("searching the calendar failed"), true)
        XCTAssertEqual(store.titles, ["Easy run"])
        XCTAssertEqual(record.calendarId, "calendar-default")
        // The runner deleted them
        store.missedBySearch = []
        store.content.items = [:]
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    func testRemovesTheEventsWhenTheCalendarCannotGo() {
        for error in [EKError.Code.calendarIsImmutable, .sourceDoesNotAllowCalendarAddDelete] {
            for atCommit in [false, true] {
                store = FakeCalendarStore()
                defaults.removePersistentDomain(forName: suite)
                replaceAll([run, strength])
                if atCommit { store.removalErrorAtCommit = EKError(error) } else { store.removalError = EKError(error) }
                XCTAssertNil(remove())
                XCTAssertEqual(store.content.calendars.count, 1)
                XCTAssertTrue(store.content.items.isEmpty)
                XCTAssertNil(record.calendarId)
            }
        }
    }

    func testRemovingIsFineWithoutACalendar() {
        XCTAssertNil(remove())
        store.addCalendar("own", "Plan Says Run")
        XCTAssertNil(remove())
        XCTAssertEqual(store.content.calendars.count, 1)
        store.content = .init()
        replaceAll([run])
        XCTAssertEqual(record.calendarId, "calendar-default")
        store.content = .init()
        XCTAssertNil(remove())
        XCTAssertNil(record.calendarId)
    }

    // A moved occurrence can go with the series it belongs to
    func testRemovingAnEventThatIsGoneIsDone() {
        replaceAll([run, strength])
        store.onRemoveEvent = { [store] in
            store!.onRemoveEvent = {}
            store!.content.items["item-2"] = nil
        }
        XCTAssertNil(replaceAll([wanted("p/new", "New run")]))
        XCTAssertEqual(store.titles, ["New run"])
    }

    func testAFailedRemovalCanBeTriedAgain() {
        replaceAll([run])
        store.commitError = EKError(.internalFailure)
        XCTAssertEqual(remove()?.code, "failed")
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertEqual(store.titles, ["Easy run"])
        store.commitError = nil
        XCTAssertNil(remove())
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    // MARK: Search

    func testSearchesAYearAroundEverythingWantedAndRecorded() throws {
        replaceAll([wanted("p/old", "Old run", "2022-05-01")])
        replaceAll([wanted("p/new", "New run", "2028-05-01")])
        let range = try XCTUnwrap(store.ranges.last)
        XCTAssertLessThanOrEqual(range.start, instant("2021-05-01T16:00:00Z"))
        XCTAssertGreaterThanOrEqual(range.end, instant("2029-05-01T16:00:00Z"))
    }

    // A manipulated file can hold any date
    func testSearchesABoundedRangeWhateverTheEntriesSay() throws {
        XCTAssertEqual(replaceAll([
            WantedEvent(id: "p/long", title: "Long", notes: nil, when: .local(date: "2026-12-28", time: "18:00", durationS: Int(1e18))),
        ])?.code, "invalidEvent")
        let far = [wanted("p/first", "First", "0001-01-01"), wanted("p/last", "Last", "9999-12-31")]
        XCTAssertNil(replaceAll(far))
        XCTAssertNil(replaceAll(far))
        XCTAssertEqual(store.saves, 2)
        // As an earlier version can have written it
        var stored = record
        let times = EventTimes(start: .distantPast, end: Date(timeIntervalSince1970: 1e18), allDay: false)
        stored.entries["p/long"] = WrittenEvent(itemId: "none", title: "Long", times: times, timeZone: "Europe/Budapest")
        try CalendarRecordStore(defaults: defaults).write(stored)
        XCTAssertNil(replaceAll([run]))
        XCTAssertNil(remove())
        XCTAssertFalse(store.ranges.isEmpty)
        for range in store.ranges {
            XCTAssertTrue(range.contains(instant("2026-12-24T10:00:00Z")))
            guard range.duration < 101 * 366 * day else { return XCTFail("searched \(range.duration / day) days") }
            XCTAssertLessThanOrEqual(searchParts(range).count, 26)
        }
    }

    // MARK: Logs

    func testLogsTheStepDomainAndCodeOfEveryFailure() async {
        store.commitError = EKError(.internalFailure)
        replaceAll([run])
        XCTAssertEqual(logged, ["saving the calendar failed (EKErrorDomain 5)"])
        logged = []
        remove()
        XCTAssertEqual(logged, ["saving the calendar failed (EKErrorDomain 5)"])
        logged = []
        store.accessError = EKError(.internalFailure)
        _ = await sync.requestAccess()
        XCTAssertEqual(logged, ["asking for access failed (EKErrorDomain 5)"])
    }

    func testLogsWhatKeepsTheCalendarFromBeingUpdated() {
        store.refusing = ["default", "icloud", "phone"]
        replaceAll([run])
        XCTAssertEqual(
            logged,
            Array(repeating: "making the calendar failed (EKErrorDomain 17)", count: 3) + ["no account takes a new calendar"])
        store.refusing = []
        replaceAll([run])
        logged = []
        store.content = .init()
        replaceAll([run])
        store.status = .denied
        replaceAll([run])
        XCTAssertEqual(logged, [
            "the calendar of Plan Says Run can't be found", "Plan Says Run has no full access to the calendars",
        ])
    }

    func testLogsACalendarThatCannotGo() {
        replaceAll([run])
        store.removalError = EKError(.calendarIsImmutable)
        XCTAssertNil(remove())
        XCTAssertEqual(logged, ["removing the calendar failed (EKErrorDomain 16)"])
    }

    // MARK: Access and order

    func testNeedsFullAccess() {
        for status in [EKAuthorizationStatus.notDetermined, .denied, .restricted, .writeOnly] {
            store.status = status
            XCTAssertEqual(replaceAll([run]), status == .restricted ? .restricted : .notAuthorized)
            XCTAssertNil(remove()) // It never made a calendar
        }
        XCTAssertTrue(store.triedAccounts.isEmpty)
        store.status = .fullAccess
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.resets, 1) // Shows the calendars to a store made before access was given
        store.status = .denied
        XCTAssertEqual(remove(), .notAuthorized)
        store.status = .restricted
        XCTAssertEqual(remove()?.code, "restricted")
        XCTAssertEqual(record.calendarId, "calendar-default")
    }

    func testNamesTheAccess() {
        let names = [EKAuthorizationStatus.notDetermined, .denied, .restricted, .writeOnly, .fullAccess]
            .map(calendarAuthorization)
        XCTAssertEqual(names, ["notDetermined", "denied", "restricted", "denied", "authorized"])
    }

    func testRunsCallsInOrderOffTheMainThread() {
        let sync = sync
        let lock = NSLock()
        var running = 0
        var overlapped = false
        var onMain = false
        store.onWork = {
            lock.withLock {
                running += 1
                overlapped = overlapped || running > 1
                onMain = onMain || Thread.isMainThread
            }
            Thread.sleep(forTimeInterval: 0.05)
            lock.withLock { running -= 1 }
        }
        let done = (0..<3).map { expectation(description: "\($0)") }
        sync.replaceAll([run]) { _ in done[0].fulfill() }
        sync.replaceAll([run, strength]) { _ in done[1].fulfill() }
        sync.remove { _ in done[2].fulfill() }
        wait(for: done, timeout: 5, enforceOrder: true)
        XCTAssertFalse(overlapped)
        XCTAssertFalse(onMain)
        XCTAssertEqual(store.saves, 2)
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    // MARK: The plugin

    private func call(
        _ method: String, _ options: [String: Any] = [:], _ run: (CalendarSyncPlugin, CAPPluginCall) -> Void
    ) throws -> (data: PluginCallResultData?, error: CAPPluginCallError?) {
        let plugin = CalendarSyncPlugin()
        plugin.sync = sync
        XCTAssertTrue(plugin.pluginMethods.contains { $0.name == method })
        let done = expectation(description: method)
        var answer: (PluginCallResultData?, CAPPluginCallError?)
        let call = try XCTUnwrap(CAPPluginCall(
            callbackId: method, methodName: method, options: JSTypes.coerceDictionaryToJSObject(options),
            success: { result, _ in answer.0 = result?.data; done.fulfill() },
            error: { answer.1 = $0; done.fulfill() }))
        run(plugin, call)
        wait(for: [done], timeout: 5)
        return answer
    }

    func testThePluginWritesAndRemovesEvents() throws {
        let events: [[String: Any]] = [
            ["id": "p/run", "title": "Easy run", "notes": "8 km",
             "when": ["kind": "local", "date": "2026-12-28", "time": "18:00", "durationS": 3600] as [String: Any]],
        ]
        XCTAssertNil(try call("replaceAll", ["events": events]) { $0.replaceAll($1) }.error)
        XCTAssertEqual(store.titles, ["Easy run"])
        XCTAssertNil(try call("remove") { $0.remove($1) }.error)
        XCTAssertTrue(store.content.calendars.isEmpty)
    }

    func testThePluginReportsTheAccess() throws {
        XCTAssertEqual(try call("status") { $0.status($1) }.data?["authorization"] as? String, "authorized")
        store.status = .writeOnly
        let asked = try call("requestAuthorization") { $0.requestAuthorization($1) }
        XCTAssertEqual(asked.data?["authorization"] as? String, "denied")
        store.accessError = EKError(.internalFailure)
        XCTAssertEqual(try call("requestAuthorization") { $0.requestAuthorization($1) }.error?.code, "failed")
    }

    func testARejectionNamesNoWordsOrTimes() throws {
        let bad: [[String: Any]] = [
            [:],
            ["events": "Easy run"],
            ["events": [["id": "p/run", "title": "Easy run", "when": ["kind": "day", "date": "2026-02-30"]] as [String: Any]]],
        ]
        for options in bad {
            let error = try XCTUnwrap(call("replaceAll", options) { $0.replaceAll($1) }.error)
            XCTAssertEqual(error.code, "invalidEvent")
            for text in [error.message] + logged {
                XCTAssertFalse(text.contains("p/run") || text.contains("2026") || text.contains("Easy"), text)
            }
        }
        XCTAssertEqual(logged, [
            "invalid events: not a list", "invalid events: not a list", "invalid event 0: not a date and time",
        ])
        store.commitError = EKError(.internalFailure)
        let error = try XCTUnwrap(call("replaceAll", ["events": [
            ["id": "p/run", "title": "Easy run", "when": ["kind": "day", "date": "2026-12-28"]] as [String: Any],
        ]]) { $0.replaceAll($1) }.error)
        XCTAssertEqual(error.message, "saving the calendar failed (EKErrorDomain 5)")
    }
}
