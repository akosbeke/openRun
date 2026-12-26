import Foundation

// What the app's calendar should hold and how it differs from what it holds. The entries come from
// packages/training/src/calendar.ts; EventKit is not used here.

// Mirrors `when` of CalendarEntry in packages/training/src/calendar.ts
enum WantedTime: Equatable {
    case day(date: String)
    case local(date: String, time: String, durationS: Int)
    case exact(start: Date, end: Date)
}

extension WantedTime: Decodable {
    private enum CodingKeys: String, CodingKey { case kind, date, time, durationS, start, end }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .kind) {
        case "day":
            self = .day(date: try c.decode(String.self, forKey: .date))
        case "local":
            self = .local(
                date: try c.decode(String.self, forKey: .date), time: try c.decode(String.self, forKey: .time),
                durationS: try c.decode(Int.self, forKey: .durationS))
        case "exact":
            self = .exact(
                start: try parseInstant(try c.decode(String.self, forKey: .start)),
                end: try parseInstant(try c.decode(String.self, forKey: .end)))
        default:
            throw CalendarChangesError.invalid("unknown kind of time")
        }
    }
}

struct WantedEvent: Decodable, Equatable {
    let id: String
    let title: String
    let notes: String?
    let when: WantedTime
}

struct EventTimes: Codable, Equatable {
    let start: Date
    let end: Date
    let allDay: Bool
}

struct ExistingEvent {
    let itemId: String
    let url: URL?
    let title: String
    let notes: String?
    let times: EventTimes
    let isFree: Bool? // nil: the calendar has no availability
}

// What was last written for an entry. An account can keep an event in its own way, with other notes or
// rounded times. An event that differs from the entry but is one of `accepted` is left, while `wanted`
// is still what is wanted; else every sync would write it again. Accepted are the event as read back
// after the save, and one that differed at the next sync by no more than an account changes
// (isRewrite). Any other difference is an edit of the runner's, and the entry is written again.
struct WrittenEvent: Codable {
    var itemId: String? // nil: never seen, only taken to be in the calendar
    let title: String
    let times: EventTimes
    let timeZone: String // the identifier of the zone it was written in
    // Hashes
    var wanted: String?
    var accepted: [String] = []
}

struct CalendarChanges {
    let add: [WantedEvent]
    let update: [(itemId: String, event: WantedEvent)]
    let remove: [String]
    let matched: [String: String] // entry id to its current item id, updated or not
}

// The rule that is broken and the place of the event in the list, never a value: it goes to the log
enum CalendarChangesError: Error, Equatable {
    case invalid(String, index: Int? = nil)
}

// One that can't be read keeps its place in the list
private struct ReadEvent: Decodable {
    let event: Result<WantedEvent, Error>

    init(from decoder: Decoder) {
        event = Result { try WantedEvent(from: decoder) }
    }
}

// Some errors of the decoder hold the value
private func brokenRule(_ error: Error) -> String {
    let name = { (path: [CodingKey]) in path.filter { $0.intValue == nil }.map(\.stringValue).joined(separator: ".") }
    switch error as? DecodingError {
    case .keyNotFound(let key, let context): return "\(name(context.codingPath + [key])) is missing"
    case .typeMismatch(_, let context), .valueNotFound(_, let context), .dataCorrupted(let context):
        return "\(name(context.codingPath)) can't be read"
    default: return "can't be read"
    }
}

func decodeWantedEvents(_ data: Data) throws -> [WantedEvent] {
    guard let read = try? JSONDecoder().decode([ReadEvent].self, from: data) else {
        throw CalendarChangesError.invalid("not a list")
    }
    var ids = Set<String>()
    return try read.enumerated().map { index, read in
        do {
            let event = try read.event.get()
            guard !event.id.isEmpty else { throw CalendarChangesError.invalid("no id") }
            guard ids.insert(event.id).inserted else { throw CalendarChangesError.invalid("two events have one id") }
            guard !event.title.allSatisfy(\.isWhitespace) else { throw CalendarChangesError.invalid("no title") }
            _ = try eventTimes(event.when, in: .gmt)
            return event
        } catch CalendarChangesError.invalid(let rule, _) {
            throw CalendarChangesError.invalid(rule, index: index)
        } catch {
            throw CalendarChangesError.invalid(brokenRule(error), index: index)
        }
    }
}

// Whole seconds, as calendars keep them: a fraction would look like a change every time
private func parseInstant(_ text: String) throws -> Date {
    let zone = #/Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9]/#
    let instant = #/([0-9-]{10})T([0-9:]{5})(:[0-5][0-9])?(?:\.[0-9]+)?(.+)/#
    guard let match = text.wholeMatch(of: instant), match.4.wholeMatch(of: zone) != nil,
          let date = ISO8601DateFormatter().date(from: "\(match.1)T\(match.2)\(match.3 ?? ":00")\(match.4)") else {
        throw CalendarChangesError.invalid("not an instant")
    }
    // The formatter also accepts 30 February
    _ = try clockDate(String(match.1), time: String(match.2), in: .gmt)
    return date
}

// Longer than any session. A manipulated file can hold any number
private let longestS: TimeInterval = 48 * 60 * 60

private func checkLength(_ durationS: TimeInterval) throws {
    guard durationS <= longestS else { throw CalendarChangesError.invalid("longer than 48 hours") }
}

// A planned time is on the clock of `timeZone`. An all-day event starts and ends on its day.
func eventTimes(_ when: WantedTime, in timeZone: TimeZone) throws -> EventTimes {
    switch when {
    case .day(let date):
        let day = try clockDate(date, in: timeZone)
        return EventTimes(start: day, end: day, allDay: true)
    case .local(let date, let time, let durationS):
        guard durationS > 0 else {
            throw CalendarChangesError.invalid("the duration is not positive")
        }
        try checkLength(Double(durationS))
        let start = try clockDate(date, time: time, in: timeZone)
        return EventTimes(start: start, end: start.addingTimeInterval(Double(durationS)), allDay: false)
    case .exact(let start, let end):
        guard end >= start else { throw CalendarChangesError.invalid("an event ends before its start") }
        try checkLength(end.timeIntervalSince(start))
        return EventTimes(start: start, end: end, allDay: false)
    }
}

private func gregorian(in timeZone: TimeZone) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    return calendar
}

// A time the clock skips when daylight saving starts moves past the gap
private func clockDate(_ date: String, time: String = "00:00", in timeZone: TimeZone) throws -> Date {
    guard let day = date.wholeMatch(of: #/(\d{4})-(\d{2})-(\d{2})/#),
          let clock = time.wholeMatch(of: #/(\d{2}):(\d{2})/#),
          let year = Int(day.1), let month = Int(day.2), let dayOfMonth = Int(day.3),
          let hour = Int(clock.1), let minute = Int(clock.2) else {
        throw CalendarChangesError.invalid("not YYYY-MM-DD HH:MM")
    }
    let parts = DateComponents(year: year, month: month, day: dayOfMonth, hour: hour, minute: minute)
    // Checked in GMT, which skips no time
    guard parts.isValidDate(in: gregorian(in: .gmt)), let result = gregorian(in: timeZone).date(from: parts) else {
        throw CalendarChangesError.invalid("not a date and time")
    }
    return result
}

// The first and last day of an all-day event. It can end late on its last day or at the midnight after it.
private func days(_ times: EventTimes, in timeZone: TimeZone) -> [DateComponents] {
    let calendar = gregorian(in: timeZone)
    let endsAtMidnight = times.end > times.start && calendar.startOfDay(for: times.end) == times.end
    let last = endsAtMidnight ? times.end.addingTimeInterval(-1) : times.end
    return [times.start, last].map { calendar.dateComponents([.year, .month, .day], from: $0) }
}

func sameTimes(
    _ a: EventTimes, in zoneOfA: TimeZone, _ b: EventTimes, in zoneOfB: TimeZone
) -> Bool {
    guard a.allDay && b.allDay else { return a == b }
    return days(a, in: zoneOfA) == days(b, in: zoneOfB)
}

// An all-day event stays on its day when the phone travels, so the record is read in the zone it was
// written in. In a zone iOS doesn't know its days can't be read, and nothing equals it.
private func isAsWritten(_ event: ExistingEvent, _ written: WrittenEvent, in timeZone: TimeZone) -> Bool {
    guard let writtenIn = TimeZone(identifier: written.timeZone) else { return false }
    return event.title == written.title && sameTimes(event.times, in: timeZone, written.times, in: writtenIn)
}

private let markerPrefix = "run.plansays.app://calendar/"
// Up to version 1.0.1, when the app was called openRun. An event keeps it until it is written again
private let oldMarkerPrefix = "openrun://calendar/"

func markerURL(_ id: String) -> URL {
    let plain = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
    return URL(string: markerPrefix + id.addingPercentEncoding(withAllowedCharacters: plain)!)!
}

func entryId(_ url: URL?) -> String? {
    guard let text = url?.absoluteString,
          let prefix = [markerPrefix, oldMarkerPrefix].first(where: text.hasPrefix),
          let id = text.dropFirst(prefix.count).removingPercentEncoding, !id.isEmpty else { return nil }
    return id
}

func hasOldMarker(_ url: URL?) -> Bool {
    url?.absoluteString.hasPrefix(oldMarkerPrefix) ?? false
}

// The app's own events by entry id; one entry can have several. Accounts can drop the URL, and a full
// sync gives new item ids, so an event is known by its marker, else its item id, else by being equal
// to what was last written. Every other event is the runner's. A series can be one of theirs that
// starts when ours does, so an equal event that doesn't repeat goes first.
private func ownEvents(
    _ events: [ExistingEvent], repeating: Set<String>, record: [String: WrittenEvent], timeZone: TimeZone
) -> [String: [ExistingEvent]] {
    let entryByItem = Dictionary(
        record.compactMap { id, written in written.itemId.map { ($0, id) } }, uniquingKeysWith: min)
    var own: [String: [ExistingEvent]] = [:]
    var unknown: [ExistingEvent] = []
    for event in events {
        if let id = entryId(event.url) ?? entryByItem[event.itemId] {
            own[id, default: []].append(event)
        } else {
            unknown.append(event)
        }
    }
    for (id, written) in record.sorted(by: { $0.key < $1.key }) where own[id] == nil && written.itemId != nil {
        let equal = unknown.indices.filter { isAsWritten(unknown[$0], written, in: timeZone) }
        if let match = equal.first(where: { !repeating.contains(unknown[$0].itemId) }) ?? equal.first {
            own[id] = [unknown.remove(at: match)]
        }
    }
    return own
}

// occurrences: all there are with one item id
func isRepeating(_ occurrences: [ExistingEvent]) -> Bool {
    Set(occurrences.map(\.times.start)).count > 1
}

func calendarChanges(
    wanted: [WantedEvent], existing: [ExistingEvent], record: [String: WrittenEvent], timeZone: TimeZone
) throws -> CalendarChanges {
    // An event the runner made repeat is there once per occurrence, all with one item id. The first is
    // the event itself; a later one of the runner's own series can look like ours.
    let occurrences = Dictionary(grouping: existing, by: \.itemId)
    let events = occurrences.values
        .compactMap { $0.min { $0.times.start < $1.times.start } }
        .sorted { $0.itemId < $1.itemId }
    let repeating = Set(occurrences.filter { isRepeating($0.value) }.keys)
    let own = ownEvents(events, repeating: repeating, record: record, timeZone: timeZone)

    var add: [WantedEvent] = []
    var update: [(itemId: String, event: WantedEvent)] = []
    var matched: [String: String] = [:]
    for event in wanted {
        let times = try eventTimes(event.when, in: timeZone)
        let isAsWanted = { (e: ExistingEvent) in
            e.title == event.title && sameTimes(e.times, in: timeZone, times, in: timeZone)
        }
        let candidates = own[event.id] ?? []
        let written = record[event.id]
        guard let current = candidates.first(where: { $0.itemId == written?.itemId })
            ?? candidates.first(where: { e in written.map { isAsWritten(e, $0, in: timeZone) } ?? false })
            ?? candidates.first(where: isAsWanted)
            ?? candidates.first else {
            add.append(event)
            continue
        }
        matched[event.id] = current.itemId
        let isUpToDate = isAsWanted(current)
            && (current.notes ?? "") == (event.notes ?? "")
            && (current.isFree ?? times.allDay) == times.allDay
            && !repeating.contains(current.itemId)
            && !hasOldMarker(current.url)
        if !isUpToDate { update.append((current.itemId, event)) }
    }
    let ownIds = Set(own.values.joined().map(\.itemId))
    let kept = Set(matched.values)
    let remove = events.map(\.itemId).filter { ownIds.contains($0) && !kept.contains($0) }
    return CalendarChanges(add: add, update: update, remove: remove, matched: matched)
}
