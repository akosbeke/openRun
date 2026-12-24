import EventKit

struct StoredCalendar {
    let id: String
    let title: String
    let isWritable: Bool
}

// What the sync needs of the phone's calendars. Events are saved and removed at commit(); a new
// calendar is kept at once.
protocol CalendarStore: AnyObject {
    func authorization() -> EKAuthorizationStatus
    func requestAccess() async throws
    // Forgets what was read and what was not committed
    func reset()
    func calendars() -> [StoredCalendar]
    // The accounts a new calendar can go to, the preferred one first
    func accounts() -> [String]
    func makeCalendar(titled title: String, in account: String) throws -> String
    func removeCalendar(_ id: String) throws
    // A repeating event is there once per occurrence, and with its first one also when that is
    // outside the range
    func events(in calendar: String, _ range: DateInterval) throws -> [ExistingEvent]
    // An event wherever it is, a repeating one by its first occurrence; nil when there is none
    func event(_ itemId: String) throws -> (calendar: String, event: ExistingEvent)?
    // A new event when there is no itemId. The result reads it back, once committed
    func save(
        _ event: WantedEvent, at times: EventTimes, in timeZone: TimeZone, calendar: String, itemId: String?
    ) throws -> () -> ExistingEvent
    // Removes a repeating event with all its occurrences. Throws noSuchEvent when it is gone
    func removeEvent(_ itemId: String) throws
    func commit() throws
}

enum CalendarStoreError: Int, Error {
    case noSuchCalendar, noSuchEvent, noSuchAccount, noDates, missedEvents
}

final class EventKitStore: CalendarStore {
    private let store = EKEventStore()

    func authorization() -> EKAuthorizationStatus {
        EKEventStore.authorizationStatus(for: .event)
    }

    func requestAccess() async throws {
        _ = try await store.requestFullAccessToEvents()
    }

    func reset() {
        store.reset()
    }

    func calendars() -> [StoredCalendar] {
        store.calendars(for: .event).map {
            StoredCalendar(id: $0.calendarIdentifier, title: $0.title, isWritable: $0.allowsContentModifications)
        }
    }

    func accounts() -> [String] {
        accountsToTry(
            defaultAccount: store.defaultCalendarForNewEvents?.source?.sourceIdentifier,
            all: store.sources.map { ($0.sourceIdentifier, $0.sourceType, $0.title) })
    }

    func makeCalendar(titled title: String, in account: String) throws -> String {
        guard let source = store.source(withIdentifier: account) else { throw CalendarStoreError.noSuchAccount }
        let calendar = EKCalendar(for: .event, eventStore: store)
        calendar.title = title
        calendar.source = source
        try store.saveCalendar(calendar, commit: true)
        return calendar.calendarIdentifier
    }

    func removeCalendar(_ id: String) throws {
        try store.removeCalendar(calendar(id), commit: false)
    }

    func events(in calendar: String, _ range: DateInterval) throws -> [ExistingEvent] {
        guard let calendar = store.calendar(withIdentifier: calendar) else { return [] }
        let events = searchParts(range).flatMap {
            store.events(matching: store.predicateForEvents(withStart: $0.start, end: $0.end, calendars: [calendar]))
        }
        let series = Set(events.filter(\.hasRecurrenceRules).map(\.calendarItemIdentifier))
        let first = series.compactMap { store.calendarItem(withIdentifier: $0) as? EKEvent }
        return try (events + first).map(existingEvent)
    }

    func event(_ itemId: String) throws -> (calendar: String, event: ExistingEvent)? {
        guard let event = store.calendarItem(withIdentifier: itemId) as? EKEvent,
              let calendar = event.calendar else { return nil }
        return (calendar.calendarIdentifier, try existingEvent(event))
    }

    func save(
        _ wanted: WantedEvent, at times: EventTimes, in timeZone: TimeZone, calendar id: String, itemId: String?
    ) throws -> () -> ExistingEvent {
        let calendar = try calendar(id)
        let event = try itemId.map(storedEvent) ?? EKEvent(eventStore: store)
        if itemId == nil { event.calendar = calendar }
        let span = span(event)
        fill(event, with: wanted, at: times, in: timeZone, hasAvailability: hasAvailability(calendar))
        try allowingNoChange { try store.save(event, span: span, commit: false) }
        let asSaved = try existingEvent(event)
        return { event.refresh() ? (try? existingEvent(event)) ?? asSaved : asSaved }
    }

    func removeEvent(_ itemId: String) throws {
        let event = try storedEvent(itemId)
        try allowingNoChange { try store.remove(event, span: span(event), commit: false) }
    }

    func commit() throws {
        try store.commit()
    }

    private func calendar(_ id: String) throws -> EKCalendar {
        guard let calendar = store.calendar(withIdentifier: id) else { throw CalendarStoreError.noSuchCalendar }
        return calendar
    }

    // The first occurrence of a repeating one
    private func storedEvent(_ itemId: String) throws -> EKEvent {
        guard let event = store.calendarItem(withIdentifier: itemId) as? EKEvent else {
            throw CalendarStoreError.noSuchEvent
        }
        return event
    }

    private func span(_ event: EKEvent) -> EKSpan {
        event.hasRecurrenceRules ? .futureEvents : .thisEvent
    }
}

// iCloud, then the account of the default calendar, which can be one of the runner's work, then the
// phone itself
func accountsToTry(
    defaultAccount: String?, all: [(id: String, type: EKSourceType, title: String)]
) -> [String] {
    // EventKit has no type for iCloud: it is the CalDAV account of that name
    let iCloud = all.filter { $0.type == .mobileMe || ($0.type == .calDAV && $0.title == "iCloud") }
    let phone = all.filter { $0.type == .local }
    var ids: [String] = []
    for id in iCloud.map(\.id) + [defaultAccount].compactMap({ $0 }) + phone.map(\.id) where !ids.contains(id) {
        ids.append(id)
    }
    return ids
}

// EventKit searches at most four years at a time
func searchParts(_ range: DateInterval) -> [DateInterval] {
    let longest: TimeInterval = 4 * 365 * 24 * 60 * 60
    return stride(from: range.start, to: range.end, by: longest).map {
        DateInterval(start: $0, end: min($0.addingTimeInterval(longest), range.end))
    }
}

private func hasAvailability(_ calendar: EKCalendar?) -> Bool {
    calendar?.supportedEventAvailabilities.isSuperset(of: [.free, .busy]) ?? false
}

// An event another process has just deleted can have no dates
func existingEvent(_ event: EKEvent) throws -> ExistingEvent {
    guard let start = event.startDate, let end = event.endDate else { throw CalendarStoreError.noDates }
    return ExistingEvent(
        itemId: event.calendarItemIdentifier, url: event.url, title: event.title ?? "", notes: event.notes,
        times: EventTimes(start: start, end: end, allDay: event.isAllDay),
        isFree: hasAvailability(event.calendar) ? event.availability == .free : nil)
}

func availability(_ times: EventTimes) -> EKEventAvailability {
    times.allDay ? .free : .busy
}

// Leaves everything else as the runner set it, such as alarms
func fill(
    _ event: EKEvent, with wanted: WantedEvent, at times: EventTimes, in timeZone: TimeZone, hasAvailability: Bool
) {
    event.title = wanted.title
    event.notes = wanted.notes
    event.url = markerURL(wanted.id)
    event.recurrenceRules = nil
    event.isAllDay = times.allDay
    // An all-day event has no zone: it stays on its day
    event.timeZone = times.allDay ? nil : timeZone
    event.startDate = times.start
    event.endDate = times.end
    if hasAvailability { event.availability = availability(times) }
}

// Saving and removing return false without an error when there was nothing to do. Swift throws that
// as an error of its own.
func allowingNoChange(_ body: () throws -> Void) throws {
    do {
        try body()
    } catch where (error as NSError).domain == "Foundation._GenericObjCError" {
        return
    }
}
