import Capacitor
import EventKit
import XCTest
@testable import PlansaysCapacitorWatch

private let budapest = TimeZone(identifier: "Europe/Budapest")!
private let newYork = TimeZone(identifier: "America/New_York")!
private let day: TimeInterval = 86400

private func instant(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso)!
}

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
        if refusing.contains(account) { throw EKError(.sourceDoesNotAllowCalendarAddDelete) }
        return addCalendar("calendar-\(account)", title)
    }

    func removeCalendar(_ id: String) throws {
        current.calendars.removeAll { $0.id == id }
        current.items = current.items.filter { $0.value.calendar != id }
    }

    func events(in calendar: String, _ range: DateInterval) -> [ExistingEvent] {
        ranges.append(range)
        return content.items.values.filter { $0.calendar == calendar }.flatMap { item in
            guard let step = item.repeatsEvery else {
                return range.contains(item.event.times.start) ? [item.event] : []
            }
            let later = (1...600).map { item.event.moved(by: Double($0) * step) }
            return [item.event] + later.filter { range.contains($0.times.start) }
        }
    }

    func save(
        _ event: WantedEvent, at times: EventTimes, in timeZone: TimeZone, calendar: String, itemId: String?
    ) throws -> () -> ExistingEvent {
        if let saveError { throw saveError }
        saves += 1
        let id = itemId ?? newId()
        current.items[id] = Item(calendar: calendar, event: rewrite(ExistingEvent(
            itemId: id, url: markerURL(event.id), title: event.title, notes: event.notes, times: times,
            isFree: times.allDay)))
        return { self.content.items[id]!.event }
    }

    func removeEvent(_ itemId: String) throws {
        guard current.items.removeValue(forKey: itemId) != nil else { throw CalendarStoreError.noSuchEvent }
    }

    func commit() throws {
        if let commitError { throw commitError }
        commits += 1
        if let pending { content = pending }
        pending = nil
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
    func fullSync(dropURLs: Bool) {
        content.items = Dictionary(uniqueKeysWithValues: content.items.values.map { item in
            var item = item
            item.event = item.event.with(itemId: newId(), url: dropURLs ? .some(nil) : nil)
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

private extension ExistingEvent {
    func with(
        itemId: String? = nil, url: URL?? = nil, title: String? = nil, notes: String?? = nil, times: EventTimes? = nil
    ) -> ExistingEvent {
        ExistingEvent(
            itemId: itemId ?? self.itemId, url: url ?? self.url, title: title ?? self.title,
            notes: notes ?? self.notes, times: times ?? self.times, isFree: isFree)
    }

    func moved(by seconds: TimeInterval) -> ExistingEvent {
        with(times: EventTimes(
            start: times.start.addingTimeInterval(seconds), end: times.end.addingTimeInterval(seconds),
            allDay: times.allDay))
    }
}

final class CalendarSyncPluginTests: XCTestCase {
    private var suite: String!
    private var defaults: UserDefaults!
    private var store: FakeCalendarStore!
    private var zone = budapest

    private let run = wanted("p/run", notes: "8 km")
    private let strength = wanted("p/strength", "Strength", "2026-12-29", time: nil)

    override func setUp() {
        suite = "CalendarSyncPluginTests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
        store = FakeCalendarStore()
        zone = budapest
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
    }

    // A new one for each call, as after a launch: what it needs is in the record
    private var sync: CalendarSync {
        CalendarSync(
            store: store, defaults: defaults, now: { instant("2026-12-24T10:00:00Z") }, timeZone: { [zone] in zone })
    }

    private var record: CalendarRecord { CalendarRecordStore(defaults: defaults).read() }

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

    func testTheFirstCallMakesTheCalendarInTheDefaultAccount() {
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

    func testSaysWhenNoAccountTakesTheCalendar() {
        store.refusing = ["default", "icloud", "phone"]
        XCTAssertEqual(replaceAll([run]), .noAccount)
        XCTAssertNil(record.calendarId)
        store.accountIds = []
        XCTAssertEqual(replaceAll([run]), .noAccount)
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
        replaceAll([run, strength])
        defaults.removePersistentDomain(forName: suite)
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(record.calendarId, "calendar-default")
        XCTAssertEqual(store.content.calendars.count, 2)
        XCTAssertEqual(store.commits, 1)
        XCTAssertEqual(Set(record.entries.keys), ["p/run", "p/strength"])
    }

    func testFindsItsCalendarByItsEventsWhenAFullSyncGaveNewIds() {
        replaceAll([run, strength])
        store.fullSync(dropURLs: true)
        store.content.calendars = [StoredCalendar(id: "new", title: "Plan Says Run", isWritable: true)]
        store.content.items = store.content.items.mapValues { .init(calendar: "new", event: $0.event) }
        XCTAssertNil(replaceAll([run, strength]))
        XCTAssertEqual(record.calendarId, "new")
        XCTAssertEqual(store.content.items.count, 2)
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

    func testDoesNotMakeADeletedCalendarAgainUntilAskedAgain() {
        replaceAll([run])
        store.content = .init()
        XCTAssertEqual(replaceAll([run]), .calendarGone)
        XCTAssertEqual(store.content.calendars.count, 0)
        XCTAssertNil(record.calendarId)
        XCTAssertTrue(record.entries.isEmpty)
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.titles, ["Easy run"])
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
        let before = defaults.dictionaryRepresentation()["openrun.calendar.record"] as? Data
        store.commitError = EKError(.internalFailure)
        let resets = store.resets
        XCTAssertEqual(
            replaceAll([strength]), .failed(step: "saving the calendar", domain: EKErrorDomain, code: 5))
        XCTAssertEqual(store.resets, resets + 2) // before the work and after the failure
        XCTAssertEqual(store.titles, ["Easy run"])
        XCTAssertEqual(defaults.data(forKey: "openrun.calendar.record"), try XCTUnwrap(before))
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
        let data = try XCTUnwrap(defaults.data(forKey: "openrun.calendar.record"))
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("8 km"))
    }

    func testABrokenRecordCountsAsNone() {
        replaceAll([run])
        defaults.set(Data("no JSON".utf8), forKey: "openrun.calendar.record")
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.content.calendars.count, 1)
        XCTAssertEqual(store.titles, ["Easy run"])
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

    func testRemovesAfterAReinstallAlsoOldEvents() {
        replaceAll([run, wanted("p/old", "Old run", "2022-05-01")])
        store.addEvent("Dentist", "2026-12-28T17:00:00Z", in: "calendar-default")
        defaults.removePersistentDomain(forName: suite)
        XCTAssertEqual(store.titles, ["Dentist", "Easy run", "Old run"])
        XCTAssertNil(remove())
        XCTAssertEqual(store.titles, ["Dentist"])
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

    // MARK: Access and order

    func testNeedsFullAccess() {
        for status in [EKAuthorizationStatus.notDetermined, .denied, .restricted, .writeOnly] {
            store.status = status
            XCTAssertEqual(replaceAll([run]), .notAuthorized)
            XCTAssertEqual(remove(), .notAuthorized)
        }
        XCTAssertTrue(store.triedAccounts.isEmpty)
        store.status = .fullAccess
        XCTAssertNil(replaceAll([run]))
        XCTAssertEqual(store.resets, 1) // Shows the calendars to a store made before access was given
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
            XCTAssertFalse(error.message.contains("p/run") || error.message.contains("2026") || error.message.contains("Easy"))
        }
        store.commitError = EKError(.internalFailure)
        let error = try XCTUnwrap(call("replaceAll", ["events": [
            ["id": "p/run", "title": "Easy run", "when": ["kind": "day", "date": "2026-12-28"]] as [String: Any],
        ]]) { $0.replaceAll($1) }.error)
        XCTAssertEqual(error.message, "saving the calendar failed (EKErrorDomain 5)")
    }
}
