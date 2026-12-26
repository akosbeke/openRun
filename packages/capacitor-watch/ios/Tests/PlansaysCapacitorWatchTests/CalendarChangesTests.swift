import XCTest
@testable import PlansaysCapacitorWatch

private let auckland = TimeZone(identifier: "Pacific/Auckland")!
private let day: TimeInterval = 86400

private func local(_ date: String, _ time: String = "18:00", minutes: Int = 60) -> WantedTime {
    .local(date: date, time: time, durationS: minutes * 60)
}

private func wanted(
    _ id: String, _ title: String = "Easy run", notes: String? = nil, _ when: WantedTime = local("2026-12-28")
) -> WantedEvent {
    WantedEvent(id: id, title: title, notes: notes, when: when)
}

// The calendar as it is after `events` were written to it
private struct Written {
    var existing: [ExistingEvent]
    let record: [String: WrittenEvent]

    init(_ events: [WantedEvent], in zone: TimeZone = budapest) throws {
        existing = try events.map { event in
            let times = try eventTimes(event.when, in: zone)
            return ExistingEvent(
                itemId: "item-\(event.id)", url: markerURL(event.id), title: event.title, notes: event.notes,
                times: times, isFree: times.allDay)
        }
        record = Dictionary(uniqueKeysWithValues: zip(events, existing).map { event, item in
            (event.id, WrittenEvent(
                itemId: item.itemId, title: item.title, times: item.times, timeZone: zone.identifier))
        })
    }

    func changes(to wanted: [WantedEvent], in zone: TimeZone = budapest) throws -> CalendarChanges {
        try calendarChanges(wanted: wanted, existing: existing, record: record, timeZone: zone)
    }
}

private func assertChanges(
    _ changes: CalendarChanges, add: [String] = [], update: [String: String] = [:], remove: [String] = [],
    file: StaticString = #filePath, line: UInt = #line
) {
    XCTAssertEqual(changes.add.map(\.id), add, "add", file: file, line: line)
    XCTAssertEqual(changes.update.count, update.count, "update", file: file, line: line)
    for (itemId, event) in changes.update {
        XCTAssertEqual(update[itemId], event.id, "update of \(itemId)", file: file, line: line)
    }
    XCTAssertEqual(changes.remove, remove, "remove", file: file, line: line)
}

final class CalendarChangesTests: XCTestCase {
    private let a = wanted("p/a", "Easy run", notes: "8 km", local("2026-12-28"))
    private let b = wanted("p/b", "Strength", .day(date: "2026-12-29"))

    // MARK: Differences

    func testChangesNothingWhenTheCalendarIsUpToDate() throws {
        assertChanges(try Written([a, b]).changes(to: [a, b]))
    }

    func testAddsANewEntry() throws {
        assertChanges(try Written([a]).changes(to: [a, b]), add: ["p/b"])
    }

    func testRemovesADroppedEntry() throws {
        assertChanges(try Written([a, b]).changes(to: [b]), remove: ["item-p/a"])
    }

    func testUpdatesAnEntryThatChanged() throws {
        let changed = [
            wanted("p/a", "Easy run", notes: "8 km", local("2026-12-30")),
            wanted("p/a", "Long run", notes: "8 km", local("2026-12-28")),
            wanted("p/a", "Easy run", notes: "9 km", local("2026-12-28")),
            wanted("p/a", "Easy run", notes: nil, local("2026-12-28")),
            wanted("p/a", "Easy run", notes: "8 km", local("2026-12-28", "07:00")),
            wanted("p/a", "Easy run", notes: "8 km", local("2026-12-28", minutes: 45)),
            wanted("p/a", "Easy run", notes: "8 km", .day(date: "2026-12-28")),
        ]
        for event in changed {
            let changes = try Written([a, b]).changes(to: [event, b])
            assertChanges(changes, update: ["item-p/a": "p/a"])
            XCTAssertEqual(changes.update.first?.event, event)
        }
    }

    func testPutsBackWhatTheRunnerEdited() throws {
        var calendar = try Written([a])
        let event = calendar.existing[0]
        let later = EventTimes(
            start: event.times.start.addingTimeInterval(3600), end: event.times.end.addingTimeInterval(3600),
            allDay: false)
        for edited in [
            event.with(title: "Run with Anna"), event.with(notes: "Bring water"), event.with(times: later),
            event.with(isFree: true),
        ] {
            calendar.existing = [edited]
            assertChanges(try calendar.changes(to: [a]), update: ["item-p/a": "p/a"])
        }
    }

    func testAddsAnEntryTheRunnerDeletedAgain() throws {
        var calendar = try Written([a, b])
        calendar.existing.removeFirst()
        assertChanges(try calendar.changes(to: [a, b]), add: ["p/a"])
    }

    func testReadsEmptyNotesAsNone() throws {
        var calendar = try Written([b])
        calendar.existing[0] = calendar.existing[0].with(notes: "")
        assertChanges(try calendar.changes(to: [b]))
    }

    func testIgnoresAvailabilityWhenTheCalendarHasNone() throws {
        var calendar = try Written([a, b])
        calendar.existing = calendar.existing.map { $0.with(isFree: .some(nil)) }
        assertChanges(try calendar.changes(to: [a, b]))
    }

    // MARK: Whose event it is

    func testLeavesAnEventOfTheRunnerAlone() throws {
        var calendar = try Written([a])
        let own = ExistingEvent(
            itemId: "own", url: URL(string: "https://example.com/calendar/p%2Fa"), title: "Dentist", notes: nil,
            times: calendar.existing[0].times, isFree: false)
        let sameTitle = own.with(
            itemId: "own-2", url: .some(nil), title: "Easy run",
            times: try eventTimes(local("2027-01-04"), in: budapest))
        calendar.existing += [own, sameTitle]
        assertChanges(try calendar.changes(to: [a]))
        assertChanges(try calendar.changes(to: []), remove: ["item-p/a"])
    }

    func testLeavesALookalikeAloneWhenTheEntryHasItsOwnEvent() throws {
        var calendar = try Written([a])
        calendar.existing.insert(calendar.existing[0].with(itemId: "own", url: .some(nil)), at: 0)
        assertChanges(try calendar.changes(to: [a]))
        assertChanges(try calendar.changes(to: []), remove: ["item-p/a"])
    }

    func testMatchesAMarkerWithoutARecord() throws {
        let calendar = try Written([a, b])
        let changes = try calendarChanges(
            wanted: [a], existing: calendar.existing, record: [:], timeZone: budapest)
        assertChanges(changes, remove: ["item-p/b"])
    }

    func testMatchesByItemIdWhenTheMarkerIsGone() throws {
        var calendar = try Written([a, b])
        calendar.existing = calendar.existing.map { $0.with(url: .some(nil)) }
        assertChanges(try calendar.changes(to: [a, b]))
        let moved = wanted("p/a", "Easy run", notes: "8 km", local("2026-12-30"))
        assertChanges(try calendar.changes(to: [moved]), update: ["item-p/a": "p/a"], remove: ["item-p/b"])
    }

    func testMatchesByTitleAndTimesWhenMarkerAndItemIdAreGone() throws {
        var calendar = try Written([a, b])
        calendar.existing = calendar.existing.map { $0.with(itemId: "new-\($0.title)", url: .some(nil)) }
        assertChanges(try calendar.changes(to: [a, b]))
        let moved = wanted("p/a", "Easy run", notes: "8 km", local("2026-12-30"))
        assertChanges(try calendar.changes(to: [moved]), update: ["new-Easy run": "p/a"], remove: ["new-Strength"])
    }

    func testMatchesEqualEventsOnceEach() throws {
        let twins = [wanted("p/1"), wanted("p/2")]
        var calendar = try Written(twins)
        let event = calendar.existing[0].with(url: .some(nil))
        calendar.existing = ["x", "y", "z"].map { event.with(itemId: $0) }
        assertChanges(try calendar.changes(to: twins))
        XCTAssertEqual(try calendar.changes(to: []).remove.count, 2)
        calendar.existing.removeLast(2)
        XCTAssertEqual(try calendar.changes(to: twins).add.count, 1)
    }

    func testKeepsOneOfTwoEventsForOneEntry() throws {
        var calendar = try Written([a])
        let copy = calendar.existing[0].with(itemId: "copy")
        calendar.existing.insert(copy, at: 0)
        assertChanges(try calendar.changes(to: [a]), remove: ["copy"])
        // Neither is in the record
        calendar.existing = [copy.with(itemId: "y"), copy.with(itemId: "x")]
        assertChanges(try calendar.changes(to: [a]), remove: ["y"])
        calendar.existing.reverse()
        assertChanges(try calendar.changes(to: [a]), remove: ["y"])
    }

    func testTrustsTheMarkerOverTheRecordedItemId() throws {
        var calendar = try Written([a, b])
        calendar.existing = [calendar.existing[0].with(url: markerURL("p/b"))]
        assertChanges(try calendar.changes(to: [a, b]), add: ["p/a"], update: ["item-p/a": "p/b"])
    }

    // A repeating event comes back once per occurrence, all with one item id
    func testRepairsAnEventTheRunnerMadeRepeat() throws {
        var calendar = try Written([a])
        let event = calendar.existing[0]
        calendar.existing.append(event.moved(by: 7 * day))
        assertChanges(try calendar.changes(to: [a]), update: ["item-p/a": "p/a"])
        assertChanges(try calendar.changes(to: []), remove: ["item-p/a"])
    }

    func testReturnsTheItemOfEveryMatchedEntry() throws {
        let c = wanted("p/c", "Race", local("2027-01-10"))
        var calendar = try Written([a, b, c])
        calendar.existing[0] = calendar.existing[0].with(itemId: "new-a")
        calendar.existing[1] = calendar.existing[1].with(itemId: "new-b", url: .some(nil))
        let moved = wanted("p/a", "Easy run", notes: "8 km", local("2026-12-30"))
        let changes = try calendar.changes(to: [moved, b, wanted("p/d")])
        assertChanges(changes, add: ["p/d"], update: ["new-a": "p/a"], remove: ["item-p/c"])
        XCTAssertEqual(changes.matched, ["p/a": "new-a", "p/b": "new-b"])
    }

    // An all-day event has no zone: it stays on its day when the phone travels
    func testMatchesAnAllDayEventByTitleAndDayAfterATrip() throws {
        let days = ["2026-12-28", "2026-12-29", "2026-12-30"].map { wanted("p/\($0)", "Strength", .day(date: $0)) }
        for zone in [newYork, auckland] {
            var calendar = try Written(days, in: budapest)
            calendar.existing = try Written(days, in: zone).existing.reversed().map {
                $0.with(itemId: "new-\($0.itemId)", url: .some(nil))
            }
            let changes = try calendar.changes(to: days, in: zone)
            assertChanges(changes)
            XCTAssertEqual(
                changes.matched, Dictionary(uniqueKeysWithValues: days.map { ($0.id, "new-item-\($0.id)") }),
                zone.identifier)
        }
    }

    func testMatchesATimedEventByTitleAndTimesAfterATrip() throws {
        for zone in [newYork, auckland] {
            var calendar = try Written([a], in: budapest)
            calendar.existing[0] = calendar.existing[0].with(itemId: "new", url: .some(nil))
            assertChanges(try calendar.changes(to: [a], in: zone), update: ["new": "p/a"])
        }
    }

    func testMatchesARepeatingEventByItsFirstOccurrence() throws {
        var calendar = try Written([a])
        let first = calendar.existing[0].with(itemId: "new", url: .some(nil))
        calendar.existing = [first.moved(by: 7 * day), first]
        assertChanges(try calendar.changes(to: [a]), update: ["new": "p/a"])
        // A series of the runner's that only passes our event's time
        calendar.existing = [first, first.moved(by: -7 * day)]
        assertChanges(try calendar.changes(to: [a]), add: ["p/a"])
    }

    // Clearing the recurrence of the runner's own series would destroy it
    func testPrefersASingleEventToASeriesThatStartsInItsSlot() throws {
        var calendar = try Written([a])
        let event = calendar.existing[0].with(url: .some(nil))
        for (ours, theirs) in [("x", "y"), ("y", "x")] {
            let single = event.with(itemId: ours)
            let series = [0, 7, 14].map { event.with(itemId: theirs, times: event.times.moved(by: $0 * day)) }
            for existing in [[single] + series, series + [single]] {
                calendar.existing = existing
                let changes = try calendar.changes(to: [a])
                assertChanges(changes)
                XCTAssertEqual(changes.matched, ["p/a": ours])
                assertChanges(try calendar.changes(to: []), remove: [ours])
            }
        }
    }

    func testAnEventListedTwiceIsNotRepeating() throws {
        var calendar = try Written([a, b])
        calendar.existing += calendar.existing
        assertChanges(try calendar.changes(to: [a, b]))
        assertChanges(try calendar.changes(to: []), remove: ["item-p/a", "item-p/b"])
    }

    func testKeepsTheEventClosestToTheRecordOfSeveral() throws {
        var calendar = try Written([a])
        let moved = wanted("p/a", "Easy run", notes: "8 km", local("2026-12-30"))
        let asRecorded = calendar.existing[0].with(itemId: "z")
        let asWanted = asRecorded.with(itemId: "y", times: try eventTimes(moved.when, in: budapest))
        let other = asRecorded.with(itemId: "x", title: "Run with Anna")

        calendar.existing = [other, asWanted, asRecorded]
        assertChanges(try calendar.changes(to: [moved]), update: ["z": "p/a"], remove: ["x", "y"])
        calendar.existing = [other, asWanted]
        assertChanges(try calendar.changes(to: [moved]), remove: ["x"])
        calendar.existing = [asRecorded.with(itemId: "w", title: "Race"), other]
        assertChanges(try calendar.changes(to: [moved]), update: ["w": "p/a"], remove: ["x"])
    }

    // It carries our marker. Left alone, a copy from a sync conflict would show the session twice.
    func testKeepsOurEventAndRemovesACopyTheRunnerMadeOfIt() throws {
        var calendar = try Written([a])
        let ours = calendar.existing[0]
        let copy = ours.with(itemId: "copy", times: ours.times.moved(by: day))
        for existing in [[ours, copy], [copy, ours]] {
            calendar.existing = existing
            let changes = try calendar.changes(to: [a])
            assertChanges(changes, remove: ["copy"])
            XCTAssertEqual(changes.matched, ["p/a": "item-p/a"])
        }
    }

    func testPutsBackAnEventMovedToAnotherDayWithOnlyItsItemIdLeft() throws {
        var calendar = try Written([a])
        let event = calendar.existing[0]
        calendar.existing[0] = event.with(url: .some(nil), title: "Run", times: event.times.moved(by: day))
        assertChanges(try calendar.changes(to: [a]), update: ["item-p/a": "p/a"])
    }

    // Its days can't be read, and the phone's zone could make it another day's event
    func testDoesNotMatchByTimesWhenTheRecordedZoneIsUnknown() throws {
        let written = try Written([b])
        let item = written.existing[0]
        let record = [b.id: WrittenEvent(itemId: item.itemId, title: item.title, times: item.times, timeZone: "Mars/Base")]
        let changes = { (event: ExistingEvent) in
            try calendarChanges(wanted: [self.b], existing: [event], record: record, timeZone: budapest)
        }
        assertChanges(try changes(item.with(itemId: "new", url: .some(nil))), add: ["p/b"])
        assertChanges(try changes(item.with(url: .some(nil))))
        assertChanges(try changes(item.with(itemId: "new")))
    }

    // MARK: Times

    func testChangesNothingForAnEventAcrossMidnight() throws {
        let late = wanted("p/late", "Night run", local("2026-12-31", "23:30"))
        XCTAssertEqual(try eventTimes(late.when, in: budapest).end, instant("2026-12-31T23:30:00Z"))
        assertChanges(try Written([late]).changes(to: [late]))
    }

    func testATimeThatExistsTwiceIsTheFirstOne() throws {
        let night = wanted("p/night", "Night run", local("2027-10-31", "02:30"))
        XCTAssertEqual(try eventTimes(night.when, in: budapest).start, instant("2027-10-31T00:30:00Z"))
        assertChanges(try Written([night]).changes(to: [night]))
    }

    func testAnAllDayEventCanEndOnItsDayOrAtTheMidnightAfterIt() throws {
        // A plain day, then the days daylight saving starts and ends; in Santiago it starts at midnight
        let days: [(String, TimeZone)] = [
            ("2026-12-29", budapest), ("2027-03-28", budapest), ("2027-10-31", budapest),
            ("2027-03-14", newYork), ("2027-11-07", newYork),
            ("2026-09-05", TimeZone(identifier: "America/Santiago")!),
            ("2026-09-06", TimeZone(identifier: "America/Santiago")!),
        ]
        for (date, zone) in days {
            var gregorian = Calendar(identifier: .gregorian)
            gregorian.timeZone = zone
            let event = wanted("p/b", "Strength", .day(date: date))
            var calendar = try Written([event], in: zone)
            let start = calendar.existing[0].times.start
            let midnight = gregorian.startOfDay(for: start.addingTimeInterval(30 * 3600))
            for end in [start, midnight.addingTimeInterval(-1), midnight] {
                calendar.existing[0] = calendar.existing[0].with(
                    times: EventTimes(start: start, end: end, allDay: true))
                assertChanges(try calendar.changes(to: [event], in: zone))
            }
            let nextDay = EventTimes(start: start, end: midnight.addingTimeInterval(3600), allDay: true)
            calendar.existing[0] = calendar.existing[0].with(times: nextDay)
            assertChanges(try calendar.changes(to: [event], in: zone), update: ["item-p/b": "p/b"])
        }
    }

    func testComparesAllDayEventsByDay() throws {
        var calendar = try Written([b])
        let start = instant("2026-12-28T23:00:00Z") // midnight in Budapest
        let times = { (seconds: Double) in
            EventTimes(start: start, end: start.addingTimeInterval(seconds), allDay: true)
        }
        calendar.existing[0] = calendar.existing[0].with(times: times(86399))
        assertChanges(try calendar.changes(to: [b]))
        // Also when only the title and times are left to match by
        calendar.existing[0] = calendar.existing[0].with(itemId: "new", url: .some(nil))
        assertChanges(try calendar.changes(to: [b]))
        calendar.existing[0] = calendar.existing[0].with(url: markerURL("p/b"), times: times(2 * 86400 - 1))
        assertChanges(try calendar.changes(to: [b]), update: ["new": "p/b"])
    }

    func testAnAllDayEventStaysOnItsDay() throws {
        for zone in [budapest, newYork] {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = zone
            let times = try eventTimes(.day(date: "2026-12-29"), in: zone)
            XCTAssertTrue(times.allDay)
            for date in [times.start, times.end] {
                let day = calendar.dateComponents([.year, .month, .day], from: date)
                XCTAssertEqual(day, DateComponents(year: 2026, month: 12, day: 29))
            }
        }
    }

    func testAPlannedTimeIsTheSameOnTheClockInEveryZone() throws {
        // Two winter days, then the days daylight saving starts and ends
        let expected: [(TimeZone, String, String)] = [
            (budapest, "2026-12-28", "2026-12-28T17:00:00Z"),
            (newYork, "2026-12-28", "2026-12-28T23:00:00Z"),
            (budapest, "2027-03-28", "2027-03-28T16:00:00Z"),
            (budapest, "2027-10-31", "2027-10-31T17:00:00Z"),
            (newYork, "2027-03-14", "2027-03-14T22:00:00Z"),
            (newYork, "2027-11-07", "2027-11-07T23:00:00Z"),
        ]
        for (zone, date, start) in expected {
            let times = try eventTimes(local(date), in: zone)
            let from = instant(start)
            XCTAssertEqual(times, EventTimes(start: from, end: from.addingTimeInterval(3600), allDay: false), date)
        }
    }

    func testATimeTheClockSkipsMovesPastTheGap() throws {
        let times = try eventTimes(local("2027-03-28", "02:30"), in: budapest)
        let start = instant("2027-03-28T01:30:00Z") // 03:30
        XCTAssertEqual(times, EventTimes(start: start, end: start.addingTimeInterval(3600), allDay: false))
    }

    func testAnotherZoneMovesPlannedTimesButNotRecordedOnes() throws {
        let run = wanted(
            "p/run", "Easy run", .exact(start: instant("2026-12-20T07:00:00Z"), end: instant("2026-12-20T08:00:00Z")))
        assertChanges(try Written([a, run]).changes(to: [a, run], in: newYork), update: ["item-p/a": "p/a"])
    }

    // MARK: Marker

    func testAnEntryIdSurvivesTheMarker() {
        for id in ["plan-1/2026-12-28-easy", "a/b\nc", "100%/%2F", "🏃‍♀️/é", "a?b#c d+e&f", "../x"] {
            let url = markerURL(id)
            XCTAssertTrue(url.absoluteString.hasPrefix("run.plansays.app://calendar/"), id)
            XCTAssertEqual(entryId(url), id)
            XCTAssertEqual(entryId(URL(string: url.absoluteString)), id)
        }
    }

    func testReadsTheEntryOfAnOldMarker() throws {
        let old = try XCTUnwrap(URL(string: "openrun://calendar/plan-1%2F2026-12-28-easy"))
        XCTAssertEqual(entryId(old), "plan-1/2026-12-28-easy")
        XCTAssertTrue(hasOldMarker(old))
        XCTAssertFalse(hasOldMarker(markerURL("plan-1/2026-12-28-easy")))
        XCTAssertFalse(hasOldMarker(nil))
        XCTAssertNil(entryId(URL(string: "openrun://calendar/")))
    }

    func testReadsNoEntryFromAnotherURL() {
        XCTAssertNil(entryId(nil))
        for other in ["https://example.com/calendar/a", "run.plansays.app://coach/a", "run.plansays.app://calendar/", "run.plansays.app://calendar"] {
            XCTAssertNil(entryId(URL(string: other)), other)
        }
    }

    // MARK: Input

    func testDecodesEveryKindOfTime() throws {
        let json = """
        [
          {"id": "p/a", "title": "Strength", "when": {"kind": "day", "date": "2026-12-29"}},
          {"id": "p/b", "title": "Easy run", "notes": "8 km",
           "when": {"kind": "local", "date": "2026-12-28", "time": "18:00", "durationS": 3000}},
          {"id": "p/c", "title": "Long run",
           "when": {"kind": "exact", "start": "2026-12-20T07:00:00Z", "end": "2026-12-20T10:00:00.750+02:00"}}
        ]
        """
        XCTAssertEqual(try decodeWantedEvents(Data(json.utf8)), [
            wanted("p/a", "Strength", .day(date: "2026-12-29")),
            wanted("p/b", "Easy run", notes: "8 km", local("2026-12-28", minutes: 50)),
            // Whole seconds, as calendars keep them
            wanted("p/c", "Long run", .exact(start: instant("2026-12-20T07:00:00Z"), end: instant("2026-12-20T08:00:00Z"))),
        ])
    }

    func testRejectsBadInput() {
        let event = { (id: String, title: String, when: String) in
            #"{"id": "\#(id)", "title": "\#(title)", "when": \#(when)}"#
        }
        let day = #"{"kind": "day", "date": "2026-12-29"}"#
        let localTime = { (time: String, duration: String) in
            #"{"kind": "local", "date": "2026-12-28", "time": "\#(time)", "durationS": \#(duration)}"#
        }
        let exact = { (start: String, end: String) in #"{"kind": "exact", "start": "\#(start)", "end": "\#(end)"}"# }
        let bad = [
            "no JSON",
            "[{}]",
            "[\(event("p/a", "", day))]",
            "[\(event("p/a", "  ", day))]",
            "[\(event("", "Run", day))]",
            "[\(event("p/a", "Run", day)), \(event("p/a", "Race", day))]",
            "[\(event("p/a", "Run", #"{"kind": "week"}"#))]",
            "[\(event("p/a", "Run", #"{"kind": "day", "date": "2026-02-30"}"#))]",
            "[\(event("p/a", "Run", #"{"kind": "day", "date": "29.12.2026"}"#))]",
            "[\(event("p/a", "Run", localTime("24:00", "60")))]",
            "[\(event("p/a", "Run", localTime("18:60", "60")))]",
            "[\(event("p/a", "Run", localTime("6pm", "60")))]",
            "[\(event("p/a", "Run", localTime("18:00", "0")))]",
            "[\(event("p/a", "Run", localTime("18:00", "-60")))]",
            "[\(event("p/a", "Run", localTime("18:00", "1.5")))]",
            "[\(event("p/a", "Run", localTime("18:00", "172801")))]",
            "[\(event("p/a", "Run", localTime("18:00", "1e18")))]",
            "[\(event("p/a", "Run", exact("2026-12-20T07:00:00Z", "2026-12-22T07:00:01Z")))]",
            "[\(event("p/a", "Run", exact("2026-12-20", "2026-12-20T08:00:00Z")))]",
            "[\(event("p/a", "Run", exact("2026-02-30T07:00:00Z", "2026-12-20T08:00:00Z")))]",
            "[\(event("p/a", "Run", exact("2026-12-20T08:00:00Z", "2026-12-20T07:00:00Z")))]",
            "[\(event("p/a", "Run", exact("2026-12-20T07:00:00+99:99", "2026-12-28T08:00:00Z")))]",
            "[\(event("p/a", "Run", exact("2026-12-20T07:00:00+24:00", "2026-12-28T08:00:00Z")))]",
            "[\(event("p/a", "Run", exact("2026-12-20T07:00:99Z", "2026-12-28T08:00:00Z")))]",
        ]
        for json in bad {
            XCTAssertThrowsError(try decodeWantedEvents(Data(json.utf8)), json) { error in
                guard case CalendarChangesError.invalid = error else { return XCTFail("got \(error)") }
            }
        }
    }

    func testTakesEntriesOfUpToTwoDays() throws {
        for when in [
            WantedTime.local(date: "2026-12-20", time: "07:00", durationS: 172_800),
            .exact(start: instant("2026-12-20T07:00:00Z"), end: instant("2026-12-22T07:00:00Z")),
        ] {
            let times = try eventTimes(when, in: budapest)
            XCTAssertEqual(times.end.timeIntervalSince(times.start), 2 * day)
        }
    }

    func testNamesTheRuleAndThePlaceOfAnInvalidEventButNoValue() {
        let good = #"{"id": "p/a", "title": "Run", "when": {"kind": "day", "date": "2026-12-29"}}"#
        for (bad, rule) in [
            (good, "two events have one id"),
            (#"{"id": "p/b", "title": " ", "when": {"kind": "day", "date": "2026-12-29"}}"#, "no title"),
            (#"{"id": "p/b", "title": "Run", "when": {"kind": "week"}}"#, "unknown kind of time"),
            (#"{"id": "p/b", "title": "Run", "when": {"kind": "local", "date": "2026-12-29", "time": "18:00", "durationS": 1.5}}"#,
             "can't be read"),
            (#"{"id": "p/b", "title": "Run", "when": {"kind": "day", "date": 5}}"#, "when.date can't be read"),
            (#"{"id": "p/b", "title": "Run"}"#, "when is missing"),
        ] {
            XCTAssertThrowsError(try decodeWantedEvents(Data("[\(good), \(bad)]".utf8))) {
                XCTAssertEqual($0 as? CalendarChangesError, .invalid(rule, index: 1))
            }
        }
    }
}
