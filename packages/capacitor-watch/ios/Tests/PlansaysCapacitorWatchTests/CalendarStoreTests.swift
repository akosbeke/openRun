import EventKit
import XCTest
@testable import PlansaysCapacitorWatch

// Works on events that are never saved, which needs no access
final class CalendarStoreTests: XCTestCase {
    private let store = EKEventStore()
    private let run = WantedEvent(
        id: "p/run", title: "Easy run", notes: "8 km", when: .local(date: "2026-12-28", time: "18:00", durationS: 3600))
    private let strength = WantedEvent(id: "p/s", title: "Strength", notes: nil, when: .day(date: "2026-12-29"))

    func testFillsATimedEvent() throws {
        let event = EKEvent(eventStore: store)
        let times = try eventTimes(run.when, in: budapest)
        fill(event, with: run, at: times, in: budapest, hasAvailability: true)
        XCTAssertEqual(event.title, "Easy run")
        XCTAssertEqual(event.notes, "8 km")
        XCTAssertEqual(event.url, markerURL("p/run"))
        XCTAssertEqual(event.timeZone, budapest)
        XCTAssertEqual(event.startDate, times.start)
        XCTAssertEqual(event.endDate, times.end)
        XCTAssertFalse(event.isAllDay)
    }

    // When a timed event becomes an all-day one, EventKit moves its alarms itself
    func testClearsARecurrenceAndKeepsAlarms() throws {
        let event = EKEvent(eventStore: store)
        fill(event, with: run, at: try eventTimes(run.when, in: budapest), in: budapest, hasAvailability: false)
        event.addAlarm(EKAlarm(relativeOffset: -1800))
        event.addRecurrenceRule(EKRecurrenceRule(recurrenceWith: .weekly, interval: 1, end: nil))
        XCTAssertTrue(event.hasRecurrenceRules)
        let moved = WantedTime.local(date: "2026-12-30", time: "07:00", durationS: 1800)
        fill(event, with: run, at: try eventTimes(moved, in: budapest), in: budapest, hasAvailability: false)
        XCTAssertFalse(event.hasRecurrenceRules)
        XCTAssertEqual(event.alarms?.map(\.relativeOffset), [-1800])
    }

    // Another process can delete an event between the search and the read. A new one has no dates either
    func testAnEventWithoutDatesIsAnError() {
        XCTAssertThrowsError(try existingEvent(EKEvent(eventStore: store)))
    }

    func testATimedEventBecomesAnAllDayOne() throws {
        let event = EKEvent(eventStore: store)
        fill(event, with: run, at: try eventTimes(run.when, in: budapest), in: budapest, hasAvailability: false)
        fill(event, with: strength, at: try eventTimes(strength.when, in: budapest), in: budapest, hasAvailability: false)
        XCTAssertTrue(event.isAllDay)
        XCTAssertNil(event.timeZone)
        XCTAssertNil(event.notes)
    }

    func testReadsWhatItWrote() throws {
        let zone = NSTimeZone.default
        for wanted in [run, strength] {
            let event = EKEvent(eventStore: store)
            fill(event, with: wanted, at: try eventTimes(wanted.when, in: zone), in: zone, hasAvailability: false)
            let changes = try calendarChanges(
                wanted: [wanted], existing: [try existingEvent(event)], record: [:], timeZone: zone)
            XCTAssertTrue(changes.add.isEmpty && changes.update.isEmpty && changes.remove.isEmpty, wanted.title)
        }
    }

    // An event that isn't saved has no availability to read back
    func testAllDayEntriesAreFreeAndTimedOnesBusy() throws {
        XCTAssertEqual(availability(try eventTimes(strength.when, in: budapest)), .free)
        XCTAssertEqual(availability(try eventTimes(run.when, in: budapest)), .busy)
    }

    // A work account must not get the training while there is iCloud
    func testTriesICloudThenTheDefaultAccountThenThePhone() {
        let all: [(id: String, type: EKSourceType, title: String)] = [
            ("phone", .local, "Default"), ("work", .exchange, "Work"), ("dav", .calDAV, "Fastmail"),
            ("icloud", .calDAV, "iCloud"), ("birthdays", .birthdays, "Birthdays"),
        ]
        XCTAssertEqual(accountsToTry(defaultAccount: "work", all: all), ["icloud", "work", "phone"])
        XCTAssertEqual(accountsToTry(defaultAccount: "icloud", all: all), ["icloud", "phone"])
        XCTAssertEqual(accountsToTry(defaultAccount: "phone", all: all), ["icloud", "phone"])
        XCTAssertEqual(accountsToTry(defaultAccount: nil, all: all), ["icloud", "phone"])
        XCTAssertEqual(accountsToTry(defaultAccount: "work", all: all.filter { $0.id != "icloud" }), ["work", "phone"])
        XCTAssertEqual(accountsToTry(defaultAccount: nil, all: []), [])
    }

    func testSearchesInPartsOfAtMostFourYears() throws {
        let start = Date(timeIntervalSince1970: 0)
        let range = DateInterval(start: start, duration: 10 * 366 * 86400)
        let parts = searchParts(range)
        XCTAssertEqual(parts.first?.start, range.start)
        XCTAssertEqual(parts.last?.end, range.end)
        for (part, next) in zip(parts, parts.dropFirst()) { XCTAssertEqual(part.end, next.start) }
        for part in parts {
            let fourYears = try XCTUnwrap(Calendar(identifier: .gregorian).date(byAdding: .year, value: 4, to: part.start))
            XCTAssertLessThanOrEqual(part.end, fourYears)
        }
        XCTAssertEqual(searchParts(DateInterval(start: start, duration: 86400)).count, 1)
    }

    func testNothingToDoIsNoError() {
        // What Swift throws for a method that returns false and leaves its error nil
        XCTAssertNoThrow(try allowingNoChange { throw _convertNSErrorToError(nil) })
        XCTAssertThrowsError(try allowingNoChange { throw EKError(.calendarReadOnly) })
    }
}

// The calendars of the phone. A package test runs without an app, which iOS gives no access
final class EventKitStoreTests: XCTestCase {
    private var suite: String!
    private var defaults: UserDefaults!

    override func setUpWithError() throws {
        try XCTSkipUnless(
            EKEventStore.authorizationStatus(for: .event) == .fullAccess, "This test host has no access to calendars")
        suite = "EventKitStoreTests-\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
    }

    override func tearDown() {
        defaults?.removePersistentDomain(forName: suite)
    }

    func testKeepsACalendarInEventKit() throws {
        let events = [
            WantedEvent(id: "p/day", title: "Strength", notes: nil, when: .day(date: "2026-12-29")),
            WantedEvent(id: "p/local", title: "Easy run", notes: "8 km", when: .local(date: "2026-12-28", time: "18:00", durationS: 3000)),
            WantedEvent(
                id: "p/exact", title: "Long run", notes: nil,
                when: .exact(start: Date(timeIntervalSince1970: 1_797_750_007), end: Date(timeIntervalSince1970: 1_797_757_219))),
        ]
        let sync = CalendarSync(store: EventKitStore(), defaults: defaults)
        let result = { (start: (@escaping (Result<Void, CalendarSyncError>) -> Void) -> Void) in
            let done = self.expectation(description: "done")
            start {
                if case .failure(let error) = $0 { XCTFail(error.message) }
                done.fulfill()
            }
            self.wait(for: [done], timeout: 30)
        }
        defer { result { sync.remove(done: $0) } }

        result { sync.replaceAll(events, done: $0) }
        let first = try CalendarRecordStore(defaults: defaults).read()
        let calendar = try XCTUnwrap(first.calendarId)
        let existing = try EventKitStore().events(
            in: calendar, DateInterval(start: Date(timeIntervalSince1970: 1_790_000_000), duration: 366 * 86400))
        XCTAssertEqual(Set(existing.map(\.title)), ["Strength", "Easy run", "Long run"])
        // Not even with an empty record, which has nothing accepted
        let changes = try calendarChanges(wanted: events, existing: existing, record: [:], timeZone: NSTimeZone.default)
        XCTAssertTrue(changes.add.isEmpty && changes.update.isEmpty && changes.remove.isEmpty)

        result { sync.replaceAll(events, done: $0) }
        XCTAssertEqual(
            try CalendarRecordStore(defaults: defaults).read().entries.mapValues(\.itemId), first.entries.mapValues(\.itemId))

        result { sync.remove(done: $0) }
        XCTAssertFalse(EventKitStore().calendars().contains { $0.id == calendar })
    }
}
