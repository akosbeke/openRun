import EventKit
import XCTest
@testable import PlansaysCapacitorWatch

// The calendar plugin on the simulator's own calendars. These tests run inside the app, which has the
// access; the package's tests use a stand-in. Every check reads through a store of its own.
final class RealCalendarTests: XCTestCase {
    private var defaults: [UserDefaults] = []
    private var before: Set<String> = []

    override func setUpWithError() throws {
        continueAfterFailure = false
        XCTAssertEqual(EKEventStore.authorizationStatus(for: .event), .fullAccess, "Run through scripts/ios-simtest.sh")
        before = Set(EKEventStore().calendars(for: .event).map(\.calendarIdentifier))
    }

    override func tearDownWithError() throws {
        let store = EKEventStore()
        for calendar in newCalendars(store) { try store.removeCalendar(calendar, commit: true) }
    }

    func testWritesUpdatesAndRemovesTheSessions() async throws {
        let phone = makePhone()
        try await replaceAll(phone, sessions())
        let store = EKEventStore()
        let calendar = try XCTUnwrap(newCalendars(store).first)
        XCTAssertEqual(calendar.title, "Plan Says Run")
        var events = byTitle(store, calendar)
        XCTAssertEqual(Set(events.keys), ["Run 1", "Run 2", "Run 3", "Run 4", "Race"])
        let run = try XCTUnwrap(events["Run 1"]), day = try XCTUnwrap(events["Run 4"])
        XCTAssertEqual(run.notes, "Easy")
        XCTAssertEqual(run.endDate.timeIntervalSince(run.startDate), 3600)
        XCTAssertEqual(Calendar.current.component(.hour, from: run.startDate), 7)
        XCTAssertFalse(run.isAllDay)
        XCTAssertTrue(day.isAllDay)
        XCTAssertTrue(Calendar.current.isDate(day.startDate, inSameDayAs: date(4)))
        XCTAssertTrue(Calendar.current.isDate(day.endDate, inSameDayAs: date(4)))

        // Only what changed is written
        let written = events.mapValues(\.lastModifiedDate)
        let ids = events.mapValues(\.calendarItemIdentifier)
        try await Task.sleep(for: .seconds(2)) // lastModifiedDate counts whole seconds
        var changed = sessions()
        changed[1] = session(2, notes: "Hard")
        changed.removeLast()
        try await replaceAll(phone, changed)
        store.reset()
        events = byTitle(store, try XCTUnwrap(newCalendars(store).first))
        XCTAssertEqual(Set(events.keys), ["Run 1", "Run 2", "Run 3", "Run 4"])
        XCTAssertEqual(events["Run 2"]?.notes, "Hard")
        for title in ["Run 1", "Run 3", "Run 4"] {
            XCTAssertEqual(events[title]?.lastModifiedDate, written[title], "\(title) was written again")
        }
        for (title, event) in events { XCTAssertEqual(event.calendarItemIdentifier, ids[title]) }

        try await remove(phone)
        store.reset()
        XCTAssertEqual(newCalendars(store), [])
    }

    func testPutsBackASessionTheRunnerMovedFarAwayOrMadeRepeat() async throws {
        let phone = makePhone()
        try await replaceAll(phone, sessions())
        let store = EKEventStore()
        let calendar = try XCTUnwrap(newCalendars(store).first)
        let events = byTitle(store, calendar)
        let moved = try XCTUnwrap(events["Run 1"]), repeating = try XCTUnwrap(events["Run 2"])
        moved.startDate = date(3 * 365)
        moved.endDate = date(3 * 365).addingTimeInterval(3600)
        try store.save(moved, span: .thisEvent)
        repeating.addRecurrenceRule(EKRecurrenceRule(recurrenceWith: .weekly, interval: 1, end: nil))
        try store.save(repeating, span: .futureEvents)

        try await replaceAll(phone, sessions())
        store.reset()
        let all = allEvents(store, calendar)
        XCTAssertEqual(all.map(\.title).sorted(), ["Race", "Run 1", "Run 2", "Run 3", "Run 4"])
        XCTAssertFalse(all.contains(where: \.hasRecurrenceRules))
        let run = try XCTUnwrap(all.first { $0.title == "Run 1" })
        XCTAssertTrue(Calendar.current.isDate(run.startDate, inSameDayAs: date(1)))
    }

    func testLeavesTheRunnersOwnEventWithItsCalendar() async throws {
        let phone = makePhone()
        try await replaceAll(phone, sessions())
        let store = EKEventStore()
        let calendar = try XCTUnwrap(newCalendars(store).first)
        let own = EKEvent(eventStore: store)
        own.calendar = calendar
        own.title = "Physio"
        own.startDate = date(2)
        own.endDate = date(2).addingTimeInterval(1800)
        try store.save(own, span: .thisEvent)

        try await remove(phone)
        store.reset()
        let left = try XCTUnwrap(newCalendars(store).first, "The runner's event went with the calendar")
        XCTAssertEqual(allEvents(store, left).map(\.title), ["Physio"])
    }

    func testTwoPhonesWithACalendarEachEndWithOne() async throws {
        let first = makePhone(), second = makePhone()
        try await replaceAll(first, sessions())
        // Hidden from the second phone, as before the first one's calendar has reached it
        let store = EKEventStore()
        let calendar = try XCTUnwrap(newCalendars(store).first)
        calendar.title = "Not there yet"
        try store.saveCalendar(calendar, commit: true)
        try await replaceAll(second, sessions())
        calendar.title = "Plan Says Run"
        try store.saveCalendar(calendar, commit: true)
        store.reset()
        XCTAssertEqual(newCalendars(store).count, 2)

        // Not each phone filling its own again and emptying the other's
        var inUse: [String] = []
        for phone in [first, second, first, second] {
            try await replaceAll(phone, sessions())
            store.reset()
            let filled = newCalendars(store).filter { !allEvents(store, $0).isEmpty }
            XCTAssertEqual(filled.map { allEvents(store, $0).count }, [5])
            inUse.append(filled[0].calendarIdentifier)
        }
        XCTAssertEqual(Set(inUse).count, 1, "The phones keep moving the sessions")
        try await remove(second)
        store.reset()
        XCTAssertEqual(newCalendars(store), [])
    }

    // A sync with a record of its own
    private func makePhone() -> CalendarSync {
        let name = "RealCalendarTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        addTeardownBlock { defaults.removePersistentDomain(forName: name) }
        return CalendarSync(store: EventKitStore(), defaults: defaults)
    }

    private func replaceAll(_ phone: CalendarSync, _ events: [WantedEvent]) async throws {
        try await withCheckedThrowingContinuation { done in
            phone.replaceAll(events) { done.resume(with: $0) }
        }
    }

    private func remove(_ phone: CalendarSync) async throws {
        try await withCheckedThrowingContinuation { done in
            phone.remove { done.resume(with: $0) }
        }
    }

    // Three at a time of day, one all day and one at an instant
    private func sessions() -> [WantedEvent] {
        let start = date(5)
        return (1...3).map { session($0) } + [
            WantedEvent(id: "plan/4", title: "Run 4", notes: nil, when: .day(date: text(4))),
            WantedEvent(
                id: "plan/5", title: "Race", notes: nil, when: .exact(start: start, end: start.addingTimeInterval(5400))),
        ]
    }

    private func session(_ days: Int, notes: String = "Easy") -> WantedEvent {
        WantedEvent(
            id: "plan/\(days)", title: "Run \(days)", notes: notes,
            when: .local(date: text(days), time: "07:00", durationS: 3600))
    }

    // Noon, so a change of the clocks doesn't move the day
    private func date(_ days: Int) -> Date {
        let calendar = Calendar.current
        let today = calendar.date(bySettingHour: 12, minute: 0, second: 0, of: Date())!
        return calendar.date(byAdding: .day, value: days, to: today)!
    }

    private func text(_ days: Int) -> String {
        let parts = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: date(days))
        return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
    }

    private func newCalendars(_ store: EKEventStore) -> [EKCalendar] {
        store.calendars(for: .event).filter { !before.contains($0.calendarIdentifier) }
    }

    private func allEvents(_ store: EKEventStore, _ calendar: EKCalendar) -> [EKEvent] {
        store.events(matching: store.predicateForEvents(
            withStart: date(-30), end: date(3 * 365 + 30), calendars: [calendar]))
    }

    private func byTitle(_ store: EKEventStore, _ calendar: EKCalendar) -> [String: EKEvent] {
        Dictionary(allEvents(store, calendar).map { ($0.title, $0) }) { first, _ in first }
    }
}
