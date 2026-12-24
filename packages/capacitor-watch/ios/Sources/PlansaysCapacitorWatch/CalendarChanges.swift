import Foundation

// What the app's calendar should hold and how it differs from what it holds. The entries come from
// packages/training/src/calendar.ts; EventKit is not used here.

// Mirrors EntryTime in packages/training/src/calendar.ts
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
        case let other:
            throw CalendarChangesError.invalid("unknown kind of time \(other)")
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

// What was last written for an entry
struct WrittenEvent: Codable {
    let itemId: String
    let title: String
    let times: EventTimes
}

struct CalendarChanges {
    let add: [WantedEvent]
    let update: [(itemId: String, event: WantedEvent)]
    let remove: [String]
}

enum CalendarChangesError: Error, Equatable {
    case invalid(String)
}

func decodeWantedEvents(_ data: Data) throws -> [WantedEvent] {
    let events: [WantedEvent]
    do {
        events = try JSONDecoder().decode([WantedEvent].self, from: data)
    } catch let error as DecodingError {
        throw CalendarChangesError.invalid("malformed calendar event: \(error)")
    }
    var ids = Set<String>()
    for event in events {
        guard !event.id.isEmpty else { throw CalendarChangesError.invalid("an event needs an id") }
        guard ids.insert(event.id).inserted else {
            throw CalendarChangesError.invalid("\(event.id): two events have this id")
        }
        guard !event.title.allSatisfy(\.isWhitespace) else {
            throw CalendarChangesError.invalid("\(event.id): an event needs a title")
        }
        _ = try eventTimes(event.when, in: .gmt)
    }
    return events
}

// Whole seconds, as calendars keep them: a fraction would look like a change every time
private func parseInstant(_ text: String) throws -> Date {
    let instant = #/([0-9-]{10})T([0-9:]{5})(:[0-9]{2})?(?:\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})/#
    guard let match = text.wholeMatch(of: instant),
          let date = ISO8601DateFormatter().date(from: "\(match.1)T\(match.2)\(match.3 ?? ":00")\(match.4)") else {
        throw CalendarChangesError.invalid("\(text) is not an instant")
    }
    // The formatter also accepts 30 February
    _ = try clockDate(String(match.1), time: String(match.2), in: .gmt)
    return date
}

// A planned time is on the clock of `timeZone`. An all-day event starts and ends on its day.
func eventTimes(_ when: WantedTime, in timeZone: TimeZone) throws -> EventTimes {
    switch when {
    case .day(let date):
        let day = try clockDate(date, in: timeZone)
        return EventTimes(start: day, end: day, allDay: true)
    case .local(let date, let time, let durationS):
        guard durationS > 0 else {
            throw CalendarChangesError.invalid("a duration of \(durationS) s is not positive")
        }
        let start = try clockDate(date, time: time, in: timeZone)
        return EventTimes(start: start, end: start.addingTimeInterval(Double(durationS)), allDay: false)
    case .exact(let start, let end):
        guard end >= start else { throw CalendarChangesError.invalid("an event ends before its start") }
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
        throw CalendarChangesError.invalid("\(date) \(time) is not YYYY-MM-DD HH:MM")
    }
    let parts = DateComponents(year: year, month: month, day: dayOfMonth, hour: hour, minute: minute)
    // Checked in GMT, which skips no time
    guard parts.isValidDate(in: gregorian(in: .gmt)), let result = gregorian(in: timeZone).date(from: parts) else {
        throw CalendarChangesError.invalid("\(date) \(time) is not a date and time")
    }
    return result
}

// EventKit can end an all-day event late on its last day
private func sameTimes(_ a: EventTimes, _ b: EventTimes, in timeZone: TimeZone) -> Bool {
    guard a.allDay && b.allDay else { return a == b }
    let calendar = gregorian(in: timeZone)
    return calendar.isDate(a.start, inSameDayAs: b.start) && calendar.isDate(a.end, inSameDayAs: b.end)
}

private let markerPrefix = "openrun://calendar/"

func markerURL(_ id: String) -> URL {
    let plain = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
    return URL(string: markerPrefix + id.addingPercentEncoding(withAllowedCharacters: plain)!)!
}

func entryId(_ url: URL?) -> String? {
    guard let text = url?.absoluteString, text.hasPrefix(markerPrefix),
          let id = text.dropFirst(markerPrefix.count).removingPercentEncoding, !id.isEmpty else { return nil }
    return id
}

// The app's own events by entry id; one entry can have several. Accounts can drop the URL, and a full
// sync gives new item ids, so an event is known by its marker, else its item id, else by being equal
// to what was last written. Every other event is the runner's.
private func ownEvents(
    _ events: [ExistingEvent], record: [String: WrittenEvent], timeZone: TimeZone
) -> [String: [ExistingEvent]] {
    let entryByItem = Dictionary(record.map { ($1.itemId, $0) }, uniquingKeysWith: min)
    var own: [String: [ExistingEvent]] = [:]
    var unknown: [ExistingEvent] = []
    for event in events {
        if let id = entryId(event.url) ?? entryByItem[event.itemId] {
            own[id, default: []].append(event)
        } else {
            unknown.append(event)
        }
    }
    for (id, written) in record.sorted(by: { $0.key < $1.key }) where own[id] == nil {
        let match = unknown.firstIndex {
            $0.title == written.title && sameTimes($0.times, written.times, in: timeZone)
        }
        if let match { own[id] = [unknown.remove(at: match)] }
    }
    return own
}

func calendarChanges(
    wanted: [WantedEvent], existing: [ExistingEvent], record: [String: WrittenEvent], timeZone: TimeZone
) throws -> CalendarChanges {
    // An event the runner made repeat is there once per occurrence, all with one item id
    let occurrences = Dictionary(grouping: existing, by: \.itemId)
    var seen = Set<String>()
    let events = existing.filter { seen.insert($0.itemId).inserted }
    let own = ownEvents(events, record: record, timeZone: timeZone)

    var add: [WantedEvent] = []
    var update: [(itemId: String, event: WantedEvent)] = []
    var kept = Set<String>()
    for event in wanted {
        let candidates = own[event.id] ?? []
        guard let current = candidates.first(where: { $0.itemId == record[event.id]?.itemId })
            ?? candidates.min(by: { $0.itemId < $1.itemId }) else {
            add.append(event)
            continue
        }
        kept.insert(current.itemId)
        let times = try eventTimes(event.when, in: timeZone)
        let isUpToDate = current.title == event.title
            && (current.notes ?? "") == (event.notes ?? "")
            && sameTimes(current.times, times, in: timeZone)
            && (current.isFree ?? times.allDay) == times.allDay
            && occurrences[current.itemId]?.count == 1
        if !isUpToDate { update.append((current.itemId, event)) }
    }
    let ownIds = Set(own.values.joined().map(\.itemId))
    let remove = events.map(\.itemId).filter { ownIds.contains($0) && !kept.contains($0) }
    return CalendarChanges(add: add, update: update, remove: remove)
}
